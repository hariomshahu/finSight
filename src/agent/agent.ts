import type { AgentEvent, ChatMessage, FunctionCall } from '../types.ts';
import type { LlmClient, ToolSpec } from '../model/llm.ts';
import type { Tool } from '../tools/types.ts';
import { buildSystemPrompt } from './prompts.ts';
import { Scratchpad } from './scratchpad.ts';
import { clearOldestToolResults, estimateTokens, stripOldThinking } from './context.ts';

export interface AgentOptions {
  llm: LlmClient;
  tools: Tool[];
  maxIterations?: number;
  tokenThreshold?: number;
  keepToolResults?: number;
  scratchpadDir?: string;
  history?: ChatMessage[];
  now?: () => Date;
}

const DEFAULT_MAX_ITERATIONS = 10;
const DEFAULT_TOKEN_THRESHOLD = 12_000;
const DEFAULT_KEEP_TOOL_RESULTS = 6;

/**
 * Iterative research loop.
 * Each turn calls the model with tools. Tool calls are executed and written
 * to the scratchpad. A turn with no tool calls is the answer. If the step
 * limit is hit, one last call is made with tools unbound.
 */
export class Agent {
  private readonly llm: LlmClient;
  private readonly tools: Tool[];
  private readonly toolMap: Map<string, Tool>;
  private readonly specs: ToolSpec[];
  private readonly maxIterations: number;
  private readonly tokenThreshold: number;
  private readonly keepToolResults: number;
  private readonly scratchpadDir?: string;
  private readonly history: ChatMessage[];
  private readonly now: () => Date;

  constructor(options: AgentOptions) {
    this.llm = options.llm;
    this.tools = options.tools;
    this.toolMap = new Map(options.tools.map((tool) => [tool.name, tool]));
    this.specs = options.tools.map((tool) => ({
      name: tool.name,
      description: tool.description,
      parameters: tool.parameters,
    }));
    this.maxIterations = options.maxIterations ?? DEFAULT_MAX_ITERATIONS;
    this.tokenThreshold = options.tokenThreshold ?? DEFAULT_TOKEN_THRESHOLD;
    this.keepToolResults = options.keepToolResults ?? DEFAULT_KEEP_TOOL_RESULTS;
    this.scratchpadDir = options.scratchpadDir;
    this.history = options.history ?? [];
    this.now = options.now ?? (() => new Date());
  }

  async *run(query: string): AsyncGenerator<AgentEvent> {
    const started = Date.now();
    const scratchpad = new Scratchpad(query, { dir: this.scratchpadDir, now: this.now });
    let messages: ChatMessage[] = [
      { role: 'system', content: buildSystemPrompt(this.tools, this.now()) },
      ...this.history,
      { role: 'user', content: query },
    ];

    for (let iteration = 1; iteration <= this.maxIterations; iteration++) {
      messages = stripOldThinking(messages, 2);
      let response;
      try {
        response = await this.llm.complete(messages, this.specs);
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error);
        yield done(message, iteration, started, scratchpad);
        return;
      }

      const text = response.content?.trim() ?? '';
      if (response.toolCalls.length === 0) {
        yield done(text || 'I could not produce an answer.', iteration, started, scratchpad);
        return;
      }

      if (text) {
        scratchpad.addThinking(text);
        yield { type: 'thinking', message: text };
      }

      const toolCalls: FunctionCall[] = response.toolCalls.map((call) => ({
        id: call.id,
        type: 'function',
        function: { name: call.name, arguments: call.arguments },
      }));
      messages.push({ role: 'assistant', content: response.content, tool_calls: toolCalls });

      const planned = response.toolCalls.map((call) => ({ call, args: parseArgs(call.arguments) }));
      for (const item of planned) {
        yield { type: 'tool_start', name: item.call.name, args: item.args };
      }

      const concurrent = planned.every((item) => this.toolMap.get(item.call.name)?.concurrent !== false);
      const settled = concurrent
        ? await Promise.all(planned.map((item) => runTool(this.toolMap.get(item.call.name), item.call.name, item.args)))
        : await runInOrder(planned, (item) => runTool(this.toolMap.get(item.call.name), item.call.name, item.args));

      for (let index = 0; index < planned.length; index++) {
        const item = planned[index]!;
        const outcome = settled[index]!;
        const result = outcome.error ? `Tool error: ${outcome.error}` : outcome.result;
        scratchpad.addToolResult(item.call.name, item.args, result);
        messages.push({
          role: 'tool',
          tool_call_id: item.call.id,
          name: item.call.name,
          content: result,
        });
        if (outcome.error) {
          yield { type: 'tool_error', name: item.call.name, error: outcome.error };
        } else {
          yield { type: 'tool_end', name: item.call.name, args: item.args, result };
        }
      }

      if (estimateTokens(messages) > this.tokenThreshold) {
        const trimmed = clearOldestToolResults(messages, this.keepToolResults);
        messages = trimmed.messages;
        if (trimmed.cleared > 0) {
          yield {
            type: 'context_cleared',
            clearedCount: trimmed.cleared,
            keptCount: this.keepToolResults,
          };
        }
      }

      const warning = scratchpad.formatUsageWarning();
      if (warning) messages.push({ role: 'user', content: warning });
    }

    messages.push({
      role: 'user',
      content:
        'You have reached the step limit. Answer the question using only the tool results already in the conversation. If data is missing, say so.',
    });

    try {
      const finalResponse = await this.llm.complete(messages, null);
      yield done(finalResponse.content?.trim() || 'Reached the step limit before an answer was ready.', this.maxIterations, started, scratchpad);
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      yield done(`Reached the step limit. ${message}`, this.maxIterations, started, scratchpad);
    }
  }
}

function done(answer: string, iterations: number, started: number, scratchpad: Scratchpad): AgentEvent {
  return {
    type: 'done',
    answer,
    iterations,
    totalTime: Date.now() - started,
    toolCalls: scratchpad.getToolCallRecords(),
  };
}

interface ToolOutcome {
  result: string;
  error: string;
}

async function runInOrder<T, R>(items: T[], run: (item: T) => Promise<R>): Promise<R[]> {
  const results: R[] = [];
  for (const item of items) results.push(await run(item));
  return results;
}

async function runTool(tool: Tool | undefined, name: string, args: Record<string, unknown>): Promise<ToolOutcome> {
  if (!tool) return { result: '', error: `Unknown tool: ${name}` };
  try {
    return { result: await tool.execute(args), error: '' };
  } catch (error) {
    return { result: '', error: error instanceof Error ? error.message : String(error) };
  }
}

function parseArgs(raw: string): Record<string, unknown> {
  try {
    const parsed = JSON.parse(raw) as unknown;
    if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
      return parsed as Record<string, unknown>;
    }
  } catch {
    // The model sometimes emits malformed JSON. The tool result reports that.
  }
  return {};
}


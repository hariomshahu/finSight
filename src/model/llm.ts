import type { ChatMessage, JsonSchema, LlmResponse, ToolCallRequest } from '../types.ts';

export interface ToolSpec {
  name: string;
  description: string;
  parameters: JsonSchema;
}

export interface LlmClient {
  complete(messages: ChatMessage[], tools: ToolSpec[] | null): Promise<LlmResponse>;
}

export interface OpenAiClientOptions {
  apiKey: string;
  baseUrl?: string;
  model?: string;
  fetchImpl?: typeof fetch;
}

interface OpenAiToolCall {
  id?: string;
  function?: { name?: string; arguments?: string };
}

interface OpenAiChoice {
  message?: {
    content?: string | null;
    tool_calls?: OpenAiToolCall[];
  };
}

interface OpenAiBody {
  choices?: OpenAiChoice[];
  usage?: { prompt_tokens?: number; completion_tokens?: number };
  error?: { message?: string };
}

/**
 * Chat client for any OpenAI-compatible endpoint.
 * Tools are omitted on the final answer pass so the model can only write.
 */
export function createOpenAiClient(options: OpenAiClientOptions): LlmClient {
  const fetchImpl = options.fetchImpl ?? fetch;
  const baseUrl = (options.baseUrl ?? 'https://api.openai.com/v1').replace(/\/$/, '');
  const model = options.model ?? 'gpt-4o-mini';

  return {
    async complete(messages, tools) {
      const body: Record<string, unknown> = { model, messages };
      if (tools && tools.length > 0) {
        body.tools = tools.map((tool) => ({
          type: 'function',
          function: {
            name: tool.name,
            description: tool.description,
            parameters: tool.parameters,
          },
        }));
        body.tool_choice = 'auto';
      }

      const response = await fetchImpl(`${baseUrl}/chat/completions`, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${options.apiKey}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify(body),
      });

      const payload = (await response.json()) as OpenAiBody;
      if (!response.ok) {
        const message = payload.error?.message ?? `LLM request failed (${response.status})`;
        throw new Error(message);
      }

      const message = payload.choices?.[0]?.message;
      const toolCalls: ToolCallRequest[] = (message?.tool_calls ?? [])
        .filter((call) => call.function?.name)
        .map((call, index) => ({
          id: call.id || `call_${index}`,
          name: call.function!.name!,
          arguments: call.function?.arguments || '{}',
        }));

      return {
        content: message?.content ?? null,
        toolCalls,
        inputTokens: payload.usage?.prompt_tokens,
        outputTokens: payload.usage?.completion_tokens,
      };
    },
  };
}

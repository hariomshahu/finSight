import type { AgentEvent } from './types.ts';

const dim = (text: string) => `\x1b[2m${text}\x1b[0m`;
const accent = (text: string) => `\x1b[36m${text}\x1b[0m`;

export interface CliOptions {
  help: boolean;
  model?: string;
  query: string;
}

export function parseCli(argv: string[]): CliOptions {
  const rest: string[] = [];
  let model: string | undefined;
  let help = false;
  for (let index = 0; index < argv.length; index++) {
    const arg = argv[index] ?? '';
    if (arg === '--help' || arg === '-h') {
      help = true;
    } else if (arg === '--model') {
      model = argv[++index];
    } else if (arg.startsWith('--model=')) {
      model = arg.slice('--model='.length);
    } else {
      rest.push(arg);
    }
  }
  return { help, model, query: rest.join(' ').trim() };
}

export const HELP = `finSight — financial research in the terminal

Usage:
  finsight                     interactive session
  finsight "your question"     one question, then exit
  finsight --model NAME        override OPENAI_MODEL

Session commands:
  /model NAME               switch the model
  /help                     show this text
  /quit                     exit

Environment (see env.example):
  OPENAI_API_KEY            required
  OPENAI_BASE_URL           default https://api.openai.com/v1
  OPENAI_MODEL              default gpt-4o-mini
  FINANCIAL_DATASETS_API_KEY  preferred market data; otherwise Yahoo Finance
  EXASEARCH_API_KEY         optional web search
  TAVILY_API_KEY            optional web search fallback

Each question is logged under .finSight/scratchpad/.
Research output is not investment advice.
`;

export function formatArgs(args: Record<string, unknown>): string {
  return Object.entries(args)
    .map(([key, value]) => `${key}=${String(value)}`)
    .join(' ');
}

export function previewResult(result: string): string {
  const line = result.replace(/\s+/g, ' ').trim();
  return line.length > 120 ? `${line.slice(0, 120)}…` : line;
}

export function renderEvent(event: AgentEvent, write: (line: string) => void = console.log): string | null {
  switch (event.type) {
    case 'thinking':
      write(dim(event.message));
      return null;
    case 'tool_start':
      write(accent(`→ ${event.name} ${formatArgs(event.args)}`.trim()));
      return null;
    case 'tool_end':
      write(dim(`← ${previewResult(event.result)}`));
      return null;
    case 'tool_error':
      write(dim(`← ${event.error}`));
      return null;
    case 'context_cleared':
      write(dim(`Cleared ${event.clearedCount} old tool results from context.`));
      return null;
    case 'done':
      write('');
      write(event.answer);
      return event.answer;
    default:
      return null;
  }
}

import type { JsonSchema } from '../types.ts';

export interface Tool {
  name: string;
  description: string;
  parameters: JsonSchema;
  /** Read-only tools may run in the same turn. */
  concurrent: boolean;
  execute(args: Record<string, unknown>): Promise<string>;
}

export interface ToolDeps {
  fetchImpl?: typeof fetch;
  env?: NodeJS.ProcessEnv;
}

export function readString(args: Record<string, unknown>, key: string): string {
  const value = args[key];
  return typeof value === 'string' ? value.trim() : '';
}

export function capText(text: string, max = 12_000): string {
  if (text.length <= max) return text;
  return `${text.slice(0, max)}\n…[truncated ${text.length - max} characters]`;
}

export function tickerOf(args: Record<string, unknown>): string | null {
  const ticker = readString(args, 'ticker').toUpperCase();
  if (!/^[A-Z][A-Z0-9.-]{0,9}$/.test(ticker)) return null;
  return ticker;
}

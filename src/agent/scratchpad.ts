import { appendFileSync, mkdirSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { join } from 'node:path';
import type { ToolCallRecord } from '../types.ts';

export interface ScratchpadEntry {
  type: 'init' | 'thinking' | 'tool_result';
  timestamp: string;
  content?: string;
  toolName?: string;
  args?: Record<string, unknown>;
  result?: unknown;
}

export interface ScratchpadOptions {
  dir?: string;
  maxCallsPerTool?: number;
  now?: () => Date;
}

/**
 * Append-only JSONL log for one query.
 * The file is the record of what the agent gathered. The in-memory counts
 * drive the soft limit warning that gets injected back into the loop.
 */
export class Scratchpad {
  readonly filepath: string;
  private readonly maxCallsPerTool: number;
  private readonly now: () => Date;
  private readonly counts = new Map<string, number>();
  private readonly queries = new Map<string, string[]>();
  private readonly records: ToolCallRecord[] = [];

  constructor(query: string, options: ScratchpadOptions = {}) {
    this.maxCallsPerTool = options.maxCallsPerTool ?? 4;
    this.now = options.now ?? (() => new Date());
    const dir = options.dir ?? join(process.cwd(), '.finSight', 'scratchpad');
    mkdirSync(dir, { recursive: true });
    const hash = createHash('sha256').update(query).digest('hex').slice(0, 12);
    const stamp = this.now().toISOString().slice(0, 19).replace('T', '-').replace(/:/g, '');
    this.filepath = join(dir, `${stamp}_${hash}.jsonl`);
    this.append({ type: 'init', timestamp: this.now().toISOString(), content: query });
  }

  addThinking(content: string): void {
    this.append({ type: 'thinking', timestamp: this.now().toISOString(), content });
  }

  addToolResult(toolName: string, args: Record<string, unknown>, result: string): void {
    this.counts.set(toolName, (this.counts.get(toolName) ?? 0) + 1);
    const signature = JSON.stringify(args);
    const seen = this.queries.get(toolName) ?? [];
    seen.push(signature);
    this.queries.set(toolName, seen);
    this.records.push({ tool: toolName, args, result });
    this.append({
      type: 'tool_result',
      timestamp: this.now().toISOString(),
      toolName,
      args,
      result: parseResult(result),
    });
  }

  getToolCallRecords(): ToolCallRecord[] {
    return [...this.records];
  }

  /** Soft warning. The loop still runs; the model is told to stop repeating itself. */
  formatUsageWarning(): string | null {
    const lines: string[] = [];
    for (const [tool, count] of this.counts) {
      if (count >= this.maxCallsPerTool) {
        lines.push(`${tool} has been called ${count} times. Stop calling it and answer from the results you already have.`);
      }
      const signatures = this.queries.get(tool) ?? [];
      const last = signatures.at(-1);
      const repeats = signatures.filter((item) => item === last).length;
      if (last && repeats >= 2) {
        lines.push(`${tool} was called again with the same arguments. Use the result you already have.`);
      }
    }
    if (lines.length === 0) return null;
    return `Tool usage note:\n${lines.join('\n')}`;
  }

  private append(entry: ScratchpadEntry): void {
    appendFileSync(this.filepath, `${JSON.stringify(entry)}\n`);
  }
}

function parseResult(result: string): unknown {
  try {
    return JSON.parse(result);
  } catch {
    return result;
  }
}

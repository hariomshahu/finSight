import assert from 'node:assert/strict';
import test from 'node:test';
import { formatArgs, parseCli, previewResult, renderEvent } from './cli.ts';
import type { AgentEvent } from './types.ts';

test('parses a one-shot question and model flag', () => {
  const parsed = parseCli(['--model', 'gpt-4o-mini', 'What is', 'AAPL revenue?']);
  assert.equal(parsed.model, 'gpt-4o-mini');
  assert.equal(parsed.query, 'What is AAPL revenue?');
  assert.equal(parsed.help, false);
  assert.equal(parseCli(['--help']).help, true);
  assert.equal(parseCli(['--model=local']).model, 'local');
});

test('renders the loop events the terminal shows', () => {
  const lines: string[] = [];
  const events: AgentEvent[] = [
    { type: 'thinking', message: 'Pull income statements.' },
    { type: 'tool_start', name: 'get_financials', args: { ticker: 'AAPL', statement: 'income' } },
    { type: 'tool_end', name: 'get_financials', args: { ticker: 'AAPL' }, result: '{"rows":4}' },
    { type: 'done', answer: 'Revenue rose.', iterations: 2, totalTime: 10, toolCalls: [] },
  ];
  let answer = '';
  for (const event of events) {
    const text = renderEvent(event, (line) => lines.push(line));
    if (text) answer = text;
  }
  assert.match(lines.join('\n'), /get_financials/);
  assert.equal(formatArgs({ ticker: 'AAPL' }), 'ticker=AAPL');
  assert.ok(previewResult('x'.repeat(200)).endsWith('…'));
  assert.equal(answer, 'Revenue rose.');
});

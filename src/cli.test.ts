import assert from 'node:assert/strict';
import test from 'node:test';
import { BANNER_DESCRIPTION, formatArgs, parseCli, previewResult, renderBanner, renderEvent, sessionPrompt } from './cli.ts';
import type { AgentEvent } from './types.ts';

test('parses a one-shot question and model flag', () => {
  const parsed = parseCli(['--model', 'gpt-4o-mini', 'What is', 'AAPL revenue?']);
  assert.equal(parsed.model, 'gpt-4o-mini');
  assert.equal(parsed.query, 'What is AAPL revenue?');
  assert.equal(parsed.help, false);
  assert.equal(parseCli(['--help']).help, true);
  assert.equal(parseCli(['--model=local']).model, 'local');
});

test('prints a large finSight name and a short description', () => {
  const plain = renderBanner({ model: 'gpt-4o-mini', tools: ['get_stock_price', 'get_financials'] });
  assert.match(plain, /____/);
  assert.match(plain, new RegExp(BANNER_DESCRIPTION.replace(/[.]/g, '\\.')));
  assert.match(plain, /gpt-4o-mini/);
  assert.match(plain, /get_stock_price · get_financials/);
  assert.equal(plain.includes('\x1b'), false);

  const colored = renderBanner({ model: 'gpt-4o-mini', tools: [], color: true });
  assert.match(colored, /\x1b\[38;2;201;162;79m/);
  assert.match(colored, / ·  none/);
  assert.equal(sessionPrompt(false), ' › ');
  assert.match(sessionPrompt(true), / › /);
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

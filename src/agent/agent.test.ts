import assert from 'node:assert/strict';
import { mkdtempSync } from 'node:fs';
import { readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import type { ChatMessage, LlmResponse } from '../types.ts';
import type { LlmClient, ToolSpec } from '../model/llm.ts';
import type { Tool } from '../tools/types.ts';
import { Agent } from './agent.ts';
import { clearOldestToolResults, estimateTokens, stripOldThinking } from './context.ts';

function scripted(responses: LlmResponse[], seen: Array<ToolSpec[] | null>): LlmClient {
  return {
    async complete(_messages, tools) {
      seen.push(tools);
      const next = responses.shift();
      if (!next) throw new Error('no scripted response');
      return next;
    },
  };
}

function priceTool(delayMs = 0): Tool {
  return {
    name: 'get_stock_price',
    description: 'price',
    concurrent: true,
    parameters: { type: 'object', properties: { ticker: { type: 'string' } }, required: ['ticker'] },
    async execute(args) {
      if (delayMs) await new Promise((resolve) => setTimeout(resolve, delayMs));
      return JSON.stringify({ ticker: args.ticker, price: 10 });
    },
  };
}

test('runs a tool, records it, then returns the answer', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'brief-'));
  const seen: Array<ToolSpec[] | null> = [];
  const agent = new Agent({
    llm: scripted(
      [
        {
          content: 'I need the price.',
          toolCalls: [{ id: 'c1', name: 'get_stock_price', arguments: '{"ticker":"AAPL"}' }],
        },
        { content: 'Apple is at 10.', toolCalls: [] },
      ],
      seen,
    ),
    tools: [priceTool()],
    scratchpadDir: dir,
    now: () => new Date('2026-06-01T12:00:00Z'),
  });

  const events = [];
  for await (const event of agent.run('What is Apple trading at?')) events.push(event);

  assert.equal(events[0]?.type, 'thinking');
  assert.equal(events[1]?.type, 'tool_start');
  assert.equal(events[2]?.type, 'tool_end');
  const last = events.at(-1);
  assert.equal(last?.type, 'done');
  if (last?.type === 'done') {
    assert.equal(last.answer, 'Apple is at 10.');
    assert.equal(last.iterations, 2);
    assert.equal(last.toolCalls[0]?.tool, 'get_stock_price');
  }
  assert.equal(seen[0]?.[0]?.name, 'get_stock_price');
  const log = readFileSync(join(dir, '2026-06-01-120000_' + (await import('node:crypto')).createHash('sha256').update('What is Apple trading at?').digest('hex').slice(0, 12) + '.jsonl'), 'utf8');
  assert.match(log, /"type":"init"/);
  assert.match(log, /"type":"tool_result"/);
  assert.match(log, /"type":"thinking"/);
});

test('answers from the scratchpad when the step limit is hit', async () => {
  const seen: Array<ToolSpec[] | null> = [];
  const alwaysTool: LlmResponse = {
    content: null,
    toolCalls: [{ id: 'c', name: 'get_stock_price', arguments: '{"ticker":"AAPL"}' }],
  };
  const agent = new Agent({
    llm: scripted([alwaysTool, alwaysTool, { content: 'Partial answer from the prices gathered.', toolCalls: [] }], seen),
    tools: [priceTool()],
    maxIterations: 2,
    scratchpadDir: mkdtempSync(join(tmpdir(), 'brief-')),
  });

  const events = [];
  for await (const event of agent.run('keep going')) events.push(event);
  const last = events.at(-1);
  assert.equal(last?.type, 'done');
  if (last?.type === 'done') {
    assert.match(last.answer, /Partial answer/);
    assert.equal(last.toolCalls.length, 2);
  }
  assert.equal(seen.at(-1), null);
});

test('runs read-only tools in the same turn', async () => {
  let inFlight = 0;
  let maxInFlight = 0;
  const tool: Tool = {
    name: 'get_stock_price',
    description: 'price',
    concurrent: true,
    parameters: { type: 'object', properties: {} },
    async execute() {
      inFlight += 1;
      maxInFlight = Math.max(maxInFlight, inFlight);
      await new Promise((resolve) => setTimeout(resolve, 30));
      inFlight -= 1;
      return 'ok';
    },
  };
  const agent = new Agent({
    llm: scripted(
      [
        {
          content: null,
          toolCalls: [
            { id: 'a', name: 'get_stock_price', arguments: '{"ticker":"AAPL"}' },
            { id: 'b', name: 'get_stock_price', arguments: '{"ticker":"MSFT"}' },
          ],
        },
        { content: 'Both done.', toolCalls: [] },
      ],
      [],
    ),
    tools: [tool],
    scratchpadDir: mkdtempSync(join(tmpdir(), 'brief-')),
  });

  const events = [];
  for await (const event of agent.run('compare')) events.push(event);
  assert.equal(maxInFlight, 2);
  assert.equal(events.filter((event) => event.type === 'tool_end').length, 2);
});

test('clears old tool results and strips old narration', () => {
  const messages: ChatMessage[] = [
    { role: 'system', content: 'sys' },
    { role: 'assistant', content: 'first plan', tool_calls: [{ id: '1', type: 'function', function: { name: 't', arguments: '{}' } }] },
    { role: 'tool', tool_call_id: '1', name: 't', content: 'x'.repeat(80) },
    { role: 'assistant', content: 'second plan', tool_calls: [{ id: '2', type: 'function', function: { name: 't', arguments: '{}' } }] },
    { role: 'tool', tool_call_id: '2', name: 't', content: 'y'.repeat(80) },
    { role: 'assistant', content: 'third plan', tool_calls: [{ id: '3', type: 'function', function: { name: 't', arguments: '{}' } }] },
    { role: 'tool', tool_call_id: '3', name: 't', content: 'keep' },
  ];

  const stripped = stripOldThinking(messages, 1);
  assert.equal(stripped[1]?.role === 'assistant' ? stripped[1].content : '', null);
  assert.equal(stripped[5]?.role === 'assistant' ? stripped[5].content : '', 'third plan');

  const cleared = clearOldestToolResults(messages, 1);
  assert.equal(cleared.cleared, 2);
  assert.match(cleared.messages[2] && cleared.messages[2].role === 'tool' ? cleared.messages[2].content : '', /cleared/);
  assert.equal(cleared.messages[6] && cleared.messages[6].role === 'tool' ? cleared.messages[6].content : '', 'keep');
  assert.ok(estimateTokens(messages) > 0);
});

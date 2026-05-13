import assert from 'node:assert/strict';
import test from 'node:test';
import type { ChatMessage } from '../types.ts';
import { createOpenAiClient } from './llm.ts';

test('sends tool definitions and parses tool calls', async () => {
  let seen: { tools?: unknown; messages?: ChatMessage[] } = {};
  const client = createOpenAiClient({
    apiKey: 'test-key',
    baseUrl: 'https://example.test/v1',
    model: 'test-model',
    fetchImpl: (async (_url, init) => {
      seen = JSON.parse(String(init?.body));
      return new Response(
        JSON.stringify({
          choices: [
            {
              message: {
                content: 'Checking the price.',
                tool_calls: [
                  {
                    id: 'call_1',
                    function: { name: 'get_stock_price', arguments: '{"ticker":"AAPL"}' },
                  },
                ],
              },
            },
          ],
          usage: { prompt_tokens: 10, completion_tokens: 4 },
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      );
    }) as typeof fetch,
  });

  const result = await client.complete(
    [{ role: 'user', content: 'Price of Apple?' }],
    [
      {
        name: 'get_stock_price',
        description: 'Latest price',
        parameters: { type: 'object', properties: { ticker: { type: 'string' } }, required: ['ticker'] },
      },
    ],
  );

  assert.equal(result.content, 'Checking the price.');
  assert.equal(result.toolCalls[0]?.name, 'get_stock_price');
  assert.equal(result.inputTokens, 10);
  const tools = seen.tools as Array<{ function: { name: string } }>;
  assert.equal(tools[0]?.function.name, 'get_stock_price');
});

test('omits tools on the final answer pass', async () => {
  let seen: { tools?: unknown } = {};
  const client = createOpenAiClient({
    apiKey: 'test-key',
    fetchImpl: (async (_url, init) => {
      seen = JSON.parse(String(init?.body));
      return new Response(JSON.stringify({ choices: [{ message: { content: 'Answer' } }] }), { status: 200 });
    }) as typeof fetch,
  });

  const result = await client.complete([{ role: 'user', content: 'hi' }], null);
  assert.equal(result.content, 'Answer');
  assert.equal(result.toolCalls.length, 0);
  assert.equal(seen.tools, undefined);
});

test('surfaces API errors', async () => {
  const client = createOpenAiClient({
    apiKey: 'test-key',
    fetchImpl: (async () =>
      new Response(JSON.stringify({ error: { message: 'bad key' } }), { status: 401 })) as typeof fetch,
  });

  await assert.rejects(() => client.complete([{ role: 'user', content: 'hi' }], null), /bad key/);
});

import assert from 'node:assert/strict';
import test from 'node:test';
import { createSearchTool } from './search.ts';

test('falls back from Exa to Tavily', async () => {
  const calls: string[] = [];
  const tool = createSearchTool({
    env: { EXASEARCH_API_KEY: 'exa', TAVILY_API_KEY: 'tv' },
    fetchImpl: (async (url) => {
      calls.push(String(url));
      if (String(url).includes('exa')) return new Response('nope', { status: 500 });
      return new Response(
        JSON.stringify({ results: [{ title: 'Filing note', url: 'https://example.com', content: '10-K commentary' }] }),
        { status: 200 },
      );
    }) as typeof fetch,
  });

  const result = JSON.parse(await tool!.execute({ query: 'AAPL 10-K' })) as { source: string; hits: unknown[] };
  assert.equal(result.source, 'tavily');
  assert.equal(result.hits.length, 1);
  assert.deepEqual(calls.map((url) => new URL(url).hostname), ['api.exa.ai', 'api.tavily.com']);
});

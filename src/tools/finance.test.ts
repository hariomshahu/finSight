import assert from 'node:assert/strict';
import test from 'node:test';
import { createFinanceTools } from './finance.ts';
import { createSearchTool } from './search.ts';
import { createTools } from './registry.ts';

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

test('uses Yahoo when no financial datasets key is set', async () => {
  const urls: string[] = [];
  const tools = createFinanceTools({
    env: {},
    fetchImpl: (async (url) => {
      urls.push(String(url));
      return jsonResponse({
        chart: {
          result: [
            {
              meta: { regularMarketPrice: 190.5, chartPreviousClose: 188, currency: 'USD' },
              timestamp: [1_700_000_000],
              indicators: { quote: [{ close: [190.5], volume: [1000] }] },
            },
          ],
        },
      });
    }) as typeof fetch,
  });

  const price = tools.find((tool) => tool.name === 'get_stock_price');
  const result = await price!.execute({ ticker: 'aapl', range: '5d' });
  const parsed = JSON.parse(result) as { source: string; price: number; ticker: string };
  assert.equal(parsed.source, 'yahoo');
  assert.equal(parsed.ticker, 'AAPL');
  assert.equal(parsed.price, 190.5);
  assert.match(urls[0] ?? '', /finance\.yahoo\.com/);
});

test('prefers Financial Datasets when a key is present', async () => {
  const tools = createFinanceTools(
    {
      env: { FINANCIAL_DATASETS_API_KEY: 'fd-key' },
      fetchImpl: (async (url) => {
        const href = String(url);
        if (href.includes('/prices/snapshot')) {
          return jsonResponse({ snapshot: { ticker: 'MSFT', price: 420 } });
        }
        return jsonResponse({
          income_statements: [{ revenue: 200, net_income: 70, report_period: '2024-06-30', currency: 'USD' }],
        });
      }) as typeof fetch,
    },
    () => new Date('2026-01-15T00:00:00Z'),
  );

  const financials = tools.find((tool) => tool.name === 'get_financials');
  const result = JSON.parse(await financials!.execute({ ticker: 'MSFT', statement: 'income', limit: 2 })) as {
    source: string;
    rows: Array<Record<string, unknown>>;
  };
  assert.equal(result.source, 'financialdatasets');
  assert.equal(result.rows[0]?.revenue, 200);
  assert.equal(result.rows[0]?.currency, undefined);
});

test('rejects a bad ticker without calling the network', async () => {
  let called = false;
  const tools = createFinanceTools({
    env: {},
    fetchImpl: (async () => {
      called = true;
      return jsonResponse({});
    }) as typeof fetch,
  });
  const result = await tools[0]!.execute({ ticker: 'not a ticker' });
  assert.match(result, /Invalid ticker/);
  assert.equal(called, false);
});

test('search tool is omitted until a provider key exists', () => {
  assert.equal(createSearchTool({ env: {} }), null);
  assert.equal(createTools({ env: {} }).some((tool) => tool.name === 'web_search'), false);

  const tool = createSearchTool({
    env: { TAVILY_API_KEY: 'tv' },
    fetchImpl: (async () =>
      jsonResponse({
        results: [{ title: 'Apple event', url: 'https://example.com', content: 'New product' }],
      })) as typeof fetch,
  });
  assert.equal(tool?.name, 'web_search');
});

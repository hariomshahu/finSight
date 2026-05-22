import type { Tool, ToolDeps } from './types.ts';
import { capText, tickerOf } from './types.ts';

const RANGES = ['5d', '1mo', '6mo', '1y', '5y'] as const;
type Range = (typeof RANGES)[number];

const STATEMENTS = ['income', 'balance', 'cashflow'] as const;
type Statement = (typeof STATEMENTS)[number];

const FD_BASE = 'https://api.financialdatasets.ai';

const STATEMENT_ROUTES: Record<Statement, { path: string; key: string; yahoo: string; yahooQuarterly: string }> = {
  income: {
    path: '/financials/income-statements/',
    key: 'income_statements',
    yahoo: 'incomeStatementHistory',
    yahooQuarterly: 'incomeStatementHistoryQuarterly',
  },
  balance: {
    path: '/financials/balance-sheets/',
    key: 'balance_sheets',
    yahoo: 'balanceSheetHistory',
    yahooQuarterly: 'balanceSheetHistoryQuarterly',
  },
  cashflow: {
    path: '/financials/cash-flow-statements/',
    key: 'cash_flow_statements',
    yahoo: 'cashflowStatementHistory',
    yahooQuarterly: 'cashflowStatementHistoryQuarterly',
  },
};

const KEEP_FIELDS = new Set([
  'endDate',
  'date',
  'report_period',
  'period',
  'totalRevenue',
  'revenue',
  'grossProfit',
  'gross_profit',
  'operatingIncome',
  'operating_income',
  'netIncome',
  'net_income',
  'totalAssets',
  'total_assets',
  'totalLiab',
  'total_liabilities',
  'totalStockholderEquity',
  'shareholders_equity',
  'cash',
  'totalCashFromOperatingActivities',
  'net_cash_flow_from_operations',
  'capitalExpenditures',
  'capital_expenditure',
  'totalCashFromFinancingActivities',
  'net_cash_flow_from_financing',
  'totalCashflowsFromInvestingActivities',
  'net_cash_flow_from_investing',
]);

function asRange(value: unknown): Range {
  return typeof value === 'string' && (RANGES as readonly string[]).includes(value) ? (value as Range) : '1mo';
}

function asStatement(value: unknown): Statement | null {
  return typeof value === 'string' && (STATEMENTS as readonly string[]).includes(value) ? (value as Statement) : null;
}

function asPeriod(value: unknown): 'annual' | 'quarterly' {
  return value === 'quarterly' ? 'quarterly' : 'annual';
}

function asLimit(value: unknown): number {
  const n = typeof value === 'number' ? value : Number(value);
  if (!Number.isFinite(n)) return 4;
  return Math.min(8, Math.max(1, Math.floor(n)));
}

function unwrap(value: unknown): unknown {
  if (value && typeof value === 'object' && 'raw' in value) {
    const record = value as { raw?: unknown; fmt?: unknown };
    return record.fmt ?? record.raw;
  }
  return value;
}

function slimRecord(record: Record<string, unknown>): Record<string, unknown> {
  const slim: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(record)) {
    if (KEEP_FIELDS.has(key)) slim[key] = unwrap(value);
  }
  if (Object.keys(slim).length === 0) {
    for (const [key, value] of Object.entries(record).slice(0, 12)) {
      slim[key] = unwrap(value);
    }
  }
  return slim;
}

async function getJson(fetchImpl: typeof fetch, url: string, headers: Record<string, string>): Promise<unknown> {
  const response = await fetchImpl(url, {
    headers: { 'User-Agent': 'finsight-cli', Accept: 'application/json', ...headers },
    signal: AbortSignal.timeout(20_000),
  });
  const text = await response.text();
  if (!response.ok) {
    throw new Error(`${response.status} ${text.slice(0, 240)}`);
  }
  return text ? JSON.parse(text) : {};
}

function rangeWindow(range: Range, today: Date): { start: string; end: string; interval: string } {
  const end = today.toISOString().slice(0, 10);
  const startDate = new Date(today);
  const days = range === '5d' ? 10 : range === '1mo' ? 35 : range === '6mo' ? 190 : range === '1y' ? 370 : 365 * 5 + 5;
  startDate.setUTCDate(startDate.getUTCDate() - days);
  const interval = range === '5y' ? 'month' : range === '6mo' || range === '1y' ? 'week' : 'day';
  return { start: startDate.toISOString().slice(0, 10), end, interval };
}

async function financialDatasetsPrice(
  fetchImpl: typeof fetch,
  apiKey: string,
  ticker: string,
  range: Range,
  today: Date,
): Promise<string> {
  const snapshotUrl = `${FD_BASE}/prices/snapshot/?ticker=${encodeURIComponent(ticker)}`;
  const snapshot = (await getJson(fetchImpl, snapshotUrl, { 'x-api-key': apiKey })) as {
    snapshot?: unknown;
  };
  if (range === '5d') {
    return capText(JSON.stringify({ source: 'financialdatasets', ticker, snapshot: snapshot.snapshot ?? snapshot }));
  }
  const window = rangeWindow(range, today);
  const historyUrl =
    `${FD_BASE}/prices/?ticker=${encodeURIComponent(ticker)}` +
    `&interval=${window.interval}&start_date=${window.start}&end_date=${window.end}`;
  const history = (await getJson(fetchImpl, historyUrl, { 'x-api-key': apiKey })) as { prices?: unknown };
  const prices = Array.isArray(history.prices) ? history.prices.slice(-24) : history;
  return capText(JSON.stringify({ source: 'financialdatasets', ticker, snapshot: snapshot.snapshot ?? null, prices }));
}

async function yahooPrice(fetchImpl: typeof fetch, ticker: string, range: Range): Promise<string> {
  const interval = range === '5y' ? '1mo' : range === '6mo' || range === '1y' ? '1wk' : '1d';
  const url = `https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(ticker)}?interval=${interval}&range=${range}`;
  const body = (await getJson(fetchImpl, url, {})) as {
    chart?: {
      result?: Array<{
        meta?: Record<string, unknown>;
        timestamp?: number[];
        indicators?: { quote?: Array<Record<string, Array<number | null>>> };
      }>;
      error?: { description?: string };
    };
  };
  const result = body.chart?.result?.[0];
  if (!result) {
    throw new Error(body.chart?.error?.description ?? 'No price data');
  }
  const quote = result.indicators?.quote?.[0] ?? {};
  const bars = (result.timestamp ?? []).map((time, index) => ({
    date: new Date(time * 1000).toISOString().slice(0, 10),
    close: quote.close?.[index] ?? null,
    volume: quote.volume?.[index] ?? null,
  }));
  const meta = result.meta ?? {};
  return capText(
    JSON.stringify({
      source: 'yahoo',
      ticker,
      price: meta.regularMarketPrice ?? null,
      previousClose: meta.chartPreviousClose ?? meta.previousClose ?? null,
      currency: meta.currency ?? null,
      bars: bars.filter((bar) => bar.close != null).slice(-24),
    }),
  );
}

async function financialDatasetsStatement(
  fetchImpl: typeof fetch,
  apiKey: string,
  ticker: string,
  statement: Statement,
  period: 'annual' | 'quarterly',
  limit: number,
): Promise<string> {
  const route = STATEMENT_ROUTES[statement];
  const url = `${FD_BASE}${route.path}?ticker=${encodeURIComponent(ticker)}&period=${period}&limit=${limit}`;
  const body = (await getJson(fetchImpl, url, { 'x-api-key': apiKey })) as Record<string, unknown>;
  const rows = body[route.key];
  const list = Array.isArray(rows) ? rows.slice(0, limit).map((row) => slimRecord(row as Record<string, unknown>)) : body;
  return capText(JSON.stringify({ source: 'financialdatasets', ticker, statement, period, rows: list }));
}

function yahooRows(moduleBody: unknown, limit: number): Record<string, unknown>[] {
  if (!moduleBody || typeof moduleBody !== 'object') return [];
  const record = moduleBody as Record<string, unknown>;
  const nested = Object.values(record).find((value) => Array.isArray(value));
  const list = Array.isArray(nested) ? nested : [];
  return list.slice(0, limit).map((row) => slimRecord((row ?? {}) as Record<string, unknown>));
}

async function yahooStatement(
  fetchImpl: typeof fetch,
  ticker: string,
  statement: Statement,
  period: 'annual' | 'quarterly',
  limit: number,
): Promise<string> {
  const route = STATEMENT_ROUTES[statement];
  const moduleName = period === 'quarterly' ? route.yahooQuarterly : route.yahoo;
  const url = `https://query1.finance.yahoo.com/v10/finance/quoteSummary/${encodeURIComponent(ticker)}?modules=${moduleName}`;
  const body = (await getJson(fetchImpl, url, {})) as {
    quoteSummary?: { result?: Array<Record<string, unknown>>; error?: { description?: string } };
  };
  const result = body.quoteSummary?.result?.[0];
  if (!result) {
    throw new Error(body.quoteSummary?.error?.description ?? 'No statement data');
  }
  return capText(
    JSON.stringify({
      source: 'yahoo',
      ticker,
      statement,
      period,
      rows: yahooRows(result[moduleName], limit),
    }),
  );
}

export function createFinanceTools(deps: ToolDeps = {}, today = () => new Date()): Tool[] {
  const fetchImpl = deps.fetchImpl ?? fetch;
  const env = deps.env ?? process.env;

  const price: Tool = {
    name: 'get_stock_price',
    description:
      'Latest price and recent bars for a stock ticker. Use this for price, performance, and volume questions. Do not use it for revenue or earnings.',
    concurrent: true,
    parameters: {
      type: 'object',
      properties: {
        ticker: { type: 'string', description: 'Ticker symbol, for example AAPL.' },
        range: { type: 'string', enum: [...RANGES], description: 'Lookback window. Defaults to 1mo.' },
      },
      required: ['ticker'],
      additionalProperties: false,
    },
    async execute(args) {
      const ticker = tickerOf(args);
      if (!ticker) return 'Invalid ticker. Pass a symbol such as AAPL.';
      const range = asRange(args.range);
      const apiKey = env.FINANCIAL_DATASETS_API_KEY ?? '';
      try {
        if (apiKey) return await financialDatasetsPrice(fetchImpl, apiKey, ticker, range, today());
        return await yahooPrice(fetchImpl, ticker, range);
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error);
        return `Price lookup failed for ${ticker}: ${message}`;
      }
    },
  };

  const financials: Tool = {
    name: 'get_financials',
    description:
      'Income statement, balance sheet, or cash flow rows for a public company. Use this for revenue, profit, assets, liabilities, and cash flow. Pass one statement per call.',
    concurrent: true,
    parameters: {
      type: 'object',
      properties: {
        ticker: { type: 'string', description: 'Ticker symbol, for example MSFT.' },
        statement: { type: 'string', enum: [...STATEMENTS], description: 'income, balance, or cashflow.' },
        period: { type: 'string', enum: ['annual', 'quarterly'], description: 'Defaults to annual.' },
        limit: { type: 'number', description: 'How many periods to return, from 1 to 8. Defaults to 4.' },
      },
      required: ['ticker', 'statement'],
      additionalProperties: false,
    },
    async execute(args) {
      const ticker = tickerOf(args);
      if (!ticker) return 'Invalid ticker. Pass a symbol such as MSFT.';
      const statement = asStatement(args.statement);
      if (!statement) return 'Invalid statement. Use income, balance, or cashflow.';
      const period = asPeriod(args.period);
      const limit = asLimit(args.limit);
      const apiKey = env.FINANCIAL_DATASETS_API_KEY ?? '';
      try {
        if (apiKey) return await financialDatasetsStatement(fetchImpl, apiKey, ticker, statement, period, limit);
        return await yahooStatement(fetchImpl, ticker, statement, period, limit);
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error);
        return `Financials lookup failed for ${ticker}: ${message}`;
      }
    },
  };

  return [price, financials];
}

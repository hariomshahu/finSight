import type { Tool, ToolDeps } from './types.ts';
import { capText, readString } from './types.ts';

interface SearchHit {
  title?: string;
  url?: string;
  snippet?: string;
}

async function searchExa(fetchImpl: typeof fetch, apiKey: string, query: string): Promise<SearchHit[]> {
  const response = await fetchImpl('https://api.exa.ai/search', {
    method: 'POST',
    headers: { 'x-api-key': apiKey, 'Content-Type': 'application/json' },
    body: JSON.stringify({
      query,
      numResults: 5,
      contents: { highlights: { maxCharacters: 400 } },
    }),
    signal: AbortSignal.timeout(20_000),
  });
  if (!response.ok) throw new Error(`Exa ${response.status}`);
  const body = (await response.json()) as {
    results?: Array<{ title?: string; url?: string; highlights?: string[] }>;
  };
  return (body.results ?? []).map((hit) => ({
    title: hit.title,
    url: hit.url,
    snippet: hit.highlights?.join(' '),
  }));
}

async function searchTavily(fetchImpl: typeof fetch, apiKey: string, query: string): Promise<SearchHit[]> {
  const response = await fetchImpl('https://api.tavily.com/search', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ api_key: apiKey, query, max_results: 5 }),
    signal: AbortSignal.timeout(20_000),
  });
  if (!response.ok) throw new Error(`Tavily ${response.status}`);
  const body = (await response.json()) as {
    results?: Array<{ title?: string; url?: string; content?: string }>;
  };
  return (body.results ?? []).map((hit) => ({
    title: hit.title,
    url: hit.url,
    snippet: hit.content,
  }));
}

export function createSearchTool(deps: ToolDeps = {}): Tool | null {
  const fetchImpl = deps.fetchImpl ?? fetch;
  const env = deps.env ?? process.env;
  const exaKey = env.EXASEARCH_API_KEY ?? '';
  const tavilyKey = env.TAVILY_API_KEY ?? '';
  if (!exaKey && !tavilyKey) return null;

  return {
    name: 'web_search',
    description:
      'Search the web for recent news, filings commentary, and context that price and statement tools do not cover. Prefer finance tools for numbers.',
    concurrent: true,
    parameters: {
      type: 'object',
      properties: {
        query: { type: 'string', description: 'Search query.' },
      },
      required: ['query'],
      additionalProperties: false,
    },
    async execute(args) {
      const query = readString(args, 'query');
      if (!query) return 'Missing query.';
      const errors: string[] = [];
      if (exaKey) {
        try {
          const hits = await searchExa(fetchImpl, exaKey, query);
          return capText(JSON.stringify({ source: 'exa', query, hits }));
        } catch (error) {
          errors.push(error instanceof Error ? error.message : String(error));
        }
      }
      if (tavilyKey) {
        try {
          const hits = await searchTavily(fetchImpl, tavilyKey, query);
          return capText(JSON.stringify({ source: 'tavily', query, hits }));
        } catch (error) {
          errors.push(error instanceof Error ? error.message : String(error));
        }
      }
      return `Web search failed: ${errors.join(' | ')}`;
    },
  };
}

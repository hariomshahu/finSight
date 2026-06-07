import type { Tool } from '../tools/types.ts';

export function formatDate(date: Date): string {
  return date.toLocaleDateString('en-US', {
    weekday: 'long',
    year: 'numeric',
    month: 'long',
    day: 'numeric',
    timeZone: 'UTC',
  });
}

export function buildSystemPrompt(tools: Tool[], today = new Date()): string {
  const catalog = tools
    .map((tool) => `- ${tool.name}: ${tool.description}`)
    .join('\n');

  return `You are finSight, a financial research agent. Today is ${formatDate(today)}.

Turn the user's question into a short research plan, then gather evidence with tools before you state prices, revenues, or other market figures. Call the tools you need, read the results, and stop when you can answer. When you are done, reply with the answer and no further tool calls.

Rules:
- Do not invent numbers. If a tool fails or data is missing, say so.
- Prefer get_stock_price for prices and get_financials for statements. Use web_search for news and context.
- Keep the answer concise. Cite the figures you retrieved and the period they cover.
- This is research, not investment, tax, or legal advice.

Tools:
${catalog || '- none configured'}`;
}

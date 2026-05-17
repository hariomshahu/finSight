import type { Tool, ToolDeps } from './types.ts';
import { createFinanceTools } from './finance.ts';
import { createSearchTool } from './search.ts';

export function createTools(deps: ToolDeps = {}): Tool[] {
  const search = createSearchTool(deps);
  return [...createFinanceTools(deps), ...(search ? [search] : [])];
}

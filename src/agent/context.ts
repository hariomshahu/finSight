import type { ChatMessage } from '../types.ts';

export function estimateTokens(messages: ChatMessage[]): number {
  return Math.ceil(JSON.stringify(messages).length / 4);
}

/**
 * Drop narration on older assistant turns that already have tool calls.
 * The tool_calls stay so the following tool messages remain valid.
 */
export function stripOldThinking(messages: ChatMessage[], keepLast = 2): ChatMessage[] {
  const assistantTurns = messages
    .map((message, index) => (message.role === 'assistant' && message.tool_calls?.length ? index : -1))
    .filter((index) => index >= 0);
  const drop = new Set(assistantTurns.slice(0, -keepLast));
  return messages.map((message, index) => {
    if (!drop.has(index) || message.role !== 'assistant') return message;
    return { ...message, content: null };
  });
}

/**
 * Replace the oldest tool payloads with a short placeholder once the thread
 * is past the token threshold. Recent results stay intact.
 */
export function clearOldestToolResults(
  messages: ChatMessage[],
  keep: number,
): { messages: ChatMessage[]; cleared: number } {
  const toolIndexes = messages
    .map((message, index) => (message.role === 'tool' ? index : -1))
    .filter((index) => index >= 0);
  const clearIndexes = toolIndexes.slice(0, Math.max(0, toolIndexes.length - keep));
  if (clearIndexes.length === 0) return { messages, cleared: 0 };
  const clear = new Set(clearIndexes);
  const next = messages.map((message, index) => {
    if (!clear.has(index) || message.role !== 'tool') return message;
    if (message.content.startsWith('[cleared')) return message;
    return { ...message, content: `[cleared tool result from ${message.name}]` };
  });
  const cleared = next.filter((message, index) => clear.has(index) && message.role === 'tool' && message.content.startsWith('[cleared')).length;
  return { messages: next, cleared };
}

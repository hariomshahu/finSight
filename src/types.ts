export interface FunctionCall {
  id: string;
  type: 'function';
  function: {
    name: string;
    arguments: string;
  };
}

export type ChatMessage =
  | { role: 'system'; content: string }
  | { role: 'user'; content: string }
  | { role: 'assistant'; content: string | null; tool_calls?: FunctionCall[] }
  | { role: 'tool'; tool_call_id: string; name: string; content: string };

export interface ToolCallRequest {
  id: string;
  name: string;
  arguments: string;
}

export interface LlmResponse {
  content: string | null;
  toolCalls: ToolCallRequest[];
  inputTokens?: number;
  outputTokens?: number;
}

export interface JsonSchema {
  type: 'object';
  properties: Record<string, { type: string; description?: string; enum?: string[] }>;
  required?: string[];
  additionalProperties?: boolean;
}

export interface ToolCallRecord {
  tool: string;
  args: Record<string, unknown>;
  result: string;
}

export type AgentEvent =
  | { type: 'thinking'; message: string }
  | { type: 'tool_start'; name: string; args: Record<string, unknown> }
  | { type: 'tool_end'; name: string; args: Record<string, unknown>; result: string }
  | { type: 'tool_error'; name: string; error: string }
  | { type: 'context_cleared'; clearedCount: number; keptCount: number }
  | {
      type: 'done';
      answer: string;
      iterations: number;
      totalTime: number;
      toolCalls: ToolCallRecord[];
    };

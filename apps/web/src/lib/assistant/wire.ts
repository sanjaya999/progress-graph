/** OpenAI Chat Completions message shapes, exactly as sent to and stored for the provider. */

export interface WireToolCall {
  id: string;
  type: 'function';
  function: { name: string; arguments: string };
}

export type WireMessage =
  | { role: 'system'; content: string }
  | { role: 'user'; content: string }
  | { role: 'assistant'; content: string | null; tool_calls?: WireToolCall[] }
  | { role: 'tool'; tool_call_id: string; content: string };

export type WireRole = WireMessage['role'];

export interface Usage {
  promptTokens: number;
  completionTokens: number;
  cachedTokens: number;
}

/** One persisted wire message. `wire` is the exact JSON text replayed to the provider. */
export interface StoredMessage {
  seq: number;
  role: Exclude<WireRole, 'system'>;
  wire: string;
  createdAt: Date;
}

export function parseWire(stored: Pick<StoredMessage, 'wire'>): WireMessage {
  return JSON.parse(stored.wire) as WireMessage;
}

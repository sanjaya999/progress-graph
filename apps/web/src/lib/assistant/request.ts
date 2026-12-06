import { quirksFor } from './provider';
import type { StoredMessage } from './wire';

/**
 * Builds the request body by concatenating stored wire strings, never by
 * re-serializing parsed objects. Turn N's messages array is therefore a
 * byte-identical prefix of turn N+1's, which is what provider prompt caches key on.
 */
export function buildRequestBody({ model, baseUrl, conversationId, systemWire, toolsJson, messages }: {
  model: string;
  baseUrl: string;
  conversationId: string;
  systemWire: string;
  toolsJson: string;
  messages: Pick<StoredMessage, 'wire'>[];
}): string {
  const fields = [
    `"model":${JSON.stringify(model)}`,
    '"stream":true',
    '"stream_options":{"include_usage":true}',
    ...(quirksFor(baseUrl).promptCacheKey ? [`"prompt_cache_key":${JSON.stringify(conversationId)}`] : []),
    `"tools":${toolsJson}`,
    `"messages":[${[systemWire, ...messages.map(({ wire }) => wire)].join(',')}]`,
  ];
  return `{${fields.join(',')}}`;
}

/** Roughly 24k tokens of history at ~4 characters per token. */
export const WINDOW_BUDGET_CHARS = 96_000;

/**
 * History is sent from `start` onward. A sliding window would change the
 * prefix on every turn and defeat the cache, so the start only moves when the
 * window outgrows the budget, and then it jumps far enough to free half of it.
 * It always lands on a user message, so an assistant tool call is never
 * separated from its tool results.
 */
export function nextWindowStart(
  messages: Pick<StoredMessage, 'seq' | 'role' | 'wire'>[],
  start: number,
  { budget = WINDOW_BUDGET_CHARS, fixed = 0 } = {},
): number {
  const visible = messages.filter(({ seq }) => seq >= start);
  const size = (from: number) => visible.reduce((total, { seq, wire }) => total + (seq >= from ? wire.length : 0), fixed);
  if (size(start) <= budget) return start;

  const userSeqs = visible.filter(({ role, seq }) => role === 'user' && seq > start).map(({ seq }) => seq);
  return userSeqs.find((seq) => size(seq) <= budget / 2) ?? userSeqs.at(-1) ?? start;
}

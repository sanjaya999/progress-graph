import type { Usage, WireToolCall } from './wire';

/**
 * Incremental Server-Sent Events parser. Feed it decoded text in arbitrary
 * chunks; it returns the `data` payload of every completed event. Lines may be
 * split anywhere, including inside a CRLF pair.
 */
export class SseParser {
  private buffer = '';
  private data: string[] = [];

  push(text: string): string[] {
    this.buffer += text;
    const events: string[] = [];
    let newline: number;
    while ((newline = this.buffer.search(/\r\n|\r|\n/)) !== -1) {
      // A trailing \r may be the first half of \r\n; wait for the next chunk.
      if (this.buffer[newline] === '\r' && newline === this.buffer.length - 1) break;
      const line = this.buffer.slice(0, newline);
      this.buffer = this.buffer.slice(newline + (this.buffer.startsWith('\r\n', newline) ? 2 : 1));
      this.line(line, events);
    }
    return events;
  }

  /** Flushes an event the stream ended without a blank line after. */
  end(): string[] {
    const events: string[] = [];
    if (this.buffer) this.line(this.buffer, events);
    this.buffer = '';
    this.line('', events);
    return events;
  }

  private line(line: string, events: string[]) {
    if (line === '') {
      if (this.data.length) events.push(this.data.join('\n'));
      this.data = [];
      return;
    }
    if (line.startsWith(':')) return;
    const colon = line.indexOf(':');
    const field = colon === -1 ? line : line.slice(0, colon);
    if (field !== 'data') return;
    const value = colon === -1 ? '' : line.slice(colon + 1);
    this.data.push(value.startsWith(' ') ? value.slice(1) : value);
  }
}

export class ProviderError extends Error {
  constructor(message: string, readonly status?: number) {
    super(message);
  }
}

/** Reads the error message out of the JSON bodies providers send (OpenAI, OpenRouter, Gemini, Groq…). */
export function providerErrorMessage(body: unknown): string | undefined {
  if (typeof body === 'string') return body.trim() || undefined;
  if (Array.isArray(body)) return providerErrorMessage(body[0]);
  if (typeof body !== 'object' || body === null) return undefined;
  const record = body as Record<string, unknown>;
  if (record.error !== undefined) return providerErrorMessage(record.error) ?? 'Provider error';
  return typeof record.message === 'string' ? record.message : undefined;
}

function count(value: unknown) {
  return typeof value === 'number' && Number.isFinite(value) && value >= 0 ? Math.round(value) : 0;
}

/**
 * Normalizes `usage` across providers. Cached prompt tokens are reported as
 * `prompt_tokens_details.cached_tokens` (OpenAI, OpenRouter, Groq, Gemini),
 * `prompt_cache_hit_tokens` (DeepSeek), or `cache_read_input_tokens`.
 */
export function normalizeUsage(raw: unknown): Usage | null {
  if (typeof raw !== 'object' || raw === null) return null;
  const usage = raw as Record<string, unknown>;
  const details = (usage.prompt_tokens_details ?? {}) as Record<string, unknown>;
  const promptTokens = count(usage.prompt_tokens ?? usage.input_tokens);
  const cached = count(details?.cached_tokens ?? usage.prompt_cache_hit_tokens ?? usage.cache_read_input_tokens);
  return {
    promptTokens,
    completionTokens: count(usage.completion_tokens ?? usage.output_tokens),
    cachedTokens: Math.min(cached, promptTokens),
  };
}

export interface AssembledReply {
  content: string;
  toolCalls: WireToolCall[];
  usage: Usage | null;
  finishReason: string | null;
}

interface ToolCallDraft {
  id: string;
  name: string;
  arguments: string;
}

/**
 * Assembles streamed `chat.completion.chunk` objects into one assistant reply.
 * Tool call fragments are keyed by `index`; providers that omit the index on
 * single-call streams, omit ids, or send usage in a trailing chunk with no
 * choices are all handled.
 */
export class ReplyAssembler {
  private content = '';
  private drafts = new Map<number, ToolCallDraft>();
  private usage: Usage | null = null;
  private finishReason: string | null = null;

  constructor(private readonly maxChars: number) {}

  /** Returns the text delta in this chunk, if any. */
  push(chunk: unknown): string {
    if (typeof chunk !== 'object' || chunk === null) return '';
    const record = chunk as Record<string, unknown>;
    if (record.error !== undefined) throw new ProviderError(providerErrorMessage(record) ?? 'Provider error');
    if (record.usage) this.usage = normalizeUsage(record.usage) ?? this.usage;

    const choice = Array.isArray(record.choices) ? record.choices[0] as Record<string, unknown> | undefined : undefined;
    if (!choice) return '';
    if (typeof choice.finish_reason === 'string') this.finishReason = choice.finish_reason;
    // Non-streaming replies carry `message`; streamed chunks carry `delta`.
    const delta = (choice.delta ?? choice.message ?? {}) as Record<string, unknown>;

    for (const [position, call] of (Array.isArray(delta.tool_calls) ? delta.tool_calls : []).entries()) {
      this.pushToolCall(call as Record<string, unknown>, position);
    }
    const text = typeof delta.content === 'string' ? delta.content : '';
    this.content += text;
    if (this.size() > this.maxChars) throw new ProviderError('The reply was too long');
    return text;
  }

  private pushToolCall(call: Record<string, unknown>, position: number) {
    const index = typeof call.index === 'number' ? call.index : position;
    const fn = (call.function ?? {}) as Record<string, unknown>;
    const draft = this.drafts.get(index) ?? { id: '', name: '', arguments: '' };
    if (typeof call.id === 'string' && call.id) draft.id = call.id;
    if (typeof fn.name === 'string') draft.name += fn.name;
    if (typeof fn.arguments === 'string') draft.arguments += fn.arguments;
    else if (fn.arguments && typeof fn.arguments === 'object') draft.arguments += JSON.stringify(fn.arguments);
    this.drafts.set(index, draft);
  }

  private size() {
    let size = this.content.length;
    for (const draft of this.drafts.values()) size += draft.arguments.length + draft.name.length;
    return size;
  }

  /** `idPrefix` names calls whose provider sent no id (or a duplicate), so replays stay stable. */
  finish(idPrefix: string): AssembledReply {
    const seen = new Set<string>();
    const toolCalls = [...this.drafts.entries()]
      .sort(([a], [b]) => a - b)
      .filter(([, draft]) => draft.name)
      .map(([, draft], index): WireToolCall => {
        const id = draft.id && !seen.has(draft.id) ? draft.id : `${idPrefix}_${index}`;
        seen.add(id);
        return { id, type: 'function', function: { name: draft.name, arguments: draft.arguments || '{}' } };
      });
    return { content: this.content, toolCalls, usage: this.usage, finishReason: this.finishReason };
  }
}

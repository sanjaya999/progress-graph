import { ProviderError, providerErrorMessage, ReplyAssembler, SseParser } from './stream';
import type { AssembledReply } from './stream';

export interface ProviderConfig {
  /** Already checked by `normalizeBaseUrl`. */
  baseUrl: string;
  apiKey: string | null;
  model: string;
}

/**
 * Provider-specific request fields, keyed by host. Unknown hosts get none:
 * strict OpenAI-compatible servers reject parameters they do not know.
 */
const QUIRKS: Record<string, { promptCacheKey?: boolean; portableSchema?: boolean }> = {
  'api.openai.com': { promptCacheKey: true },
  'generativelanguage.googleapis.com': { portableSchema: true },
};

export function quirksFor(baseUrl: string) {
  return QUIRKS[new URL(baseUrl).hostname] ?? {};
}

const REQUEST_TIMEOUT_MS = 120_000;
const MODELS_TIMEOUT_MS = 15_000;
const MAX_STREAM_BYTES = 4_000_000;
const MAX_REPLY_CHARS = 60_000;
const MAX_ERROR_BYTES = 16_000;

function headers(config: Pick<ProviderConfig, 'apiKey'>, accept: string) {
  return {
    Accept: accept,
    'Content-Type': 'application/json',
    ...(config.apiKey ? { Authorization: `Bearer ${config.apiKey}` } : {}),
  };
}

async function send(url: string, init: RequestInit, timeoutMs: number, signal?: AbortSignal) {
  const timeout = AbortSignal.timeout(timeoutMs);
  let response: Response;
  try {
    response = await fetch(url, {
      ...init,
      redirect: 'manual',
      cache: 'no-store',
      signal: signal ? AbortSignal.any([signal, timeout]) : timeout,
    });
  } catch (error) {
    if (timeout.aborted) throw new ProviderError('The provider did not respond in time');
    if (signal?.aborted) throw error;
    throw new ProviderError('Could not reach the provider. Check the base URL.');
  }
  if (response.status >= 300 && response.status < 400) {
    await response.body?.cancel();
    throw new ProviderError('The provider redirected the request. Check the base URL.', response.status);
  }
  if (!response.ok) {
    const text = await readCapped(response, MAX_ERROR_BYTES);
    let body: unknown = text;
    try {
      body = JSON.parse(text);
    } catch {
      // Plain-text error bodies are used as-is.
    }
    throw new ProviderError(
      `${providerErrorMessage(body)?.slice(0, 300) ?? 'Request failed'} (HTTP ${response.status})`,
      response.status,
    );
  }
  return response;
}

async function readCapped(response: Response, maxBytes: number) {
  const reader = response.body?.getReader();
  if (!reader) return '';
  const decoder = new TextDecoder();
  let text = '';
  let bytes = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    bytes += value.byteLength;
    text += decoder.decode(value, { stream: true });
    if (bytes >= maxBytes) {
      await reader.cancel();
      break;
    }
  }
  return text;
}

/**
 * Streams one chat completion. Yields text deltas as they arrive and returns
 * the assembled reply. `body` is sent byte-for-byte as built by the caller.
 */
export async function* streamCompletion(
  config: ProviderConfig,
  body: string,
  { signal, idPrefix }: { signal?: AbortSignal; idPrefix: string },
): AsyncGenerator<string, AssembledReply> {
  const response = await send(`${config.baseUrl}/chat/completions`, {
    method: 'POST',
    headers: headers(config, 'text/event-stream, application/json'),
    body,
  }, REQUEST_TIMEOUT_MS, signal);

  const assembler = new ReplyAssembler(MAX_REPLY_CHARS);
  if (response.headers.get('content-type')?.includes('application/json')) {
    // A provider that ignores `stream: true` answers with one completion object.
    const text = assembler.push(JSON.parse(await readCapped(response, MAX_STREAM_BYTES)));
    if (text) yield text;
    return assembler.finish(idPrefix);
  }

  const reader = response.body?.getReader();
  if (!reader) throw new ProviderError('The provider sent an empty response');
  const decoder = new TextDecoder();
  const parser = new SseParser();
  let bytes = 0;
  let finished = false;
  try {
    while (!finished) {
      const { done, value } = await reader.read();
      const events = done ? parser.end() : parser.push(decoder.decode(value, { stream: true }));
      if (!done) {
        bytes += value.byteLength;
        if (bytes > MAX_STREAM_BYTES) throw new ProviderError('The reply was too long');
      }
      for (const data of events) {
        if (data === '[DONE]') {
          finished = true;
          break;
        }
        let chunk: unknown;
        try {
          chunk = JSON.parse(data);
        } catch {
          continue;
        }
        const text = assembler.push(chunk);
        if (text) yield text;
      }
      if (done) break;
    }
  } finally {
    await reader.cancel().catch(() => {});
  }
  return assembler.finish(idPrefix);
}

/** `GET {baseUrl}/models`, used to test a connection and offer a model picker. */
export async function listModels(config: Pick<ProviderConfig, 'baseUrl' | 'apiKey'>): Promise<string[]> {
  const response = await send(`${config.baseUrl}/models`, {
    method: 'GET',
    headers: headers(config, 'application/json'),
  }, MODELS_TIMEOUT_MS);
  let body: unknown;
  try {
    body = JSON.parse(await readCapped(response, MAX_STREAM_BYTES));
  } catch {
    throw new ProviderError('The provider did not return a model list');
  }
  const data = (body as { data?: unknown })?.data;
  if (!Array.isArray(data)) throw new ProviderError('The provider did not return a model list');
  const ids = data.flatMap((model) => {
    const id = (model as { id?: unknown })?.id;
    // Gemini's OpenAI-compatible API lists "models/<id>" but accepts the bare id.
    return typeof id === 'string' && id ? [id.replace(/^models\//, '')] : [];
  });
  return [...new Set(ids)].sort((a, b) => a.localeCompare(b));
}

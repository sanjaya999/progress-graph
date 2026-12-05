import type { AssistantStreamEvent } from '@progress-graph/core';
import { HttpError } from '@/lib/http';
import { ProviderError } from './stream';
import type { Invoker } from './tools';

/**
 * Calls a registry route handler in-process as the person making this request:
 * only their Authorization header and cookie are forwarded, so the handler
 * authenticates and scopes the call exactly as it would over HTTP.
 */
export function routeInvoker(source: Request): Invoker {
  const auth = new Headers();
  for (const name of ['authorization', 'cookie']) {
    const value = source.headers.get(name);
    if (value) auth.set(name, value);
  }
  const origin = new URL(source.url).origin;

  return async ({ handler, method, path, id, query, body }) => {
    const url = new URL(`/api/${path}`, origin);
    for (const [key, value] of Object.entries(query ?? {})) url.searchParams.set(key, value);
    const headers = new Headers(auth);
    if (body !== undefined) headers.set('content-type', 'application/json');
    const response = await handler(
      new Request(url, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) }),
      { params: Promise.resolve({ id: id ?? '' }) },
    );
    return { status: response.status, body: await response.json().catch(() => null) };
  };
}

/**
 * Streams events as NDJSON. The turn runs to completion even if the client
 * disconnects, so the reply is saved and shows up when the chat is reopened.
 */
export function ndjsonResponse(events: AsyncIterable<AssistantStreamEvent>) {
  const encoder = new TextEncoder();
  let open = true;
  const stream = new ReadableStream<Uint8Array>({
    async start(controller) {
      const send = (event: AssistantStreamEvent) => {
        if (open) controller.enqueue(encoder.encode(`${JSON.stringify(event)}\n`));
      };
      try {
        for await (const event of events) send(event);
      } catch (error) {
        const known = error instanceof ProviderError || error instanceof HttpError;
        if (!known) console.error('Assistant turn failed', { type: error instanceof Error ? error.name : typeof error });
        send({ type: 'error', message: known ? error.message : 'Something went wrong. Try again.' });
      }
      send({ type: 'done' });
      if (open) controller.close();
    },
    cancel() {
      open = false;
    },
  });
  return new Response(stream, {
    headers: { 'Content-Type': 'application/x-ndjson; charset=utf-8', 'X-Accel-Buffering': 'no' },
  });
}

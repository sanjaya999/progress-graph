import { sendAssistantMessageSchema } from '@progress-graph/core';
import { authenticated } from '@/lib/auth';
import { startMessage } from '@/lib/assistant/harness';
import { ndjsonResponse, routeInvoker } from '@/lib/assistant/invoke';
import { providerFor, storeFor } from '@/lib/assistant/service';
import { preflight, readBody } from '@/lib/http';
import type { IdContext } from '@/lib/http';

export const OPTIONS = preflight;
export const maxDuration = 300;

/** Sends a message and streams the reply as NDJSON `AssistantStreamEvent`s. */
export const POST = authenticated(async (request, userId, { params }: IdContext) => {
  const { id } = await params;
  const { text, context } = await readBody(request, sendAssistantMessageSchema);
  const store = storeFor(userId);
  const [conversation, provider] = await Promise.all([store.conversation(id), providerFor(store)]);
  const events = await startMessage({ store, provider, conversation, invoke: routeInvoker(request) }, text, context);
  return ndjsonResponse(events);
});

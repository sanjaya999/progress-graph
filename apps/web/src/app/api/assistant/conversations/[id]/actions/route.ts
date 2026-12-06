import { resolveAssistantActionsSchema } from '@progress-graph/core';
import { authenticated } from '@/lib/auth';
import { startResolve } from '@/lib/assistant/harness';
import { ndjsonResponse, routeInvoker } from '@/lib/assistant/invoke';
import { providerFor, storeFor } from '@/lib/assistant/service';
import { preflight, readBody } from '@/lib/http';
import type { IdContext } from '@/lib/http';

export const OPTIONS = preflight;
export const maxDuration = 300;

/**
 * Confirms or cancels the pending changes of a conversation, then streams the
 * model's follow-up. The body carries decisions only; confirmed changes run
 * with the arguments the server validated and stored.
 */
export const POST = authenticated(async (request, userId, { params }: IdContext) => {
  const { id } = await params;
  const { decisions } = await readBody(request, resolveAssistantActionsSchema);
  const store = storeFor(userId);
  const [conversation, provider] = await Promise.all([store.conversation(id), providerFor(store)]);
  const events = await startResolve({ store, provider, conversation, invoke: routeInvoker(request) }, decisions);
  return ndjsonResponse(events);
});

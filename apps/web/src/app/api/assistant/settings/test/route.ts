import { assistantConnectionTestSchema } from '@progress-graph/core';
import type { AssistantConnectionTest } from '@progress-graph/core';
import { authenticated } from '@/lib/auth';
import { listModels } from '@/lib/assistant/provider';
import { checkedBaseUrl, storedKey, storeFor } from '@/lib/assistant/service';
import { ProviderError } from '@/lib/assistant/stream';
import { json, preflight, readBody } from '@/lib/http';

export const OPTIONS = preflight;

/** Lists the provider's models with the given (or saved) key. Provider failures are a result, not an error. */
export const POST = authenticated(async (request, userId) => {
  const input = await readBody(request, assistantConnectionTestSchema);
  const baseUrl = await checkedBaseUrl(input.baseUrl);
  const apiKey = input.apiKey ?? storedKey(await storeFor(userId).settings(), userId);
  try {
    return json({ ok: true, models: await listModels({ baseUrl, apiKey }) } satisfies AssistantConnectionTest);
  } catch (error) {
    if (!(error instanceof ProviderError)) throw error;
    return json({ ok: false, models: [], error: error.message } satisfies AssistantConnectionTest);
  }
});

import { assistantSettingsInputSchema } from '@progress-graph/core';
import { authenticated } from '@/lib/auth';
import { encryptSecret, keyHint } from '@/lib/assistant/secret';
import { checkedBaseUrl, settingsView, storeFor } from '@/lib/assistant/service';
import { json, preflight, readBody } from '@/lib/http';

export const OPTIONS = preflight;

export const GET = authenticated(async (_request, userId) => {
  const store = storeFor(userId);
  return json({ settings: await settingsView(store, await store.settings()) });
});

export const PUT = authenticated(async (request, userId) => {
  const { baseUrl, model, apiKey } = await readBody(request, assistantSettingsInputSchema);
  const store = storeFor(userId);
  const row = await store.saveSettings({
    baseUrl: await checkedBaseUrl(baseUrl),
    model,
    ...(apiKey ? { apiKeyCiphertext: encryptSecret(apiKey, userId), apiKeyHint: keyHint(apiKey) } : {}),
  });
  return json({ settings: await settingsView(store, row) });
});

export const DELETE = authenticated(async (_request, userId) => {
  await storeFor(userId).deleteSettings();
  return json({ ok: true });
});

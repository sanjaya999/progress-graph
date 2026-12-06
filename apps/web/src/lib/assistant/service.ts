import type { AssistantSettings } from '@progress-graph/core';
import { getDb } from '@/db';
import { HttpError } from '@/lib/http';
import type { ProviderConfig } from './provider';
import { decryptSecret } from './secret';
import { assistantStore } from './store';
import type { AssistantStore, SettingsRow } from './store';
import { assertResolvesPublic, normalizeBaseUrl, UnsafeUrlError } from './url-guard';

export function storeFor(userId: string) {
  return assistantStore(getDb(), userId);
}

/** Parses and resolves a base URL at the API boundary, reporting a guard failure as a field error. */
export async function checkedBaseUrl(input: string) {
  try {
    const baseUrl = normalizeBaseUrl(input);
    await assertResolvesPublic(baseUrl);
    return baseUrl;
  } catch (error) {
    if (error instanceof UnsafeUrlError) throw new HttpError(400, 'Invalid input', [{ path: 'baseUrl', message: error.message }]);
    throw error;
  }
}

/** The stored key, or null when none is saved. Throws when it can no longer be decrypted. */
export function storedKey(row: SettingsRow | undefined, userId: string) {
  if (!row?.apiKeyCiphertext) return null;
  const key = decryptSecret(row.apiKeyCiphertext, userId);
  if (key === null) throw new HttpError(409, 'Your saved API key can no longer be read. Enter it again in AI settings.');
  return key;
}

export async function providerFor(store: AssistantStore): Promise<ProviderConfig> {
  const row = await store.settings();
  if (!row) throw new HttpError(409, 'Connect a model in AI settings first');
  // Re-check on use: a URL saved under an older, looser rule must not be fetched.
  return { baseUrl: await checkedBaseUrl(row.baseUrl), model: row.model, apiKey: storedKey(row, store.userId) };
}

export async function settingsView(store: AssistantStore, row?: SettingsRow): Promise<AssistantSettings> {
  const totals = await store.usageTotals();
  return {
    configured: Boolean(row),
    baseUrl: row?.baseUrl ?? null,
    model: row?.model ?? null,
    hasKey: Boolean(row?.apiKeyCiphertext),
    keyHint: row?.apiKeyHint ?? null,
    usage: { ...totals, cacheHitRate: totals.promptTokens ? totals.cachedTokens / totals.promptTokens : null },
  };
}

export function conversationRecord(row: { id: string; title: string; createdAt: Date; updatedAt: Date }) {
  return { id: row.id, title: row.title, createdAt: row.createdAt.toISOString(), updatedAt: row.updatedAt.toISOString() };
}

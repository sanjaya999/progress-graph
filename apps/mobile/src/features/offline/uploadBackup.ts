/** Runs an offline backup's upload into the signed-in account with the real API and device storage. */
import { api } from '../../lib/api';
import type { OfflineSnapshot } from '../../lib/local';
import { importIntoAccount } from '../../lib/onlineImport';
import type { ImportLedger, ImportProgress, ImportResult } from '../../lib/onlineImport';
import { STORAGE_KEYS, readJson, writeJson } from '../../lib/storage';
import { reloadAllData } from '../../lib/sync';

export async function uploadBackup(
  snapshot: OfflineSnapshot,
  accountId: string,
  onProgress: (progress: ImportProgress) => void,
): Promise<ImportResult> {
  const result = await importIntoAccount({
    snapshot,
    accountId,
    client: api,
    ledger: {
      read: () => readJson<ImportLedger>(STORAGE_KEYS.onlineImport),
      write: (ledger) => writeJson(STORAGE_KEYS.onlineImport, ledger),
    },
    onProgress,
  });
  if (result.starterFavoriteIds.length > 0) {
    // Same key as useStarterFavorites: the server keeps no favorites for starter foods.
    const key = `${STORAGE_KEYS.starterFavorites}.${accountId}`;
    const current = (await readJson<string[]>(key)) ?? [];
    await writeJson(key, [...new Set([...current, ...result.starterFavoriteIds])]);
  }
  await reloadAllData();
  return result;
}

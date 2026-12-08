/**
 * Offline backups as files: exported through the share sheet, picked back in,
 * and the copy kept for the account the user signs in to next.
 */
import AsyncStorage from '@react-native-async-storage/async-storage';
import * as DocumentPicker from 'expo-document-picker';
import * as FileSystem from 'expo-file-system';
import * as Sharing from 'expo-sharing';

import { todayKey } from '../../lib/format';
import type { OfflineSnapshot } from '../../lib/local';
import { STORAGE_KEYS, readJson } from '../../lib/storage';

// The on-device store loads only when a backup is made or read.
const local = () => import('../../lib/local');

async function writeSnapshotFile(uri: string): Promise<OfflineSnapshot> {
  const { exportSnapshot } = await local();
  const snapshot = await exportSnapshot();
  await FileSystem.writeAsStringAsync(uri, JSON.stringify(snapshot));
  return snapshot;
}

/** Writes every local record to `progress-graph-YYYY-MM-DD.json` and opens the share sheet. */
export async function shareBackup(): Promise<void> {
  if (!FileSystem.cacheDirectory) throw new Error('This phone has no cache folder to write the backup to.');
  if (!(await Sharing.isAvailableAsync())) throw new Error('Sharing isn’t available on this phone.');
  const uri = `${FileSystem.cacheDirectory}progress-graph-${todayKey()}.json`;
  await writeSnapshotFile(uri);
  await Sharing.shareAsync(uri, {
    mimeType: 'application/json',
    UTI: 'public.json',
    dialogTitle: 'Save or send your Progress Graph data',
  });
}

async function readSnapshotFile(uri: string): Promise<OfflineSnapshot> {
  const text = await FileSystem.readAsStringAsync(uri);
  let json: unknown;
  try {
    json = JSON.parse(text);
  } catch {
    throw new Error('That file isn’t a Progress Graph backup.');
  }
  const { parseSnapshot } = await local();
  return parseSnapshot(json);
}

/** Lets the user pick a backup file. Null when they cancel; throws a readable message for a file that isn't one. */
export async function pickBackup(): Promise<OfflineSnapshot | null> {
  // Android file managers often label .json files as plain or binary, so any file may be picked and then checked.
  const result = await DocumentPicker.getDocumentAsync({ type: '*/*', copyToCacheDirectory: true, multiple: false });
  if (result.canceled || !result.assets[0]) return null;
  return readSnapshotFile(result.assets[0].uri);
}

/** Offline data kept for upload after the user signs in. */
interface PendingTransfer {
  uri: string;
  exportedAt: string;
}

/**
 * Exports the offline data to a file that survives sign-in, and remembers it
 * so the account signed in next offers to upload it. Kept in the documents
 * folder, which the system never clears on its own.
 */
export async function prepareTransfer(): Promise<void> {
  if (!FileSystem.documentDirectory) throw new Error('This phone has no folder to keep your data in.');
  const uri = `${FileSystem.documentDirectory}offline-transfer.json`;
  const { exportedAt } = await writeSnapshotFile(uri);
  await AsyncStorage.setItem(STORAGE_KEYS.offlineTransfer, JSON.stringify({ uri, exportedAt } satisfies PendingTransfer));
}

/** The offline data waiting for upload, or null when there is none or its file is gone. */
export async function readTransfer(): Promise<OfflineSnapshot | null> {
  const pending = await readJson<PendingTransfer>(STORAGE_KEYS.offlineTransfer);
  if (!pending) return null;
  try {
    return await readSnapshotFile(pending.uri);
  } catch {
    return null;
  }
}

/** Forgets the pending upload once it is done or declined for good. Local data is untouched. */
export async function clearTransfer(): Promise<void> {
  const pending = await readJson<PendingTransfer>(STORAGE_KEYS.offlineTransfer);
  await AsyncStorage.removeItem(STORAGE_KEYS.offlineTransfer);
  if (pending) await FileSystem.deleteAsync(pending.uri, { idempotent: true }).catch(() => {});
}

/**
 * Unsent text per chat. Kept in the folder that holds unsent pictures, which sign-out deletes, and
 * not in AsyncStorage, which it does not.
 */
import * as FileSystem from 'expo-file-system';

const SAVE_AFTER_MS = 500;

let owner: string | null = null;
let drafts: Record<string, string> = {};
let loading: Promise<void> = Promise.resolve();
let timer: ReturnType<typeof setTimeout> | null = null;

const fileOf = (userId: string) => `${FileSystem.documentDirectory}social/${userId.replace(/[^A-Za-z0-9_-]/g, '_')}/drafts.json`;

function save() {
  timer = null;
  // The folder is gone after sign-out, and then this must not bring it back.
  if (owner) FileSystem.writeAsStringAsync(fileOf(owner), JSON.stringify(drafts)).catch(() => {});
}

/** Reads the account's drafts once. */
export function loadDrafts(userId: string): Promise<void> {
  if (owner === userId) return loading;
  owner = userId;
  drafts = {};
  loading = FileSystem.readAsStringAsync(fileOf(userId)).then(
    (text) => {
      if (owner !== userId) return;
      const stored: unknown = JSON.parse(text);
      if (stored && typeof stored === 'object') drafts = { ...(stored as Record<string, string>), ...drafts };
    },
    () => {},
  ).catch(() => {});
  return loading;
}

export const draftOf = (chatId: string) => (typeof drafts[chatId] === 'string' ? drafts[chatId] : '');

export function setDraft(chatId: string, text: string): void {
  if (draftOf(chatId) === text) return;
  if (text) drafts[chatId] = text;
  else delete drafts[chatId];
  if (timer) clearTimeout(timer);
  timer = setTimeout(save, SAVE_AFTER_MS);
}

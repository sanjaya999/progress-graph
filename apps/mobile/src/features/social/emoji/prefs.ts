/** Recent emoji and the chosen skin tone, kept on this phone only. */
import { addRecentEmoji, emojiCategories, parseRecentEmoji, parseSkinTone } from '@progress-graph/core';
import type { SkinTone } from '@progress-graph/core';
import { useSyncExternalStore } from 'react';

import { readJson, writeJson } from '../../../lib/storage';

const RECENTS_KEY = 'pg.emojiRecents';
const TONE_KEY = 'pg.emojiTone';

interface EmojiPrefs {
  recents: readonly string[];
  tone: SkinTone;
}

let prefs: EmojiPrefs = { recents: [], tone: 0 };
let loading: Promise<void> | null = null;
const listeners = new Set<() => void>();

function set(next: EmojiPrefs) {
  prefs = next;
  for (const listener of listeners) listener();
}

/** Also parses the emoji table, so a picker opened later has it ready. */
export function loadEmojiPrefs(): Promise<void> {
  loading ??= Promise.all([readJson<unknown>(RECENTS_KEY), readJson<unknown>(TONE_KEY)]).then(([recents, tone]) => {
    emojiCategories();
    set({ recents: parseRecentEmoji(recents), tone: parseSkinTone(tone) });
  });
  return loading;
}

export function recentEmoji(): readonly string[] {
  return prefs.recents;
}

export async function rememberEmoji(emoji: string): Promise<void> {
  await loadEmojiPrefs();
  set({ ...prefs, recents: addRecentEmoji(prefs.recents, emoji) });
  await writeJson(RECENTS_KEY, prefs.recents);
}

export async function rememberSkinTone(tone: SkinTone): Promise<void> {
  await loadEmojiPrefs();
  set({ ...prefs, tone });
  await writeJson(TONE_KEY, tone);
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  void loadEmojiPrefs();
  return () => {
    listeners.delete(listener);
  };
}

export function useSkinTone(): SkinTone {
  return useSyncExternalStore(subscribe, () => prefs.tone);
}

/**
 * Writing that is not stored yet, per date and entry. A draft stays until exactly its text is
 * stored, so a failed save, a later key or a new day never loses a word. Free of React Native, so
 * it runs under `node --test`.
 */
import type { NoteField } from '@progress-graph/core';

/** How long after the last key a draft is saved. */
export const AUTOSAVE_MS = 800;

interface NoteDraft {
  dateKey: string;
  field: NoteField;
  text: string;
}

export type NoteDrafts = Readonly<Record<string, NoteDraft>>;

export const draftKey = (dateKey: string, field: NoteField) => `${dateKey}:${field}`;

export interface NoteDraftDeps {
  /** Stores one entry; rejects when it could not. */
  store: (draft: NoteDraft) => Promise<void>;
  /** Called once stored, before the draft goes. */
  onStored: (draft: NoteDraft) => void;
  onError: (error: unknown) => void;
  onChange: (drafts: NoteDrafts) => void;
  /** Runs `task` after `delayMs`. Returns a cancel function. */
  schedule: (delayMs: number, task: () => void) => () => void;
}

export function createNoteDrafts(deps: NoteDraftDeps) {
  let drafts: NoteDrafts = {};
  /** The text on its way to storage, by draft. */
  const sending = new Map<string, string>();
  let cancel: (() => void) | null = null;

  const change = (next: NoteDrafts) => {
    drafts = next;
    deps.onChange(next);
  };
  const drop = (key: string) => change(Object.fromEntries(Object.entries(drafts).filter(([other]) => other !== key)));

  async function save(key: string, draft: NoteDraft) {
    if (sending.get(key) === draft.text) return;
    sending.set(key, draft.text);
    try {
      await deps.store(draft);
    } catch (error) {
      if (sending.get(key) === draft.text) sending.delete(key);
      deps.onError(error);
      return;
    }
    if (sending.get(key) === draft.text) sending.delete(key);
    deps.onStored(draft);
    // Typed on meanwhile: the newer text has its own save.
    if (drafts[key]?.text === draft.text) drop(key);
  }

  /** Saves every draft now. */
  function flush() {
    cancel?.();
    cancel = null;
    for (const [key, draft] of Object.entries(drafts)) void save(key, draft);
  }

  return {
    /** `saved` is what is stored: typing back to it leaves nothing to save. */
    write(draft: NoteDraft, saved: string) {
      const key = draftKey(draft.dateKey, draft.field);
      cancel?.();
      cancel = null;
      if (draft.text === saved && !sending.has(key)) {
        if (drafts[key]) drop(key);
      } else {
        change({ ...drafts, [key]: draft });
      }
      if (Object.keys(drafts).length) cancel = deps.schedule(AUTOSAVE_MS, flush);
    },
    flush,
  };
}

/** "Saved" shows under writing with nothing left to store. */
export const noteSaved = (text: string, draft: NoteDraft | undefined) => text.trim() !== '' && !draft;

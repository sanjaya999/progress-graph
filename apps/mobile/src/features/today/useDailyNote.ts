/** A day's reflection and gratitude, saved by themselves while you write. Works offline. */
import type { NoteField } from '@progress-graph/core';
import { useCallback, useEffect, useRef, useState } from 'react';
import { AppState } from 'react-native';

import { api, errorMessage } from '../../lib/api';
import { toast } from '../../lib/haptics';
import { useResource } from '../../lib/hooks';
import { createNoteDrafts, draftKey, noteSaved } from '../../lib/noteDrafts';
import type { NoteDrafts } from '../../lib/noteDrafts';
import { outbox } from '../../lib/sync';

/** `version` changes when the page is refreshed. */
export function useDailyNote(dateKey: string, version: number) {
  const { data, error, reload, mutate } = useResource(`note:${dateKey}`, () => api.notes.get(dateKey));
  const [drafts, setDrafts] = useState<NoteDrafts>({});
  const stored = (field: NoteField) => data?.note?.[field] ?? '';
  const latest = useRef({ dateKey, mutate, stored });
  latest.current = { dateKey, mutate, stored };

  const [writer] = useState(() =>
    createNoteDrafts({
      store: ({ dateKey: day, field, text }) => outbox.enqueue({ kind: 'note.save', dateKey: day, content: text, field }),
      onStored: ({ dateKey: day, field, text }) => {
        // The date may have changed while storing.
        if (latest.current.dateKey !== day) return;
        latest.current.mutate((current) => ({ note: { content: '', ...current.note, dateKey: day, [field]: text } }));
      },
      onError: (failure) => toast(errorMessage(failure), { alert: true }),
      onChange: setDrafts,
      schedule: (delayMs, task) => {
        const timer = setTimeout(task, delayMs);
        return () => clearTimeout(timer);
      },
    }),
  );

  // Before the date rolls over, and when the page goes.
  useEffect(() => () => writer.flush(), [writer, dateKey]);

  useEffect(() => {
    const subscription = AppState.addEventListener('change', (state) => {
      if (state !== 'active') writer.flush();
    });
    return () => subscription.remove();
  }, [writer]);

  useEffect(() => {
    if (version > 0) void reload();
  }, [version, reload]);

  const write = useCallback(
    (field: NoteField, text: string) => writer.write({ dateKey, field, text }, latest.current.stored(field)),
    [writer, dateKey],
  );

  const entry = (field: NoteField) => {
    const draft = drafts[draftKey(dateKey, field)];
    const text = draft?.text ?? stored(field);
    return { text, saved: noteSaved(text, draft) };
  };

  return {
    content: entry('content'),
    gratitude: entry('gratitude'),
    /** Writing waits for the day's note, so it never covers one that is still loading. */
    ready: data !== undefined,
    error,
    reload,
    write,
    save: writer.flush,
  };
}

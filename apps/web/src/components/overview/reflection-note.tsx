'use client';

import type { NoteField } from '@progress-graph/core';
import { Check, LoaderCircle } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { Segmented, TextArea } from '@/components/ui/controls';
import { api, errorMessage } from '@/lib/api-client';
import { queries } from '@/lib/api-queries';
import { invalidate, useApi } from '@/lib/use-api';

type SaveState = 'idle' | 'dirty' | 'saving' | 'saved' | 'error';

const TABS: Array<{ value: NoteField; label: string }> = [
  { value: 'content', label: 'Reflection' },
  { value: 'gratitude', label: 'Gratitude' },
];

const GRATITUDE_PROMPT = 'Who or what are you grateful for today?';

const EMPTY: Record<NoteField, string> = { content: '', gratitude: '' };

/** The day's reflection and gratitude entries, one shown at a time. Each autosaves on its own. */
export function ReflectionNote({ today, prompt = 'What moved you forward today? What got in the way?' }: { today: string; prompt?: string }) {
  const { data, isLoading } = useApi(...queries.note(today));
  const [field, setField] = useState<NoteField>('content');
  const [texts, setTexts] = useState(EMPTY);
  const [state, setState] = useState<SaveState>('idle');
  const [error, setError] = useState<string | null>(null);
  const loadedFor = useRef<string | null>(null);
  const timer = useRef<number | undefined>(undefined);
  const lastSaved = useRef(EMPTY);

  useEffect(() => {
    if (!data || loadedFor.current === today) return;
    loadedFor.current = today;
    const initial = { content: data.note?.content ?? '', gratitude: data.note?.gratitude ?? '' };
    setTexts(initial);
    lastSaved.current = initial;
    setState('idle');
  }, [data, today]);

  async function save(which: NoteField, value: string) {
    if (value === lastSaved.current[which]) {
      setState('saved');
      return;
    }
    setState('saving');
    try {
      await api.notes.save(today, value, which);
      lastSaved.current = { ...lastSaved.current, [which]: value };
      setState('saved');
      setError(null);
      void invalidate('analytics');
    } catch (cause) {
      setState('error');
      setError(errorMessage(cause, 'Could not save'));
    }
  }

  /** Saves the shown entry now instead of waiting for the typing pause. */
  function flush() {
    if (state !== 'dirty') return;
    window.clearTimeout(timer.current);
    void save(field, texts[field]);
  }

  function onChange(value: string) {
    setTexts((current) => ({ ...current, [field]: value }));
    setState('dirty');
    window.clearTimeout(timer.current);
    const which = field;
    timer.current = window.setTimeout(() => void save(which, value), 900);
  }

  function onSwap(next: NoteField) {
    if (next === field) return;
    flush();
    setField(next);
  }

  useEffect(() => () => window.clearTimeout(timer.current), []);

  return (
    <section aria-labelledby="reflection-heading">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 id="reflection-heading" className="text-[22px] font-bold tracking-[-0.02em]">Daily reflection</h2>
        <span className="flex items-center gap-1.5 text-[13px] text-ink-2" aria-live="polite">
          {state === 'saving' ? <><LoaderCircle className="size-3.5 animate-spin" aria-hidden />Saving…</>
            : state === 'saved' ? <><Check className="size-3.5 text-done" aria-hidden />Saved</>
            : state === 'dirty' ? 'Editing…'
            : state === 'error' ? <span className="text-miss">{error}</span>
            : null}
        </span>
      </div>
      <Segmented className="mt-3" label="Entry" options={TABS} value={field} onChange={onSwap} />
      <p className="mt-2 text-sm text-ink-2">{field === 'gratitude' ? GRATITUDE_PROMPT : prompt}</p>
      <TextArea
        aria-labelledby="reflection-heading"
        className="mt-3 min-h-32"
        placeholder={isLoading ? 'Loading…' : 'A sentence is enough.'}
        disabled={isLoading}
        value={texts[field]}
        maxLength={10_000}
        onChange={(event) => onChange(event.target.value)}
        onBlur={flush}
      />
    </section>
  );
}

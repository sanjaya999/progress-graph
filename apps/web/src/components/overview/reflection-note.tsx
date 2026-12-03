'use client';

import { Check, LoaderCircle } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { TextArea } from '@/components/ui/controls';
import { api, errorMessage } from '@/lib/api-client';
import { queries } from '@/lib/api-queries';
import { invalidate, useApi } from '@/lib/use-api';

type SaveState = 'idle' | 'dirty' | 'saving' | 'saved' | 'error';

export function ReflectionNote({ today, prompt = 'What moved you forward today? What got in the way?' }: { today: string; prompt?: string }) {
  const { data, isLoading } = useApi(...queries.note(today));
  const [content, setContent] = useState('');
  const [state, setState] = useState<SaveState>('idle');
  const [error, setError] = useState<string | null>(null);
  const loadedFor = useRef<string | null>(null);
  const timer = useRef<number | undefined>(undefined);
  const lastSaved = useRef('');

  useEffect(() => {
    if (!data || loadedFor.current === today) return;
    loadedFor.current = today;
    const initial = data.note?.content ?? '';
    setContent(initial);
    lastSaved.current = initial;
    setState('idle');
  }, [data, today]);

  async function save(value: string) {
    if (value === lastSaved.current) {
      setState('saved');
      return;
    }
    setState('saving');
    try {
      await api.notes.save(today, value);
      lastSaved.current = value;
      setState('saved');
      setError(null);
      void invalidate('analytics');
    } catch (cause) {
      setState('error');
      setError(errorMessage(cause, 'Could not save'));
    }
  }

  function onChange(value: string) {
    setContent(value);
    setState('dirty');
    window.clearTimeout(timer.current);
    timer.current = window.setTimeout(() => void save(value), 900);
  }

  useEffect(() => () => window.clearTimeout(timer.current), []);

  return (
    <section aria-labelledby="reflection-heading">
      <div className="flex items-center justify-between gap-3">
        <h2 id="reflection-heading" className="text-[22px] font-bold tracking-[-0.02em]">Daily reflection</h2>
        <span className="flex items-center gap-1.5 text-[13px] text-ink-2" aria-live="polite">
          {state === 'saving' ? <><LoaderCircle className="size-3.5 animate-spin" aria-hidden />Saving…</>
            : state === 'saved' ? <><Check className="size-3.5 text-done" aria-hidden />Saved</>
            : state === 'dirty' ? 'Editing…'
            : state === 'error' ? <span className="text-miss">{error}</span>
            : null}
        </span>
      </div>
      <p className="mt-1 text-sm text-ink-2">{prompt}</p>
      <TextArea
        aria-labelledby="reflection-heading"
        className="mt-3 min-h-32"
        placeholder={isLoading ? 'Loading…' : 'A sentence is enough.'}
        disabled={isLoading}
        value={content}
        maxLength={10_000}
        onChange={(event) => onChange(event.target.value)}
        onBlur={() => {
          if (state === 'dirty') {
            window.clearTimeout(timer.current);
            void save(content);
          }
        }}
      />
    </section>
  );
}

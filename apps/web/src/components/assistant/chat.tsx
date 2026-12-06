'use client';

import { plainText } from '@progress-graph/core';
import type { AssistantAction, AssistantDecision, AssistantMessage } from '@progress-graph/core';
import { ArrowUp, Check, CircleAlert, LoaderCircle, X } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { Button } from '@/components/ui/button';
import { cn } from '@/lib/cn';
import { useAssistantChat } from './use-assistant-chat';

const SUGGESTIONS = ['How am I doing this week?', 'Mark today’s goals done', 'Log 500 ml of water', 'Plan my workout week'];

const STATUS_LABEL: Record<AssistantAction['status'], string> = {
  pending: 'Waiting for you',
  applying: 'Applying',
  applied: '',
  rejected: 'Cancelled',
  failed: 'Didn’t work',
  expired: 'Expired',
};

function Caption({ action }: { action: AssistantAction }) {
  const failed = action.status === 'failed' || action.status === 'expired';
  const Icon = failed ? CircleAlert : action.status === 'rejected' ? X : Check;
  const label = STATUS_LABEL[action.status];
  return (
    <p className="flex items-start gap-1.5 text-[13px] text-ink-2">
      <Icon
        className={cn('mt-0.5 size-3.5 shrink-0', action.effect === 'write' && action.status === 'applied' ? 'text-done' : 'text-ink-3')}
        strokeWidth={2.4}
        aria-hidden
      />
      <span>{action.summary}{label ? ` · ${label}` : ''}</span>
    </p>
  );
}

function Message({ message }: { message: AssistantMessage }) {
  if (message.role === 'user') {
    return (
      <div className="flex justify-end pl-12">
        <p className="whitespace-pre-wrap rounded-2xl bg-subtle px-4 py-3 text-[15px] text-ink">{message.text}</p>
      </div>
    );
  }
  const captions = message.actions.filter((action) => action.status !== 'pending');
  const text = plainText(message.text);
  if (!text && !captions.length) return null;
  return (
    <div className="flex flex-col gap-2 pr-6">
      {captions.map((action) => <Caption key={action.toolCallId} action={action} />)}
      {text ? <p className="whitespace-pre-wrap text-base leading-relaxed text-ink">{text}</p> : null}
    </div>
  );
}

function Streaming({ draft, captions }: { draft: string; captions: string[] }) {
  const text = plainText(draft);
  return (
    <div className="flex flex-col gap-2 pr-6" aria-live="polite">
      {captions.map((caption, index) => (
        <p key={`${caption}:${index}`} className="flex items-center gap-1.5 text-[13px] text-ink-2">
          <Check className="size-3.5 text-ink-3" strokeWidth={2.4} aria-hidden />
          {caption}
        </p>
      ))}
      {text
        ? <p className="whitespace-pre-wrap text-base leading-relaxed text-ink">{text}</p>
        : <LoaderCircle className="size-5 animate-spin text-ink-2" aria-label="Thinking" />}
    </div>
  );
}

/** Proposed changes, described by the server. Each is selected by default; Confirm cancels the unselected ones. */
function ConfirmationCard({ actions, busy, onResolve }: {
  actions: AssistantAction[];
  busy: boolean;
  onResolve: (decisions: AssistantDecision[]) => void;
}) {
  const [declined, setDeclined] = useState<ReadonlySet<string>>(new Set());
  const chosen = actions.filter((action) => !declined.has(action.toolCallId)).length;
  const many = actions.length > 1;
  const decide = (confirm: boolean) => onResolve(actions.map(({ toolCallId }) => ({
    toolCallId,
    decision: confirm && !declined.has(toolCallId) ? 'confirm' : 'reject',
  })));

  return (
    <section aria-label="Proposed changes" className="flex flex-col gap-3 rounded-2xl border border-line bg-surface p-4 shadow-pill">
      <p className="text-[13px] font-semibold text-ink-2">{many ? `Confirm ${actions.length} changes` : 'Confirm this change'}</p>
      {actions.map((action) => {
        const on = !declined.has(action.toolCallId);
        return many ? (
          <label key={action.toolCallId} className="flex cursor-pointer items-start gap-3">
            <input
              type="checkbox"
              checked={on}
              disabled={busy}
              onChange={() => setDeclined((current) => {
                const next = new Set(current);
                if (on) next.add(action.toolCallId);
                else next.delete(action.toolCallId);
                return next;
              })}
              className="mt-0.5 size-[18px] shrink-0 accent-[var(--pg-primary)]"
            />
            <span className={cn('text-[15px] font-semibold text-ink', !on && 'opacity-45')}>{action.summary}</span>
          </label>
        ) : (
          <p key={action.toolCallId} className="text-[15px] font-semibold text-ink">{action.summary}</p>
        );
      })}
      <div className="flex gap-3 pt-1">
        <Button variant="secondary" className="flex-1" disabled={busy} onClick={() => decide(false)}>Cancel</Button>
        <Button className="flex-1" loading={busy} disabled={chosen === 0} onClick={() => decide(true)}>
          {chosen === actions.length ? 'Confirm' : `Confirm ${chosen}`}
        </Button>
      </div>
    </section>
  );
}

export function AssistantChat({ initialId, onCreated }: { initialId?: string; onCreated: (id: string) => void }) {
  const { state, loading, send, resolve } = useAssistantChat(initialId, onCreated);
  const [text, setText] = useState('');
  const end = useRef<HTMLDivElement>(null);
  const waiting = state.pending.length > 0;

  useEffect(() => {
    end.current?.scrollIntoView({ block: 'end', behavior: 'smooth' });
  }, [state.messages.length, state.draft, state.pending.length, state.activity.length]);

  function submit(value = text) {
    const message = value.trim();
    if (!message || state.busy || waiting) return;
    setText('');
    void send(message);
  }

  if (loading) {
    return <div className="flex flex-1 items-center justify-center"><LoaderCircle className="size-6 animate-spin text-ink-2" aria-label="Loading" /></div>;
  }

  const empty = state.messages.length === 0 && !state.busy;
  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="flex flex-1 flex-col gap-6 overflow-y-auto pb-6">
        {empty ? (
          <div className="m-auto flex max-w-md flex-col items-center gap-6 py-12 text-center">
            <div>
              <h2 className="text-[26px] font-bold tracking-[-0.02em] text-ink">Ask about your progress</h2>
              <p className="mt-2 text-[15px] text-ink-2">It can read your data and suggest changes. Nothing is saved until you confirm.</p>
            </div>
            <div className="flex flex-wrap justify-center gap-2">
              {SUGGESTIONS.map((suggestion) => (
                <button
                  key={suggestion}
                  type="button"
                  onClick={() => submit(suggestion)}
                  className="h-9 rounded-full border border-line bg-surface px-3.5 text-[13px] font-semibold text-ink shadow-pill transition-[border-color,transform] duration-150 hover:border-line-strong active:scale-[0.97]"
                >
                  {suggestion}
                </button>
              ))}
            </div>
          </div>
        ) : state.messages.map((message) => <Message key={message.seq} message={message} />)}
        {state.busy && !waiting ? <Streaming draft={state.draft} captions={state.activity} /> : null}
        {waiting ? (
          <ConfirmationCard
            key={state.pending.map((action) => action.toolCallId).join()}
            actions={state.pending}
            busy={state.busy}
            onResolve={(decisions) => void resolve(decisions)}
          />
        ) : null}
        <div ref={end} />
      </div>

      {state.error ? <p role="alert" className="mb-3 rounded-xl bg-miss-soft px-4 py-3 text-[13px] font-medium text-miss">{state.error}</p> : null}
      <form
        className="flex items-end gap-2 rounded-2xl bg-subtle py-1.5 pl-4 pr-1.5"
        onSubmit={(event) => {
          event.preventDefault();
          submit();
        }}
      >
        <textarea
          aria-label="Message"
          value={text}
          rows={1}
          maxLength={4000}
          disabled={state.busy || waiting}
          placeholder={waiting ? 'Confirm or cancel the changes above' : 'Message'}
          onChange={(event) => setText(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === 'Enter' && !event.shiftKey && !event.nativeEvent.isComposing) {
              event.preventDefault();
              submit();
            }
          }}
          className="field-sizing-content max-h-40 min-h-10 flex-1 resize-none bg-transparent py-2 text-base text-ink placeholder:text-ink-3 focus:outline-none disabled:opacity-60 md:text-[15px]"
        />
        <button
          type="submit"
          aria-label="Send"
          disabled={!text.trim() || state.busy || waiting}
          className="flex size-10 shrink-0 items-center justify-center rounded-full bg-primary text-primary-ink transition-[opacity,transform] duration-150 active:scale-[0.94] disabled:opacity-30"
        >
          <ArrowUp className="size-5" strokeWidth={2.4} aria-hidden />
        </button>
      </form>
    </div>
  );
}

'use client';

import type { CheckInStatus, RecordedCheckInStatus } from '@progress-graph/core';
import { cn } from '@/lib/cn';

const OPTIONS = [
  { status: 'done', label: 'Done' },
  { status: 'semi_done', label: 'Semi' },
  { status: 'not_done', label: 'Miss' },
] as const;

export function StatusSelector({ status, onChange, goalTitle }: {
  status: CheckInStatus;
  onChange: (status: RecordedCheckInStatus) => void;
  goalTitle: string;
}) {
  return (
    <div role="group" aria-label={`Check in: ${goalTitle}`} className="inline-flex shrink-0 select-none rounded-full bg-track p-0.5">
      {OPTIONS.map((option) => {
        const active = status === option.status;
        return (
          <button
            key={option.status}
            type="button"
            aria-pressed={active}
            title={active ? `${option.label} · tap to clear` : option.label}
            onClick={() => onChange(option.status)}
            className={cn(
              'h-10 min-w-11 rounded-full px-1.5 text-xs font-semibold transition-[background-color,color,scale] duration-150 motion-safe:active:scale-[0.97]',
              active ? 'bg-primary text-primary-ink' : 'text-ink-2 hover:text-ink',
            )}
          >
            {option.label}
          </button>
        );
      })}
    </div>
  );
}

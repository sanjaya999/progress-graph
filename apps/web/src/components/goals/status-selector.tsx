'use client';

import type { CheckInStatus, RecordedCheckInStatus } from '@progress-graph/core';
import { Check, X } from 'lucide-react';
import { cn } from '@/lib/cn';

function HalfIcon({ className }: { className?: string; strokeWidth?: number }) {
  return (
    <svg viewBox="0 0 16 16" className={className} aria-hidden>
      <circle cx="8" cy="8" r="5.6" fill="none" stroke="currentColor" strokeWidth="1.8" />
      <path d="M8 2.4a5.6 5.6 0 0 1 0 11.2Z" fill="currentColor" />
    </svg>
  );
}

const OPTIONS: Array<{ status: RecordedCheckInStatus; label: string; active: string }> = [
  { status: 'done', label: 'Done', active: 'border-done bg-done text-white' },
  { status: 'semi_done', label: 'Semi', active: 'border-semi bg-semi text-white' },
  { status: 'not_done', label: 'Miss', active: 'border-miss bg-miss text-white' },
];

/** Frictionless 3-state check-in. Tapping the active state resets to pending. */
export function StatusSelector({
  status, onChange, goalTitle, size = 'md', showLabels = false,
}: {
  status: CheckInStatus;
  onChange: (status: RecordedCheckInStatus) => void;
  goalTitle: string;
  size?: 'sm' | 'md';
  showLabels?: boolean;
}) {
  return (
    <div role="group" aria-label={`Check in: ${goalTitle}`} className="flex shrink-0 items-center gap-1.5">
      {OPTIONS.map((option) => {
        const active = status === option.status;
        const Icon = option.status === 'done' ? Check : option.status === 'not_done' ? X : HalfIcon;
        return (
          <button
            key={option.status}
            type="button"
            aria-pressed={active}
            aria-label={active ? `${option.label} (tap to reset)` : `Mark ${option.label.toLowerCase()}`}
            title={active ? `${option.label} · tap to reset` : option.label}
            onClick={() => onChange(option.status)}
            className={cn(
              'inline-flex items-center justify-center gap-1 rounded-full border font-semibold transition-[background-color,border-color,color,transform] duration-150 active:scale-[0.92]',
              size === 'sm' ? 'h-8 min-w-8 text-xs' : 'h-9 min-w-9 text-[13px]',
              showLabels ? 'px-3' : 'px-0',
              active ? option.active : 'border-line-strong bg-surface text-ink-2 hover:border-ink hover:text-ink',
            )}
          >
            <Icon className={size === 'sm' ? 'size-3.5' : 'size-4'} strokeWidth={2.6} />
            {showLabels ? <span>{option.label}</span> : null}
          </button>
        );
      })}
    </div>
  );
}

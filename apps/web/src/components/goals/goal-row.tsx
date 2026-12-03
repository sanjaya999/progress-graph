'use client';

import type { CheckInStatus, RecordedCheckInStatus } from '@progress-graph/core';
import type { ReactNode } from 'react';
import type { GoalRecord } from '@/lib/api-client';
import { cn } from '@/lib/cn';
import { CADENCE_PERIOD } from '@/lib/format';
import { ColorDot } from '@/components/collections/collection-parts';
import { StatusSelector } from './status-selector';

/** Weight indicator: "W8" with a tiny 10-step bar. */
export function WeightTag({ weight }: { weight: number }) {
  return (
    <span className="num inline-flex items-center gap-1.5 text-xs font-semibold text-ink" title={`Weight ${weight} of 10`}>
      W{weight}
      <span className="flex h-1.5 gap-[2px]" aria-hidden>
        {Array.from({ length: 10 }, (_, index) => (
          <span key={index} className={cn('h-full w-[3px] rounded-[1px]', index < weight ? 'bg-ink' : 'bg-track')} />
        ))}
      </span>
    </span>
  );
}

const STATUS_DOT: Record<CheckInStatus, string> = {
  done: 'bg-done',
  semi_done: 'bg-semi',
  not_done: 'bg-miss',
  pending: 'bg-transparent border border-line-strong',
};

export function GoalRow({
  goal, status, onStatus, showCadence = true, actions, showDescription = false, muted = false, collection,
}: {
  collection?: { name: string; color: string } | null;
  goal: GoalRecord;
  status: CheckInStatus;
  onStatus?: (status: RecordedCheckInStatus) => void;
  showCadence?: boolean;
  actions?: ReactNode;
  showDescription?: boolean;
  muted?: boolean;
}) {
  return (
    <li className={cn(
      'flex gap-2 py-2.5 sm:flex-row sm:items-center sm:gap-4',
      actions ? 'flex-col' : 'items-center',
      muted && 'opacity-60',
    )}>
      <div className="flex min-w-0 flex-1 items-start gap-3">
        <span className={cn('mt-[7px] size-2.5 shrink-0 rounded-full transition-colors', STATUS_DOT[status])} aria-hidden />
        <div className="min-w-0 flex-1">
          <p className="text-[15px] font-semibold leading-snug wrap-break-word">{goal.title}</p>
          <div className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1 text-[13px] text-ink-2">
            <WeightTag weight={goal.weight} />
            <span aria-hidden>·</span>
            <span>{goal.category}</span>
            {collection ? (
              <>
                <span aria-hidden>·</span>
                <span className="inline-flex min-w-0 items-center gap-1.5">
                  <ColorDot color={collection.color} className="size-2" />
                  <span className="max-w-[160px] truncate">{collection.name}</span>
                </span>
              </>
            ) : null}
            {showCadence && goal.cadence !== 'daily' ? (
              <>
                <span aria-hidden>·</span>
                <span>{CADENCE_PERIOD[goal.cadence]}</span>
              </>
            ) : null}
          </div>
          {showDescription && goal.description ? (
            <p className="mt-1.5 line-clamp-2 text-[13px] text-ink-2">{goal.description}</p>
          ) : null}
        </div>
      </div>
      {onStatus || actions ? (
        <div className={cn('flex shrink-0 items-center gap-2 sm:justify-end sm:pl-0', Boolean(actions) && 'justify-between pl-[22px]')}>
          {onStatus ? <StatusSelector status={status} goalTitle={goal.title} onChange={onStatus} /> : null}
          {actions}
        </div>
      ) : null}
    </li>
  );
}

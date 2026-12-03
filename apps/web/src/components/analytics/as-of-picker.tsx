'use client';

import { addDays } from '@progress-graph/core';
import type { AnalyticsRange } from '@progress-graph/core';
import { X } from 'lucide-react';
import { useRef, useState } from 'react';
import { CalendarPopover, DatePill } from '@/components/ui/calendar-picker';
import type { CalendarMode } from '@/components/ui/calendar-picker';
import { endOfWeek, formatPillDate, formatRangeLabel, weekOf } from '@/components/ui/calendar-math';
import type { DateRange } from '@/components/ui/calendar-math';
import { Segmented } from '@/components/ui/controls';

/** Analytics "as-of" anchor. `day: null` follows today live. */
export interface AsOfState {
  day: string | null;
  mode: CalendarMode;
}

export const LIVE_AS_OF: AsOfState = { day: null, mode: 'day' };

const RANGE_DAYS: Record<Exclude<AnalyticsRange, 'all'>, number> = { '7d': 7, '30d': 30, '90d': 90 };

/**
 * The end date analytics is computed through. A picked week anchors on its
 * Sunday (never past today, so in-progress weeks stay honest).
 */
export function asOfAnchor(state: AsOfState, today: string): string {
  if (state.day === null) return today;
  const end = state.mode === 'week' ? endOfWeek(state.day) : state.day;
  return end > today ? today : end;
}

/** The exact data window the charts cover, or null for all history. */
export function asOfWindow(anchor: string, range: AnalyticsRange): DateRange | null {
  if (range === 'all') return null;
  return { start: addDays(anchor, 1 - RANGE_DAYS[range]), end: anchor };
}

export function AsOfPicker({
  value, onChange, range, onRangeChange, today,
}: {
  value: AsOfState;
  onChange: (next: AsOfState) => void;
  range: AnalyticsRange;
  onRangeChange: (range: AnalyticsRange) => void;
  today: string;
}) {
  const [open, setOpen] = useState(false);
  // The Day / Week toggle is a draft until a date is picked, so flipping it never refetches.
  const [draftMode, setDraftMode] = useState<CalendarMode>(value.mode);
  const pillRef = useRef<HTMLButtonElement>(null);

  const selectedDay = value.day ?? today;
  const anchor = asOfAnchor(value, today);
  const live = value.day === null;
  const thisWeek = weekOf(today);
  const label = live
    ? 'Today'
    : value.mode === 'week'
      ? value.day && value.day >= thisWeek.start ? 'This week' : formatRangeLabel(weekOf(selectedDay))
      : formatPillDate(selectedDay, today);

  // In day mode, band the real data window so the picker shows what the charts cover.
  const band = draftMode === 'day' && draftMode === value.mode ? asOfWindow(anchor, range) : null;

  return (
    <div className="flex items-center gap-1">
      <DatePill
        ref={pillRef}
        size="sm"
        open={open}
        aria-label={`Analytics as of ${label}. Choose a date or week`}
        onClick={() => {
          setDraftMode(value.mode);
          setOpen((current) => !current);
        }}
      >
        {label}
      </DatePill>
      {!live ? (
        <button
          type="button"
          aria-label="Reset to today"
          title="Reset to today"
          onClick={() => onChange(LIVE_AS_OF)}
          className="inline-flex size-8 shrink-0 items-center justify-center rounded-full text-ink-2 transition-[background-color,color,transform] duration-150 hover:bg-subtle hover:text-ink active:scale-[0.94]"
        >
          <X className="size-3.5" aria-hidden />
        </button>
      ) : null}
      <CalendarPopover
        open={open}
        onClose={() => setOpen(false)}
        anchorRef={pillRef}
        value={selectedDay}
        today={today}
        max={today}
        mode={draftMode}
        range={band}
        align="end"
        label={draftMode === 'week' ? 'Choose a week to inspect' : 'Choose an as-of date'}
        headerSlot={
          <Segmented<CalendarMode>
            label="Pick by"
            value={draftMode}
            onChange={setDraftMode}
            options={[{ value: 'day', label: 'Day' }, { value: 'week', label: 'Mon–Sun week' }]}
            className="flex w-full [&>button]:flex-1"
          />
        }
        quickRanges={[
          {
            id: 'this-week',
            label: 'This week',
            active: value.mode === 'week' && !live && selectedDay >= thisWeek.start,
            onSelect: () => {
              onChange({ day: today, mode: 'week' });
              onRangeChange('7d');
            },
          },
          {
            id: 'last-7',
            label: 'Last 7 days',
            active: live && range === '7d',
            onSelect: () => {
              onChange(LIVE_AS_OF);
              onRangeChange('7d');
            },
          },
          {
            id: 'last-30',
            label: 'Last 30 days',
            active: live && range === '30d',
            onSelect: () => {
              onChange(LIVE_AS_OF);
              onRangeChange('30d');
            },
          },
        ]}
        onSelect={(dateKey) => {
          if (draftMode === 'week') {
            onChange({ day: dateKey, mode: 'week' });
            onRangeChange('7d');
          } else {
            onChange(dateKey === today ? LIVE_AS_OF : { day: dateKey, mode: 'day' });
          }
        }}
      />
    </div>
  );
}

'use client';

import { addDays } from '@progress-graph/core';
import { CalendarDays, ChevronLeft, ChevronRight } from 'lucide-react';
import { forwardRef, useCallback, useEffect, useId, useLayoutEffect, useRef, useState } from 'react';
import type { ButtonHTMLAttributes, CSSProperties, KeyboardEvent as ReactKeyboardEvent, ReactNode, RefObject } from 'react';
import { createPortal } from 'react-dom';
import { cn } from '@/lib/cn';
import { Button, IconButton } from './button';
import {
  WEEKDAY_LABELS, clampDateKey, formatAccessibleDate, formatMonthTitle, formatPillDate, formatRangeLabel,
  isSelectable, isWithin, monthGrid, monthOf, shiftMonth, weekOf,
} from './calendar-math';
import type { DateRange } from './calendar-math';

export type CalendarMode = 'day' | 'week';

export interface CalendarQuickRange {
  id: string;
  label: string;
  active?: boolean;
  onSelect: () => void;
}

export interface CalendarPopoverProps {
  open: boolean;
  onClose: () => void;
  /** The trigger. Desktop popovers anchor under it; focus returns to it on close. */
  anchorRef: RefObject<HTMLElement | null>;
  /** Selected civil date (`YYYY-MM-DD`). In week mode, any day inside the selected week. */
  value: string;
  onSelect: (dateKey: string) => void;
  today: string;
  min?: string;
  max?: string;
  /** `week` selects and highlights whole Mon–Sun weeks. */
  mode?: CalendarMode;
  /** Explicit highlighted band (e.g. an analytics window). Overrides the week band. */
  range?: DateRange | null;
  /** Optional quick-pick chips shown above the month header. */
  quickRanges?: CalendarQuickRange[];
  /** Optional control rendered above the month header (e.g. a Day / Week toggle). */
  headerSlot?: ReactNode;
  /** Accessible dialog name. */
  label?: string;
  /** Horizontal alignment of the desktop popover relative to its trigger. */
  align?: 'start' | 'center' | 'end';
}

const PANEL_WIDTH = 344;
const GUTTER = 16;
const GAP = 8;

/**
 * Airbnb-style date picker: anchored popover on desktop, centered sheet under
 * 640px. Monday-first, timezone-safe (`YYYY-MM-DD` strings end to end).
 */
export function CalendarPopover({
  open, onClose, anchorRef, value, onSelect, today, min, max, mode = 'day', range, quickRanges, headerSlot, label, align = 'start',
}: CalendarPopoverProps) {
  const [mounted, setMounted] = useState(false);
  const [month, setMonth] = useState(() => monthOf(value));
  const [focusKey, setFocusKey] = useState(value);
  const [hoverKey, setHoverKey] = useState<string | null>(null);
  const [position, setPosition] = useState<{ top: number; left: number } | null>(null);
  const panelRef = useRef<HTMLDivElement>(null);
  const gridRef = useRef<HTMLDivElement>(null);
  const onCloseRef = useRef(onClose);
  const titleId = useId();

  useEffect(() => {
    onCloseRef.current = onClose;
  });

  useEffect(() => setMounted(true), []);

  // Re-sync the visible month to the selection every time the picker opens.
  const [wasOpen, setWasOpen] = useState(open);
  if (open !== wasOpen) {
    setWasOpen(open);
    if (open) {
      const start = clampDateKey(value, min, max);
      setMonth(monthOf(start));
      setFocusKey(start);
      setHoverKey(null);
      setPosition(null);
    }
  }

  const close = useCallback((restoreFocus = true) => {
    onCloseRef.current();
    if (restoreFocus) anchorRef.current?.focus({ preventScroll: true });
  }, [anchorRef]);

  // Anchor under the trigger on desktop; flip above when there is no room below.
  const place = useCallback(() => {
    const anchor = anchorRef.current;
    const panel = panelRef.current;
    if (!anchor || !panel) return;
    const rect = anchor.getBoundingClientRect();
    const width = Math.min(PANEL_WIDTH, window.innerWidth - GUTTER * 2);
    const height = panel.offsetHeight;
    let left = align === 'end' ? rect.right - width : align === 'center' ? rect.left + rect.width / 2 - width / 2 : rect.left;
    left = Math.max(GUTTER, Math.min(left, window.innerWidth - width - GUTTER));
    let top = rect.bottom + GAP;
    if (top + height > window.innerHeight - GUTTER && rect.top - GAP - height >= GUTTER) top = rect.top - GAP - height;
    setPosition({ top: Math.round(top), left: Math.round(left) });
  }, [anchorRef, align]);

  useLayoutEffect(() => {
    if (!open || !mounted) return;
    place();
    window.addEventListener('resize', place);
    window.addEventListener('scroll', place, true);
    return () => {
      window.removeEventListener('resize', place);
      window.removeEventListener('scroll', place, true);
    };
  }, [open, mounted, place, quickRanges?.length]);

  // Escape + click-outside dismissal.
  useEffect(() => {
    if (!open) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      event.stopPropagation();
      close();
    };
    const onPointer = (event: PointerEvent) => {
      const target = event.target as Node | null;
      if (!target) return;
      if (panelRef.current?.contains(target) || anchorRef.current?.contains(target)) return;
      close(false);
    };
    document.addEventListener('keydown', onKey);
    document.addEventListener('pointerdown', onPointer);
    return () => {
      document.removeEventListener('keydown', onKey);
      document.removeEventListener('pointerdown', onPointer);
    };
  }, [open, close, anchorRef]);

  // Move DOM focus to the roving day once the panel is visible.
  const [shouldFocus, setShouldFocus] = useState(false);
  useEffect(() => {
    if (!open) return;
    const timer = window.setTimeout(() => setShouldFocus(true), 20);
    return () => {
      window.clearTimeout(timer);
      setShouldFocus(false);
    };
  }, [open]);
  useEffect(() => {
    if (!open || !shouldFocus) return;
    gridRef.current?.querySelector<HTMLElement>(`[data-date="${focusKey}"]`)?.focus({ preventScroll: true });
  }, [open, shouldFocus, focusKey, month]);

  if (!mounted || !open) return null;

  const weeks = monthGrid(month);
  // Keep exactly one tabbable day in the visible month, even after paging with the arrows.
  const tabKey = monthOf(focusKey) === month
    ? focusKey
    : monthOf(value) === month ? value : clampDateKey(`${month}-01`, min, max);
  const prevDisabled = !!min && `${shiftMonth(month, -1)}-31` < min;
  const nextDisabled = !!max && `${shiftMonth(month, 1)}-01` > max;
  const selectedWeek = mode === 'week' ? weekOf(value) : null;
  const band = range ?? selectedWeek;
  const hoverBand = mode === 'week' && hoverKey && isSelectable(hoverKey, min, max) ? weekOf(hoverKey) : null;
  const summary = range ? formatRangeLabel(range) : selectedWeek ? formatRangeLabel(selectedWeek) : formatPillDate(value, today);

  function moveFocus(next: string) {
    const clamped = clampDateKey(next, min, max);
    setFocusKey(clamped);
    if (monthOf(clamped) !== month) setMonth(monthOf(clamped));
  }

  function pick(dateKey: string) {
    if (!isSelectable(dateKey, min, max)) return;
    onSelect(dateKey);
    close();
  }

  function onGridKey(event: ReactKeyboardEvent<HTMLDivElement>) {
    const steps: Record<string, number> = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -7, ArrowDown: 7 };
    if (event.key in steps) {
      event.preventDefault();
      moveFocus(addDays(focusKey, steps[event.key]));
    } else if (event.key === 'PageUp' || event.key === 'PageDown') {
      event.preventDefault();
      const delta = event.key === 'PageUp' ? -1 : 1;
      const day = Math.min(Number(focusKey.slice(8)), 28);
      moveFocus(`${shiftMonth(monthOf(focusKey), delta)}-${String(day).padStart(2, '0')}`);
    } else if (event.key === 'Home' || event.key === 'End') {
      event.preventDefault();
      const week = weekOf(focusKey);
      moveFocus(event.key === 'Home' ? week.start : week.end);
    }
  }

  const style = position
    ? ({ '--cal-top': `${position.top}px`, '--cal-left': `${position.left}px` } as CSSProperties)
    : undefined;

  return createPortal(
    <div className="fixed inset-0 z-[70] sm:pointer-events-none">
      <div className="pg-fade-in absolute inset-0 bg-[var(--pg-overlay)] sm:hidden" onClick={() => close(false)} aria-hidden />
      <div
        ref={panelRef}
        role="dialog"
        aria-modal="true"
        aria-label={label ?? (mode === 'week' ? 'Choose a week' : 'Choose a date')}
        style={style}
        className={cn(
          'pg-pop-in fixed flex flex-col overflow-hidden rounded-2xl border border-line bg-surface text-ink outline-none',
          'shadow-[0_6px_20px_rgba(0,0,0,0.08)] dark:shadow-[0_12px_32px_rgba(0,0,0,0.5)]',
          // Mobile: centered sheet.
          'inset-x-4 top-1/2 mx-auto max-w-[400px] -translate-y-1/2',
          // Desktop: anchored popover.
          'sm:pointer-events-auto sm:inset-x-auto sm:left-[var(--cal-left)] sm:top-[var(--cal-top)] sm:mx-0 sm:w-[344px] sm:max-w-[calc(100vw-32px)] sm:translate-y-0',
          !position && 'sm:invisible',
        )}
      >
        {quickRanges?.length ? (
          <div role="group" aria-label="Quick ranges" className="no-scrollbar flex gap-2 overflow-x-auto border-b border-line px-4 py-3">
            {quickRanges.map((chip) => (
              <button
                key={chip.id}
                type="button"
                aria-pressed={!!chip.active}
                onClick={() => {
                  chip.onSelect();
                  close();
                }}
                className={cn(
                  'inline-flex h-8 shrink-0 items-center rounded-full border px-3 text-[13px] font-semibold transition-[background-color,border-color,color,transform] duration-150 active:scale-[0.97]',
                  chip.active ? 'border-primary bg-primary text-primary-ink' : 'border-line bg-surface text-ink hover:border-ink',
                )}
              >
                {chip.label}
              </button>
            ))}
          </div>
        ) : null}

        <div className="px-4 pb-2 pt-4">
          {headerSlot ? <div className="mb-4">{headerSlot}</div> : null}
          <div className="flex items-center justify-between">
            <IconButton label="Previous month" tone="outline" size="sm" disabled={prevDisabled} onClick={() => setMonth((current) => shiftMonth(current, -1))}>
              <ChevronLeft className="size-4" aria-hidden />
            </IconButton>
            <h2 id={titleId} className="text-[15px] font-semibold tracking-[-0.01em]" aria-live="polite">{formatMonthTitle(month)}</h2>
            <IconButton label="Next month" tone="outline" size="sm" disabled={nextDisabled} onClick={() => setMonth((current) => shiftMonth(current, 1))}>
              <ChevronRight className="size-4" aria-hidden />
            </IconButton>
          </div>

          <div className="mt-4 grid grid-cols-7" aria-hidden>
            {WEEKDAY_LABELS.map((day) => (
              <span key={day} className="text-center text-[12px] font-semibold text-ink-2">{day}</span>
            ))}
          </div>

          <div
            ref={gridRef}
            role="grid"
            aria-labelledby={titleId}
            className="mt-2 flex flex-col gap-0.5"
            onKeyDown={onGridKey}
            onPointerLeave={() => setHoverKey(null)}
          >
            {weeks.map((week) => (
              <div key={week[0]} role="row" className="grid grid-cols-7">
                {week.map((dateKey, column) => {
                  const inMonth = monthOf(dateKey) === month;
                  const enabled = isSelectable(dateKey, min, max);
                  const inBand = isWithin(dateKey, band);
                  const inHover = !inBand && isWithin(dateKey, hoverBand);
                  const bandStart = inBand && (dateKey === band?.start || column === 0);
                  const bandEnd = inBand && (dateKey === band?.end || column === 6);
                  const hoverStart = inHover && (dateKey === hoverBand?.start || column === 0);
                  const hoverEnd = inHover && (dateKey === hoverBand?.end || column === 6);
                  const isSelected = band ? dateKey === band.start || dateKey === band.end : dateKey === value;
                  const isToday = dateKey === today;
                  return (
                    <div
                      key={dateKey}
                      role="gridcell"
                      aria-selected={isSelected || inBand}
                      className={cn(
                        'relative flex h-11 items-center justify-center sm:h-10',
                        inBand && 'bg-subtle',
                        inHover && 'bg-hover',
                        (bandStart || hoverStart) && 'rounded-l-full',
                        (bandEnd || hoverEnd) && 'rounded-r-full',
                      )}
                    >
                      <button
                        type="button"
                        data-date={dateKey}
                        tabIndex={dateKey === tabKey ? 0 : -1}
                        disabled={!enabled}
                        aria-label={`${formatAccessibleDate(dateKey)}${isToday ? ', today' : ''}`}
                        aria-current={isToday ? 'date' : undefined}
                        onClick={() => pick(dateKey)}
                        onPointerEnter={() => setHoverKey(dateKey)}
                        onFocus={() => setFocusKey(dateKey)}
                        className={cn(
                          'num relative flex size-11 items-center justify-center rounded-full text-[14px] font-semibold transition-[background-color,color,box-shadow,transform] duration-150 sm:size-10',
                          'focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-ink active:scale-[0.94]',
                          isSelected
                            ? 'bg-[#111111] text-white dark:bg-white dark:text-black'
                            : cn(
                              enabled ? 'hover:shadow-[inset_0_0_0_1px_var(--pg-ink)]' : 'cursor-not-allowed text-ink-3 opacity-40',
                              enabled && (inMonth ? 'text-ink' : 'text-ink-3'),
                              isToday && 'shadow-[inset_0_0_0_1.5px_var(--pg-ink)]',
                            ),
                        )}
                      >
                        {Number(dateKey.slice(8))}
                      </button>
                    </div>
                  );
                })}
              </div>
            ))}
          </div>
        </div>

        <footer className="flex items-center justify-between gap-3 border-t border-line px-4 py-3">
          <p className="num min-w-0 truncate text-[13px] font-medium text-ink-2">{summary}</p>
          <div className="flex shrink-0 items-center gap-1">
            <Button size="sm" variant="ghost" disabled={!isSelectable(today, min, max)} onClick={() => pick(today)}>
              Today
            </Button>
            <Button size="sm" onClick={() => close()}>Close</Button>
          </div>
        </footer>
      </div>
    </div>,
    document.body,
  );
}

/** Alias for call-sites that read better as a modal picker. */
export const DatePickerModal = CalendarPopover;
export const CalendarPicker = CalendarPopover;

/* ---------------------------- Triggers ---------------------------- */

interface DatePillProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  open?: boolean;
  size?: 'sm' | 'md';
}

/** Clickable date pill with a calendar glyph; the canonical picker trigger. */
export const DatePill = forwardRef<HTMLButtonElement, DatePillProps>(function DatePill(
  { open, size = 'md', className, children, type = 'button', ...props },
  ref,
) {
  return (
    <button
      ref={ref}
      type={type}
      aria-haspopup="dialog"
      aria-expanded={open}
      className={cn(
        'num inline-flex shrink-0 select-none items-center gap-2 whitespace-nowrap rounded-full border font-semibold transition-[background-color,border-color,box-shadow,transform] duration-150 active:scale-[0.97]',
        size === 'sm' ? 'h-8 px-3 text-[13px]' : 'h-9 px-3.5 text-[14px]',
        open ? 'border-ink bg-surface text-ink' : 'border-line bg-surface text-ink shadow-pill hover:border-ink',
        className,
      )}
      {...props}
    >
      <CalendarDays className={cn('shrink-0 text-ink-2', size === 'sm' ? 'size-3.5' : 'size-4')} aria-hidden />
      {children}
    </button>
  );
});

/**
 * `<` [📅 Thu, Dec 3] `>` [Back to today] — day stepper with a calendar pill.
 * Used by Overview and Nutrition so both pages navigate days identically.
 */
export function DateStepper({
  value, onChange, today, min, max = today, todayLabel = 'Today', align = 'end', arrows = 'always', size = 'md', className,
}: {
  value: string;
  onChange: (dateKey: string) => void;
  today: string;
  min?: string;
  max?: string;
  todayLabel?: string;
  align?: 'start' | 'center' | 'end';
  /** `past`: show the day arrows only while viewing a day other than today. */
  arrows?: 'always' | 'past';
  size?: 'sm' | 'md';
  className?: string;
}) {
  const [open, setOpen] = useState(false);
  const pillRef = useRef<HTMLButtonElement>(null);
  const isToday = value === today;
  const showArrows = arrows === 'always' || !isToday;

  return (
    <nav aria-label="Choose day" className={cn('flex items-center gap-1', className)}>
      {showArrows ? (
        <IconButton
          label="Previous day"
          tone="outline"
          size="sm"
          disabled={!!min && value <= min}
          onClick={() => onChange(addDays(value, -1))}
        >
          <ChevronLeft className="size-4" aria-hidden />
        </IconButton>
      ) : null}
      <DatePill
        ref={pillRef}
        open={open}
        size={size}
        aria-label={`${formatAccessibleDate(value)}${isToday ? ', today' : ''}. Choose a different day`}
        onClick={() => setOpen((current) => !current)}
        className={cn('justify-center', showArrows && (size === 'sm' ? 'min-w-[120px]' : 'min-w-[132px]'))}
      >
        <span aria-live="polite">{formatPillDate(value, today)}</span>
      </DatePill>
      {showArrows ? (
        <IconButton
          label="Next day"
          tone="outline"
          size="sm"
          disabled={!!max && value >= max}
          onClick={() => onChange(addDays(value, 1))}
        >
          <ChevronRight className="size-4" aria-hidden />
        </IconButton>
      ) : null}
      {!isToday ? (
        <button
          type="button"
          onClick={() => onChange(today)}
          className="ml-1 inline-flex h-8 shrink-0 items-center rounded-full bg-subtle px-3 text-[13px] font-semibold text-ink transition-[background-color,transform] duration-150 hover:bg-track active:scale-[0.97]"
        >
          {todayLabel}
        </button>
      ) : null}
      <CalendarPopover
        open={open}
        onClose={() => setOpen(false)}
        anchorRef={pillRef}
        value={value}
        onSelect={onChange}
        today={today}
        min={min}
        max={max}
        align={align}
      />
    </nav>
  );
}

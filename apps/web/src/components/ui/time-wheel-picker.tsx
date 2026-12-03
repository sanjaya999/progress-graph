'use client';

import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import type { KeyboardEvent as ReactKeyboardEvent } from 'react';
import { cn } from '@/lib/cn';
import {
  DEFAULT_TIME, HOURS_12, MINUTES, PERIODS, TIME_PRESETS, formatTime12, pad2, parseTime24, toTime24,
} from './time-wheel-math';
import type { TimeParts } from './time-wheel-math';

const ROW = 40;
const VISIBLE_ROWS = 5;
const EDGE_PAD = ROW * ((VISIBLE_ROWS - 1) / 2);
const SETTLE_MS = 140;

const HOUR_LABELS = HOURS_12.map(pad2);
const MINUTE_LABELS = MINUTES.map(pad2);
const PERIOD_LABELS = [...PERIODS];

function reducedMotion() {
  return typeof window !== 'undefined' && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
}

export interface TimeWheelPickerProps {
  /** Canonical 24-hour `"HH:MM"`. */
  value: string;
  /** Emits canonical 24-hour `"HH:MM"`. */
  onChange: (value: string) => void;
  /** Id of the visible label element naming this picker. */
  labelledBy?: string;
  /** Quick-pick times (24h). Pass `[]` to hide. */
  presets?: readonly string[];
  className?: string;
}

/**
 * Samsung-Clock-style scroll-wheel time picker: snapping hour / minute / AM–PM
 * columns plus one-tap preset pills. Mouse wheel, touch, click and arrow keys.
 */
export function TimeWheelPicker({
  value, onChange, labelledBy, presets = TIME_PRESETS, className,
}: TimeWheelPickerProps) {
  const parts = parseTime24(value) ?? (parseTime24(DEFAULT_TIME) as TimeParts);
  const canonical = toTime24(parts);

  const update = (patch: Partial<TimeParts>) => {
    const next = toTime24({ ...parts, ...patch });
    if (next !== value) onChange(next);
  };

  return (
    <div className={cn('flex w-full max-w-[320px] flex-col gap-3', className)}>
      <div
        role="group"
        aria-labelledby={labelledBy}
        className="relative flex items-stretch justify-center gap-1 rounded-2xl border border-line bg-surface px-3"
      >
        <div
          aria-hidden
          className="pointer-events-none absolute inset-x-3 border-y border-line"
          style={{ top: EDGE_PAD, height: ROW }}
        />
        <WheelColumn
          label="Hour"
          options={HOUR_LABELS}
          index={parts.hour12 - 1}
          onIndexChange={(index) => update({ hour12: index + 1 })}
        />
        <span aria-hidden className="num flex items-center pb-0.5 text-2xl font-semibold text-ink">:</span>
        <WheelColumn
          label="Minute"
          options={MINUTE_LABELS}
          index={parts.minute}
          onIndexChange={(index) => update({ minute: index })}
        />
        <WheelColumn
          label="AM or PM"
          options={PERIOD_LABELS}
          index={PERIODS.indexOf(parts.period)}
          onIndexChange={(index) => update({ period: PERIODS[index] })}
          className="ml-2"
        />
      </div>

      {presets.length > 0 ? (
        <div className="flex flex-wrap gap-1.5" role="group" aria-label="Quick times">
          {presets.map((preset) => {
            const active = preset === canonical;
            return (
              <button
                key={preset}
                type="button"
                aria-pressed={active}
                onClick={() => {
                  if (preset !== value) onChange(preset);
                }}
                className={cn(
                  'num h-9 rounded-full border px-3 text-[13px] font-semibold transition-colors active:scale-[0.97]',
                  'focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ink',
                  active ? 'border-primary bg-primary text-primary-ink' : 'border-line-strong text-ink hover:border-ink',
                )}
              >
                {formatTime12(preset)}
              </button>
            );
          })}
        </div>
      ) : null}
    </div>
  );
}

function WheelColumn({
  label, options, index, onIndexChange, className,
}: {
  label: string;
  options: string[];
  index: number;
  onIndexChange: (index: number) => void;
  className?: string;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const [centered, setCentered] = useState(index);
  const indexRef = useRef(index);
  const onChangeRef = useRef(onIndexChange);
  const settleTimer = useRef<number | undefined>(undefined);
  const pendingWheel = useRef<number | null>(null);
  const synced = useRef(false);
  const max = options.length - 1;

  useEffect(() => {
    indexRef.current = index;
    onChangeRef.current = onIndexChange;
  });

  const clampIndex = useCallback((next: number) => Math.min(max, Math.max(0, next)), [max]);

  const scrollToIndex = useCallback((target: number, smooth: boolean) => {
    const element = ref.current;
    if (!element) return;
    element.scrollTo({ top: target * ROW, behavior: smooth && !reducedMotion() ? 'smooth' : 'auto' });
  }, []);

  const settle = useCallback(() => {
    window.clearTimeout(settleTimer.current);
    pendingWheel.current = null;
    const element = ref.current;
    if (!element) return;
    const next = clampIndex(Math.round(element.scrollTop / ROW));
    if (next !== indexRef.current) onChangeRef.current(next);
  }, [clampIndex]);

  // Follow the external value: jump on first layout, glide afterwards.
  useLayoutEffect(() => {
    const element = ref.current;
    if (!element) return;
    if (!synced.current) {
      synced.current = true;
      element.scrollTop = index * ROW;
      return;
    }
    if (Math.round(element.scrollTop / ROW) !== index) scrollToIndex(index, true);
  }, [index, scrollToIndex]);

  // Native listeners: `scrollend` settles instantly where supported, and a
  // non-passive wheel handler turns each mouse-wheel notch into exactly one row.
  useEffect(() => {
    const element = ref.current;
    if (!element) return;

    function onWheel(event: WheelEvent) {
      if (!element || Math.abs(event.deltaY) <= Math.abs(event.deltaX)) return;
      const isNotch = event.deltaMode !== 0 || Math.abs(event.deltaY) >= 50;
      if (!isNotch) return; // Trackpads: native momentum + snap feels right.
      const from = pendingWheel.current ?? clampIndex(Math.round(element.scrollTop / ROW));
      const next = clampIndex(from + Math.sign(event.deltaY));
      if (next === from && pendingWheel.current === null) return; // Let the page scroll at the ends.
      event.preventDefault();
      pendingWheel.current = next;
      scrollToIndex(next, true);
    }

    // Re-pin the selection if the column is laid out after mount (e.g. a
    // collapsed section expanding) — scrollTop is ignored while it has no height.
    let lastHeight = element.clientHeight;
    const resize = new ResizeObserver(() => {
      if (lastHeight === 0 && element.clientHeight > 0) element.scrollTop = indexRef.current * ROW;
      lastHeight = element.clientHeight;
    });

    element.addEventListener('wheel', onWheel, { passive: false });
    element.addEventListener('scrollend', settle);
    resize.observe(element);
    return () => {
      element.removeEventListener('wheel', onWheel);
      element.removeEventListener('scrollend', settle);
      resize.disconnect();
      window.clearTimeout(settleTimer.current);
    };
  }, [clampIndex, scrollToIndex, settle]);

  function handleScroll() {
    const element = ref.current;
    if (!element) return;
    const next = clampIndex(Math.round(element.scrollTop / ROW));
    setCentered((current) => (current === next ? current : next));
    window.clearTimeout(settleTimer.current);
    settleTimer.current = window.setTimeout(settle, SETTLE_MS);
  }

  function handleKeyDown(event: ReactKeyboardEvent<HTMLDivElement>) {
    const steps: Record<string, number> = {
      ArrowUp: index - 1, ArrowDown: index + 1, PageUp: index - 5, PageDown: index + 5, Home: 0, End: max,
    };
    if (!(event.key in steps)) return;
    event.preventDefault();
    const next = clampIndex(steps[event.key]);
    if (next !== index) onIndexChange(next);
  }

  return (
    <div
      ref={ref}
      role="spinbutton"
      tabIndex={0}
      aria-label={label}
      aria-valuemin={0}
      aria-valuemax={max}
      aria-valuenow={index}
      aria-valuetext={options[index]}
      onScroll={handleScroll}
      onKeyDown={handleKeyDown}
      className={cn(
        'no-scrollbar relative w-16 shrink-0 snap-y snap-mandatory overflow-y-auto overscroll-contain rounded-xl',
        'cursor-grab select-none outline-none focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-ink',
        className,
      )}
      style={{ height: ROW * VISIBLE_ROWS, paddingBlock: EDGE_PAD }}
    >
      {options.map((option, optionIndex) => {
        const distance = Math.abs(optionIndex - centered);
        return (
          <div
            key={option}
            aria-hidden
            onClick={() => {
              ref.current?.focus({ preventScroll: true });
              if (optionIndex !== index) onIndexChange(optionIndex);
            }}
            className={cn(
              'num flex snap-center items-center justify-center text-2xl text-ink transition-[opacity,transform] duration-150 ease-out',
              distance === 0 && 'font-semibold',
              distance === 1 && 'scale-[0.86] font-medium opacity-35',
              distance >= 2 && 'scale-[0.74] font-medium opacity-15',
            )}
            style={{ height: ROW }}
          >
            {option}
          </div>
        );
      })}
    </div>
  );
}

'use client';

import type { WeightUnit } from '@progress-graph/core';
import { Minus, Plus } from 'lucide-react';
import { useId } from 'react';
import type { CSSProperties, KeyboardEvent } from 'react';
import { cn } from '@/lib/cn';
import {
  formatSliderValue, nudgeValue, parseSliderValue, REPS_SLIDER, sliderFill, sliderMax, sliderPosition, WEIGHT_SLIDER,
} from './slider-math';
import type { SliderSpec } from './slider-math';

const nudgeButton = 'flex size-9 shrink-0 items-center justify-center rounded-full border border-line-strong text-ink transition-[background-color,border-color,transform] hover:border-ink active:scale-[0.92] disabled:opacity-40 disabled:active:scale-100';

interface SliderRowProps {
  label: string;
  /** Accessible name prefix, e.g. "Leg Press set 2". */
  name: string;
  suffix: string;
  spec: SliderSpec;
  value: string;
  onChange: (value: string) => void;
  onCommit: () => void;
  inputMode: 'decimal' | 'numeric';
}

function SliderRow({ label, name, suffix, spec, value, onChange, onCommit, inputMode }: SliderRowProps) {
  const id = useId();
  const numeric = parseSliderValue(value);
  const max = sliderMax(spec, numeric);
  const nudgeLabel = formatSliderValue(spec.nudge);
  const onEnter = (event: KeyboardEvent) => {
    if (event.key === 'Enter') {
      event.preventDefault();
      onCommit();
    }
  };

  return (
    <div className="flex flex-col gap-1.5">
      <div className="flex items-baseline justify-between gap-3">
        <label htmlFor={`${id}-range`} className="text-[11px] font-semibold uppercase tracking-[0.06em] text-ink-2">{label}</label>
        <span className="flex items-baseline gap-1">
          <input
            aria-label={`${name} ${label.toLowerCase()} exact value`}
            className="num w-20 rounded-md bg-transparent px-1 text-right text-[22px] font-semibold leading-none tracking-tight text-ink placeholder:text-ink-3 focus:bg-subtle focus:outline-none"
            type="number"
            inputMode={inputMode}
            min={spec.min}
            step="any"
            placeholder="—"
            value={value}
            onKeyDown={onEnter}
            onChange={(event) => onChange(event.target.value)}
          />
          <span className="text-[13px] font-semibold text-ink-2">{suffix}</span>
        </span>
      </div>
      <div className="flex items-center gap-2.5">
        <button
          type="button"
          aria-label={`${name} ${label.toLowerCase()} −${nudgeLabel}`}
          title={`−${nudgeLabel}`}
          className={nudgeButton}
          disabled={numeric !== null && numeric <= spec.min}
          onClick={() => onChange(nudgeValue(spec, numeric, -1))}
        >
          <Minus className="size-4" strokeWidth={2.4} aria-hidden />
        </button>
        <input
          id={`${id}-range`}
          aria-label={`${name} ${label.toLowerCase()} slider`}
          aria-valuetext={numeric === null ? 'Not set' : `${formatSliderValue(numeric)} ${suffix}`}
          className="pg-range min-w-0 flex-1"
          style={{ '--pg-range-fill': `${sliderFill(spec, numeric)}%` } as CSSProperties}
          type="range"
          min={spec.min}
          max={max}
          step={spec.step}
          value={sliderPosition(spec, numeric)}
          onChange={(event) => onChange(formatSliderValue(Number(event.target.value)))}
        />
        <button
          type="button"
          aria-label={`${name} ${label.toLowerCase()} +${nudgeLabel}`}
          title={`+${nudgeLabel}`}
          className={nudgeButton}
          onClick={() => onChange(nudgeValue(spec, numeric, 1))}
        >
          <Plus className="size-4" strokeWidth={2.4} aria-hidden />
        </button>
      </div>
      <div className="num flex justify-between px-[46px] text-[11px] text-ink-3" aria-hidden>
        <span>{formatSliderValue(spec.min)}</span>
        <span>{formatSliderValue(max)}</span>
      </div>
    </div>
  );
}

interface SetSlidersProps {
  id: string;
  name: string;
  unit: WeightUnit;
  weight: string;
  reps: string;
  onWeight: (value: string) => void;
  onReps: (value: string) => void;
  onCommit: () => void;
  className?: string;
}

/** Inline monochrome Weight + Reps sliders for the active set row. Typing stays exact; sliders are for fast, tactile picks. */
export function SetSliders({ id, name, unit, weight, reps, onWeight, onReps, onCommit, className }: SetSlidersProps) {
  return (
    <div
      id={id}
      role="group"
      aria-label={`${name} sliders`}
      className={cn('mt-1.5 flex flex-col gap-4 rounded-xl border border-line bg-surface px-3.5 py-3.5 shadow-pill', className)}
    >
      <SliderRow label="Weight" name={name} suffix={unit} spec={WEIGHT_SLIDER[unit]} value={weight} onChange={onWeight} onCommit={onCommit} inputMode="decimal" />
      <SliderRow label="Reps" name={name} suffix="reps" spec={REPS_SLIDER} value={reps} onChange={onReps} onCommit={onCommit} inputMode="numeric" />
    </div>
  );
}

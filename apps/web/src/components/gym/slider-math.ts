import type { WeightUnit } from '@progress-graph/core';

/** Range + step for one tactile set slider. `max` is the default ceiling; it grows to fit heavier typed values. */
export interface SliderSpec {
  min: number;
  max: number;
  step: number;
  /** Fine nudge for the −/+ buttons. */
  nudge: number;
}

export const WEIGHT_SLIDER: Record<WeightUnit, SliderSpec> = {
  kg: { min: 0, max: 250, step: 2.5, nudge: 2.5 },
  lb: { min: 0, max: 550, step: 5, nudge: 5 },
};

export const REPS_SLIDER: SliderSpec = { min: 1, max: 30, step: 1, nudge: 1 };

/** Trim float noise (`62.50000001` → `62.5`) and render without trailing zeros. */
export function formatSliderValue(value: number) {
  return String(Math.round(value * 100) / 100);
}

/** Typed string → number, or null when blank / not a number. */
export function parseSliderValue(raw: string) {
  if (raw.trim() === '') return null;
  const value = Number(raw);
  return Number.isFinite(value) ? value : null;
}

/** Ceiling that expands (snapped up to the step grid) when the typed value is heavier than the default max. */
export function sliderMax(spec: SliderSpec, value: number | null) {
  if (value === null || value <= spec.max) return spec.max;
  return Math.ceil(value / spec.step - 1e-9) * spec.step;
}

/** Thumb position, clamped into the slider's range (blank sits at the minimum). */
export function sliderPosition(spec: SliderSpec, value: number | null) {
  if (value === null) return spec.min;
  return Math.min(Math.max(value, spec.min), sliderMax(spec, value));
}

/** Filled-track percentage for the monochrome progress fill. */
export function sliderFill(spec: SliderSpec, value: number | null) {
  const max = sliderMax(spec, value);
  if (max <= spec.min) return 0;
  return ((sliderPosition(spec, value) - spec.min) / (max - spec.min)) * 100;
}

/** −/+ nudge: steps from the current value (or the minimum when blank), never below the minimum. */
export function nudgeValue(spec: SliderSpec, value: number | null, direction: 1 | -1) {
  const base = value ?? spec.min;
  const next = value === null && direction === 1 ? spec.min + (spec.min === 0 ? spec.nudge : 0) : base + direction * spec.nudge;
  return formatSliderValue(Math.max(spec.min, next));
}

/** Weigh-ins as Nutrition edits and shows them. Free of React Native, so it runs under `node --test`. */
import { addDays, displayWeight, toKg } from '@progress-graph/core';
import type { WeightPoint, WeightUnit } from '@progress-graph/core';

/** One press of less or more, in the unit shown. */
const STEP = 0.1;
/** Where the steps begin for somebody who never weighed in. */
const FIRST: Record<WeightUnit, number> = { kg: 70, lb: 155 };
/** As much as the server takes, in kilograms. */
export const MAX_WEIGHT_KG = 700;

const tenth = (value: number) => Math.round(value * 10) / 10;

/** "72.5", always with its tenth, as it is typed and stepped. */
export const weightText = (kg: number, unit: WeightUnit) => displayWeight(kg, unit).toFixed(1);

/** What a typed weight is in kilograms; null for anything that is not one. */
export function typedKg(text: string, unit: WeightUnit): number | null {
  if (!/^\d{1,4}([.,]\d*)?$/.test(text.trim())) return null;
  const kg = toKg(Number(text.trim().replace(',', '.')), unit);
  return kg > 0 && kg <= MAX_WEIGHT_KG ? kg : null;
}

/** A tenth less or more than what stands there. */
export function steppedText(text: string, direction: 1 | -1, unit: WeightUnit): string {
  const kg = typedKg(text, unit);
  if (kg === null) return FIRST[unit].toFixed(1);
  const most = Math.floor(displayWeight(MAX_WEIGHT_KG, unit));
  return Math.max(STEP, Math.min(most, tenth(displayWeight(kg, unit)) + direction * STEP)).toFixed(1);
}

/** The weigh-in a day without one starts from: the last before it, else the first after it. */
export function startsFrom(series: readonly WeightPoint[], dateKey: string): number | null {
  const before = series.filter((point) => point.dateKey <= dateKey).at(-1);
  return (before ?? series[0])?.weightKg ?? null;
}

/** The series after a weigh-in was saved or, with null, taken away here, with the seven-day averages it moves. */
export function withWeighIn(series: readonly WeightPoint[], dateKey: string, weightKg: number | null): WeightPoint[] {
  const others = series.filter((point) => point.dateKey !== dateKey);
  const points = weightKg === null ? others : [...others, { dateKey, weightKg, movingAvg7d: weightKg }].sort((a, b) => (a.dateKey < b.dateKey ? -1 : 1));
  const until = addDays(dateKey, 6);
  return points.map((point) => {
    if (point.dateKey < dateKey || point.dateKey > until) return point;
    const since = addDays(point.dateKey, -6);
    const window = points.filter((other) => other.dateKey >= since && other.dateKey <= point.dateKey);
    return { ...point, movingAvg7d: window.reduce((sum, other) => sum + other.weightKg, 0) / window.length };
  });
}

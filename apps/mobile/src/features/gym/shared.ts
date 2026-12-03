import { displayWeight } from '@progress-graph/core';
import type { EquipmentType, MuscleGroup, WeightUnit } from '@progress-graph/core';

import { formatNumber } from '../../lib/format';

export const MUSCLE_LABEL: Record<MuscleGroup, string> = {
  chest: 'Chest',
  back: 'Back',
  shoulders: 'Shoulders',
  legs: 'Legs',
  arms: 'Arms',
  core: 'Core',
};

export const EQUIPMENT_LABEL: Record<EquipmentType, string> = {
  machine_press: 'Press machine',
  machine_pull: 'Pull machine',
  machine_leg: 'Leg machine',
  cable: 'Cable',
  barbell: 'Barbell',
  dumbbell: 'Dumbbell',
  smith: 'Smith',
  kettlebell: 'Kettlebell',
  bodyweight: 'Bodyweight',
};

export const SPLITS: ReadonlyArray<{ value: string; muscles: MuscleGroup[] }> = [
  { value: 'Push', muscles: ['chest', 'shoulders', 'arms'] },
  { value: 'Pull', muscles: ['back', 'arms'] },
  { value: 'Legs', muscles: ['legs', 'core'] },
  { value: 'Upper', muscles: ['chest', 'back', 'shoulders', 'arms'] },
  { value: 'Lower', muscles: ['legs', 'core'] },
];

/** A stored kilogram value in the display unit, as typed: up to two decimals. */
export function weightNumber(kg: number, unit: WeightUnit): string {
  return String(displayWeight(kg, unit));
}

export function weightText(kg: number, unit: WeightUnit): string {
  return `${weightNumber(kg, unit)} ${unit}`;
}

/** Training volume with thousands separators; compact from 100,000 up. */
export function volumeText(kg: number, unit: WeightUnit): string {
  const value = displayWeight(kg, unit);
  if (value >= 1_000_000) return `${(value / 1_000_000).toFixed(1)}M`;
  return value >= 100_000 ? `${Math.round(value / 1000)}k` : formatNumber(value);
}

export const compactTick = (value: number) => (Math.abs(value) >= 1000 ? `${value / 1000}k` : String(value));

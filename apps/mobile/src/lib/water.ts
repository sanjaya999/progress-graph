/** Water amounts the Nutrition tab offers: one-tap adds, named presets, and typed amounts. */

/** One tap each on the Water section. */
export const QUICK_WATER_ML = [100, 250, 500] as const;

/** Named containers in the Custom sheet; tapping one adds it at once. */
export const WATER_PRESETS = [
  { name: 'Sip', amountMl: 50 },
  { name: 'Glass', amountMl: 200 },
  { name: 'Cup', amountMl: 250 },
  { name: 'Can', amountMl: 330 },
  { name: 'Bottle', amountMl: 500 },
  { name: 'Jug', amountMl: 1_000 },
] as const;

/** Larger single entries are almost always a typo, such as 2500 for 250. */
export const MAX_WATER_ML = 3_000;

/** Whole millilitres from 1 to `MAX_WATER_ML`, or null for anything else. */
export function parseWaterMl(text: string): number | null {
  const trimmed = text.trim().replace(/\s*ml$/i, '');
  if (!/^\d+$/.test(trimmed)) return null;
  const amountMl = Number(trimmed);
  return amountMl >= 1 && amountMl <= MAX_WATER_ML ? amountMl : null;
}

/** `250 ml`, or `1 L` / `1.5 L` for whole tenths of a litre, so the label never rounds. */
export function waterLabel(amountMl: number): string {
  return amountMl >= 1_000 && amountMl % 100 === 0 ? `${amountMl / 1_000} L` : `${amountMl} ml`;
}

/** "1.25" for 1250 ml: litres to the centilitre, without trailing zeros. */
export function litres(amountMl: number): string {
  return String(Math.round(amountMl / 10) / 100);
}

/** How many of `count` marks are filled. The last one waits until the target is reached. */
export function filledTicks(waterMl: number, targetMl: number, count: number): number {
  if (waterMl >= targetMl) return count;
  return Math.min(count - 1, Math.round((waterMl * count) / targetMl));
}

/** Height of the body drawing, and where its feet and the top of its head stand in it. */
const DRAWING = 412;
const FEET = 408;
const HEAD = 4;

/** How far down the drawing the water's surface stands for `level`, from 0 to 1. With none it is out of sight, waves and all. */
export function surfaceAt(level: number): number {
  return level > 0 ? FEET - Math.min(1, level) * (FEET - HEAD) : DRAWING + 12;
}

/** Widths of the body and of the numbers and buttons beside it, on a card `width` wide. On narrow phones the body makes room. */
export function tankSizes(width: number): { body: number; column: number } {
  const column = Math.max(134, width - 208);
  return { body: Math.min(184, width - column - 24), column };
}

export interface Hydration {
  ml: number;
  /** Null when the target is unknown. */
  targetMl: number | null;
  /** Can exceed 100. Null when the target is unknown. */
  percent: number | null;
}

/**
 * Water logged against the day's target. Snapshots from older servers carry
 * no target, so it is recovered from the percent once anything is logged.
 */
export function hydrationOf(waterMl: number, waterPercent: number, targetMl?: number): Hydration {
  const target =
    targetMl !== undefined && targetMl > 0
      ? targetMl
      : waterPercent > 0
        ? Math.round((waterMl * 100) / waterPercent)
        : null;
  return { ml: waterMl, targetMl: target, percent: target === null ? null : (waterMl * 100) / target };
}

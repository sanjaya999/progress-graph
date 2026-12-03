/**
 * Pure chart geometry, kept free of React Native so it runs under `node --test`.
 */

/** Leads smaller than this read as level. Matches the ghost status threshold in @progress-graph/core. */
export const LEVEL_THRESHOLD = 0.05;

export type LeadSign = -1 | 0 | 1;

/**
 * SVG path through every non-null value. A null lifts the pen, so a gap stays
 * a gap instead of a straight line bridging the missing points.
 */
export function linePath(
  values: ReadonlyArray<number | null>,
  xAt: (index: number) => number,
  yAt: (value: number) => number,
): string {
  const commands: string[] = [];
  let penDown = false;
  values.forEach((value, index) => {
    if (value === null || !Number.isFinite(value)) {
      penDown = false;
      return;
    }
    commands.push(`${penDown ? 'L' : 'M'}${xAt(index)} ${yAt(value)}`);
    penDown = true;
  });
  return commands.join(' ');
}

/** The slot under `x`, clamped to `0..count-1`. -1 when there is nothing to pick. */
export function pickIndex(x: number, left: number, plotWidth: number, count: number): number {
  if (count <= 0 || plotWidth <= 0) return -1;
  return Math.max(0, Math.min(count - 1, Math.floor(((x - left) / plotWidth) * count)));
}

/** 1 when current is ahead of the ghost, -1 when behind, 0 when level or either is missing. */
export function leadSign(current: number | null, ghost: number | null): LeadSign {
  if (current === null || ghost === null) return 0;
  const lead = current - ghost;
  if (!Number.isFinite(lead) || Math.abs(lead) < LEVEL_THRESHOLD) return 0;
  return lead > 0 ? 1 : -1;
}

/**
 * "+4.5 ahead", "−2 pts behind" or "Level". The sign is taken from the rounded
 * lead, so the word never contradicts the number printed beside it.
 */
export function leadText(lead: number, digits: number, unit = ''): { sign: LeadSign; text: string } {
  const shown = Number(lead.toFixed(digits));
  const sign = leadSign(shown, 0);
  if (sign === 0) return { sign, text: 'Level' };
  return { sign, text: `${sign > 0 ? '+' : '−'}${Math.abs(shown).toFixed(digits)}${unit} ${sign > 0 ? 'ahead' : 'behind'}` };
}

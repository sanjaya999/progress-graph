import { niceScale, weightedRate } from '@progress-graph/core';
import type { GhostComparison, MomentumPoint, TrendSummary } from '@progress-graph/core';

/** Leads smaller than this read as level, as in the ghost status from @progress-graph/core. */
const LEVEL_THRESHOLD = 0.05;

/** A chart row: the current point plus the ghost point at the same offset. */
export interface GhostRow extends MomentumPoint {
  ghostIndex: number | null;
  ghostCompletionRate: number | null;
  ghostLabel: string | null;
  ghostPeriodKey: string | null;
  /** index minus ghostIndex; null where the ghost has no index. */
  lead: number | null;
  /** completionRate minus the ghost's, in points; null where either is unscored. */
  scoreLead: number | null;
}

/** Merge the ghost into the current points by offset. Without a ghost every ghost field is null. */
export function ghostRows(points: readonly MomentumPoint[], ghost?: GhostComparison): GhostRow[] {
  const aligned = ghost?.available ? ghost.points : [];
  return points.map((point, offset) => {
    const shadow = aligned[offset];
    const ghostIndex = shadow?.index ?? null;
    const ghostCompletionRate = shadow?.completionRate ?? null;
    return {
      ...point,
      ghostIndex,
      ghostCompletionRate,
      ghostLabel: shadow?.label ?? null,
      ghostPeriodKey: shadow?.periodKey ?? null,
      lead: ghostIndex === null ? null : point.index - ghostIndex,
      scoreLead: ghostCompletionRate === null || point.completionRate === null ? null : point.completionRate - ghostCompletionRate,
    };
  });
}

/**
 * Momentum Y axis over the 100 baseline, every index and every ghost index.
 * The ghost counts even while hidden, so toggling it never moves the axis.
 */
export function momentumScale(rows: readonly GhostRow[]): { domain: [number, number]; ticks: number[] } {
  const values = [100];
  for (const row of rows) {
    values.push(row.index);
    if (row.ghostIndex !== null) values.push(row.ghostIndex);
  }
  const { min, max, ticks } = niceScale(values);
  return { domain: [min, max], ticks };
}

/**
 * "+4.5 ahead", "−2 pts behind" or "Level". The tone follows the rounded lead,
 * so the word never contradicts the number printed beside it.
 */
export function leadText(lead: number, digits: number, unit = ''): { tone: 'done' | 'miss' | null; text: string } {
  const shown = Number(lead.toFixed(digits));
  if (!Number.isFinite(shown) || Math.abs(shown) < LEVEL_THRESHOLD) return { tone: null, text: 'Level' };
  const ahead = shown > 0;
  return {
    tone: ahead ? 'done' : 'miss',
    text: `${ahead ? '+' : '−'}${Math.abs(shown).toFixed(digits)}${unit} ${ahead ? 'ahead' : 'behind'}`,
  };
}

/** Why the ghost is missing, or null when it is there (or the payload predates it). */
export function ghostHint(ghost: GhostComparison | undefined, rangeLabel: string): string | null {
  if (!ghost || ghost.available) return null;
  return ghost.reason === 'all_range' ? 'Ghost needs 7D, 30D or 90D' : `Your ghost appears once you have ${rangeLabel} of history`;
}

/**
 * The range's Period Score: explicit null means nothing was scored. Summaries
 * cached before 1.2 have no weighted rate, so derive it from the points.
 */
export function periodScore(
  summary: Pick<TrendSummary, 'weightedCompletionRate'>,
  points: readonly Pick<MomentumPoint, 'totalWeight' | 'earnedWeight'>[],
): number | null {
  return summary.weightedCompletionRate === undefined ? weightedRate(points) : summary.weightedCompletionRate;
}

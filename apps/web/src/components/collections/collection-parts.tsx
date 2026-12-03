'use client';

import { Flame } from 'lucide-react';
import { cn } from '@/lib/cn';

/** Refined, low-chroma swatches. Graphite follows the ink color in both themes. */
export const COLLECTION_SWATCHES = [
  { value: '#222222', label: 'Graphite' },
  { value: '#8A8A8A', label: 'Stone' },
  { value: '#1D6FB8', label: 'Ocean' },
  { value: '#0F8B8D', label: 'Teal' },
  { value: '#2F7D4F', label: 'Forest' },
  { value: '#C98A1B', label: 'Amber' },
  { value: '#B5523B', label: 'Clay' },
  { value: '#C2416B', label: 'Rose' },
] as const;

const INK_COLORS = new Set(['#111', '#111111', '#222', '#222222', '#000', '#000000', 'black', 'ink']);

/** Map a stored color to a CSS color that stays visible on both canvases. */
export function collectionColor(color: string | null | undefined) {
  if (!color || INK_COLORS.has(color.toLowerCase())) return 'var(--pg-ink)';
  return color;
}

export function ColorDot({ color, className }: { color: string | null | undefined; className?: string }) {
  return <span className={cn('inline-block size-2.5 shrink-0 rounded-full', className)} style={{ background: collectionColor(color) }} aria-hidden />;
}

/** "12d streak · Best 30d" — the flame tints only while a streak is alive. */
export function StreakBadge({
  current, best, className, size = 'md',
}: {
  current: number;
  best: number;
  className?: string;
  size?: 'sm' | 'md';
}) {
  const alive = current > 0;
  return (
    <span
      className={cn(
        'num inline-flex shrink-0 items-center gap-1 rounded-full font-semibold',
        size === 'sm' ? 'h-6 px-2 text-xs' : 'h-7 px-2.5 text-[13px]',
        alive ? 'bg-semi-soft text-ink' : 'bg-subtle text-ink-2',
        className,
      )}
      title={`Current streak ${current} days, best ${best} days`}
    >
      <Flame className={cn(size === 'sm' ? 'size-3' : 'size-3.5', alive ? 'text-semi' : 'text-ink-3')} strokeWidth={2.4} aria-hidden />
      {current}d streak
      <span className="font-medium text-ink-2">· Best {best}d</span>
    </span>
  );
}

/** "Day 4 / 20" sprint progress, or null when the collection has no sprint dates. */
export function sprintLabel(summary: { daysElapsed: number | null; daysTotal: number | null; daysRemaining?: number | null }) {
  if (summary.daysTotal === null || summary.daysElapsed === null) return null;
  if (summary.daysElapsed === 0) return `Starts soon · ${summary.daysTotal} days`;
  return `Day ${summary.daysElapsed} / ${summary.daysTotal}`;
}

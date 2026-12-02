'use client';

import type { TrendStatus } from '@progress-graph/core';
import { Minus, TrendingDown, TrendingUp } from 'lucide-react';
import type { ReactNode } from 'react';
import { toneSoft } from '@/components/ui/controls';
import { cn } from '@/lib/cn';
import { formatSigned, trendLabel, trendTone } from '@/lib/format';

/** Signed, named delta: "+12.5 Climbing", "0.0 Steady", "−6.0 Slipping". */
export function DeltaPill({ delta, status, className, digits = 1 }: { delta: number; status: TrendStatus; className?: string; digits?: number }) {
  const Icon = status === 'climbing' ? TrendingUp : status === 'declining' ? TrendingDown : Minus;
  return (
    <span className={cn('num inline-flex h-7 items-center gap-1.5 rounded-full px-2.5 text-[13px] font-semibold', toneSoft[trendTone(status)], className)}>
      <Icon className="size-3.5" strokeWidth={2.5} aria-hidden />
      {formatSigned(delta, digits)} {trendLabel(status)}
    </span>
  );
}

/** Shared tooltip surface for every chart. */
export function TooltipCard({ title, rows, footer }: {
  title: ReactNode;
  rows: Array<{ label: ReactNode; value: ReactNode; swatch?: string; valueClass?: string }>;
  footer?: ReactNode;
}) {
  return (
    <div className="min-w-[176px] rounded-xl bg-surface px-3.5 py-3 text-[13px] shadow-pop">
      <p className="mb-2 font-semibold text-ink">{title}</p>
      <dl className="flex flex-col gap-1.5">
        {rows.map((row, index) => (
          <div key={index} className="flex items-center justify-between gap-6">
            <dt className="flex items-center gap-2 text-ink-2">
              {row.swatch ? <span className="size-2 rounded-full" style={{ background: row.swatch }} aria-hidden /> : null}
              {row.label}
            </dt>
            <dd className={cn('num font-semibold text-ink', row.valueClass)}>{row.value}</dd>
          </div>
        ))}
      </dl>
      {footer ? <div className="mt-2.5 border-t border-line pt-2 text-ink-2">{footer}</div> : null}
    </div>
  );
}

export const AXIS_TICK = { fill: 'var(--pg-ink-2)', fontSize: 12 } as const;

export function toneColor(tone: 'done' | 'semi' | 'miss' | 'neutral') {
  return tone === 'neutral' ? 'var(--pg-track)' : `var(--pg-${tone})`;
}

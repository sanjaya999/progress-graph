'use client';

import { Droplet, Plus } from 'lucide-react';
import type { ReactNode } from 'react';
import { useNutritionDay, useWeightHistory } from '@/components/nutrition/use-nutrition';
import { ArrowLink } from '@/components/ui/button';
import { ProgressBar, SectionHeader, Skeleton } from '@/components/ui/controls';
import { cn } from '@/lib/cn';
import { formatAmount, formatNumber } from '@/lib/format';

function Stat({ label, children, footer, className }: { label: string; children: ReactNode; footer?: ReactNode; className?: string }) {
  return (
    <div className={cn('flex min-w-0 flex-col py-4 md:px-5 md:first:pl-0 md:last:pr-0', className)}>
      <p className="text-[13px] font-medium text-ink-2">{label}</p>
      <div className="mt-1 flex min-h-9 items-baseline gap-1">{children}</div>
      {footer ? <div className="mt-2">{footer}</div> : null}
    </div>
  );
}

export function NutritionStrip({ today, title = 'Today’s fuel & body' }: { today: string; title?: string }) {
  const { data, isLoading, addWater } = useNutritionDay(today);
  const weight = useWeightHistory();
  const latest = weight.data?.series.at(-1);

  const summary = data?.summary;
  const target = data?.target;
  const over = summary ? summary.surplusCalories > 0 : false;

  return (
    <section aria-labelledby="fuel-heading">
      <SectionHeader
        title={<span id="fuel-heading">{title}</span>}
        action={<ArrowLink href="/nutrition" label="Open nutrition" />}
      />
      <div className="mt-3 grid grid-cols-2 gap-x-5 border-y border-line md:grid-cols-4 md:gap-x-0 md:divide-x md:divide-line">
        {isLoading || !summary || !target ? (
          [0, 1, 2, 3].map((index) => <div key={index} className="py-4 md:px-5"><Skeleton className="h-16 w-full" /></div>)
        ) : (
          <>
            <Stat
              label={over ? 'Over target' : 'Calories left'}
              footer={<ProgressBar value={(summary.calories / target.calories) * 100} tone={over ? 'miss' : 'neutral'} label="Calories vs target" />}
            >
              <span className={cn('num text-[26px] font-bold tracking-[-0.03em]', over && 'text-miss')}>
                {formatNumber(over ? summary.surplusCalories : summary.remainingCalories)}
              </span>
              <span className="text-[13px] text-ink-2">kcal</span>
            </Stat>
            <Stat
              label="Protein"
              footer={<ProgressBar value={summary.proteinPercent} tone={summary.proteinPercent >= 100 ? 'done' : 'neutral'} label="Protein vs target" />}
            >
              <span className="num text-[26px] font-bold tracking-[-0.03em]">{formatAmount(summary.protein, 0)}</span>
              <span className="num text-[13px] text-ink-2">/ {target.protein} g</span>
            </Stat>
            <Stat
              label="Water"
              className="border-t border-line md:border-t-0"
              footer={
                <button
                  type="button"
                  onClick={() => void addWater(250)}
                  className="inline-flex h-8 items-center gap-1 rounded-full border border-line-strong px-3 text-[13px] font-semibold transition-[border-color,transform] hover:border-ink active:scale-[0.96]"
                >
                  <Plus className="size-3.5" aria-hidden /> 250 ml
                </button>
              }
            >
              <Droplet className="size-4 self-center text-ink-2" aria-hidden />
              <span className="num text-[26px] font-bold tracking-[-0.03em]">{formatNumber(summary.waterMl / 1000, 2)}</span>
              <span className="num text-[13px] text-ink-2">/ {formatAmount(target.waterMl / 1000)} L</span>
            </Stat>
            <Stat
              label="Body weight"
              className="border-t border-line md:border-t-0"
              footer={latest ? (
                <span className="num text-[13px] text-ink-2">7-day avg {formatAmount(latest.movingAvg7d)} kg</span>
              ) : <span className="text-[13px] text-ink-2">Log your morning weight</span>}
            >
              {latest ? (
                <>
                  <span className="num text-[26px] font-bold tracking-[-0.03em]">{formatAmount(latest.weightKg)}</span>
                  <span className="text-[13px] text-ink-2">kg</span>
                </>
              ) : <span className="text-[26px] font-bold text-ink-3">—</span>}
            </Stat>
          </>
        )}
      </div>
    </section>
  );
}

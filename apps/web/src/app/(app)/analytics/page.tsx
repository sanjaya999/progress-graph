'use client';

import type { AnalyticsRange, Cadence } from '@progress-graph/core';
import { BookOpen } from 'lucide-react';
import { useState } from 'react';
import type { ReactNode } from 'react';
import { CalorieChart, WeightChart } from '@/components/analytics/analytics-charts';
import { DeltaPill } from '@/components/analytics/chart-parts';
import { RANGE_OPTIONS, useAnalytics } from '@/components/analytics/use-analytics';
import { EmptyState, ErrorNotice, PillGroup, ProgressBar, SectionHeader, Skeleton } from '@/components/ui/controls';
import { errorMessage } from '@/lib/api-client';
import { cn } from '@/lib/cn';
import {
  CADENCE_LABEL, deltaStatus, formatAmount, formatLongDate, formatNumber, formatPercent, formatSigned, scoreTone,
} from '@/lib/format';
import { useToday } from '@/lib/use-today';

function Metric({ label, children, footer }: { label: string; children: ReactNode; footer?: ReactNode }) {
  return (
    <div className="py-5 md:px-6 md:first:pl-0 md:last:pr-0">
      <p className="text-[13px] font-medium text-ink-2">{label}</p>
      <div className="mt-1.5 flex items-baseline gap-1">{children}</div>
      {footer ? <div className="mt-2 text-[13px] text-ink-2">{footer}</div> : null}
    </div>
  );
}

const big = 'num text-[30px] font-bold leading-none tracking-[-0.03em]';

export default function AnalyticsPage() {
  const today = useToday();
  const [range, setRange] = useState<AnalyticsRange>('30d');
  const { data, error, isLoading, reload } = useAnalytics(range, 'all', today);

  const summary = data?.summary;
  const trend = data?.nutritionTrend ?? [];
  const loggedDays = trend.filter((point) => point.calories > 0);
  const proteinHits = loggedDays.filter((point) => point.protein >= point.proteinTarget).length;
  const proteinRate = loggedDays.length ? (proteinHits * 100) / loggedDays.length : null;
  const calorieHits = loggedDays.filter((point) => point.calories <= point.calorieTarget).length;
  const avgCalories = loggedDays.length ? loggedDays.reduce((sum, point) => sum + point.calories, 0) / loggedDays.length : null;
  const avgProtein = loggedDays.length ? loggedDays.reduce((sum, point) => sum + point.protein, 0) / loggedDays.length : null;
  const weight = data?.weightSeries ?? [];
  const weightChange = weight.length > 1 ? weight[weight.length - 1].movingAvg7d - weight[0].movingAvg7d : null;

  return (
    <div className="flex flex-col gap-12">
      <header className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-[28px] font-bold leading-tight tracking-[-0.025em] md:text-[32px]">Analytics</h1>
          <p className="mt-1 text-sm text-ink-2">Goals, fuel and body in one honest view.</p>
        </div>
        <PillGroup<AnalyticsRange> label="Range" size="sm" value={range} onChange={setRange} options={RANGE_OPTIONS} />
      </header>

      {error && !data ? <ErrorNotice message={errorMessage(error)} onRetry={() => void reload()} /> : null}

      <section aria-label="Summary" className="grid grid-cols-2 gap-x-5 border-y border-line md:grid-cols-4 md:gap-x-0 md:divide-x md:divide-line">
        {isLoading || !summary ? (
          [0, 1, 2, 3].map((index) => <div key={index} className="py-5 md:px-6"><Skeleton className="h-16" /></div>)
        ) : (
          <>
            <Metric label="Momentum" footer={<DeltaPill delta={summary.netDelta} status={deltaStatus(summary.netDelta)} className="h-6 text-xs" />}>
              <span className={big}>{formatNumber(summary.currentIndex, 1)}</span>
            </Metric>
            <Metric label="Avg period score" footer={<ProgressBar value={summary.avgCompletionRate} tone={scoreTone(summary.avgCompletionRate)} label="Average period score" />}>
              <span className={big}>{formatNumber(summary.avgCompletionRate)}</span>
              <span className="text-sm text-ink-2">%</span>
            </Metric>
            <Metric label="Streak" footer="Consecutive days with a Done">
              <span className={big}>{summary.streakDays}</span>
              <span className="text-sm text-ink-2">days</span>
            </Metric>
            <Metric
              label="Check-ins"
              footer={<span className="num"><span className="text-done">✓</span> {summary.totalDone} · <span className="text-semi">◐</span> {summary.totalSemiDone} · <span className="text-miss">✕</span> {summary.totalNotDone}</span>}
            >
              <span className={big}>{summary.totalDone + summary.totalSemiDone + summary.totalNotDone}</span>
              <span className="text-sm text-ink-2">scored</span>
            </Metric>
          </>
        )}
      </section>

      <section aria-labelledby="cadence-heading">
        <SectionHeader title={<span id="cadence-heading">Cadence breakdown</span>} subtitle="Weighted completion and net momentum by goal cadence." />
        <div className="mt-4 border-t border-line">
          {(['daily', 'weekly', 'monthly'] as Cadence[]).map((cadence) => {
            const row = summary?.cadenceBreakdown[cadence];
            return (
              <div key={cadence} className="grid grid-cols-[88px_minmax(0,1fr)_auto] items-center gap-4 border-b border-line py-4 sm:grid-cols-[120px_minmax(0,1fr)_96px_160px]">
                <span className="text-[15px] font-semibold">{CADENCE_LABEL[cadence]}</span>
                {row ? (
                  <>
                    <div className="flex items-center gap-3">
                      <ProgressBar value={row.completionRate ?? 0} tone={scoreTone(row.completionRate)} label={`${CADENCE_LABEL[cadence]} completion`} />
                      <span className="num w-11 shrink-0 text-right text-sm font-semibold">{formatPercent(row.completionRate)}</span>
                    </div>
                    <span className={cn('num text-right text-sm font-semibold', row.delta > 0 ? 'text-done' : row.delta < 0 ? 'text-miss' : 'text-ink-2')}>
                      {formatSigned(row.delta, 0)}
                    </span>
                    <span className="num hidden text-right text-[13px] text-ink-2 sm:block">
                      ✓ {row.doneCount} · ◐ {row.semiDoneCount} · ✕ {row.notDoneCount}
                    </span>
                  </>
                ) : (
                  <Skeleton className="col-span-2 h-4 sm:col-span-3" />
                )}
              </div>
            );
          })}
        </div>
      </section>

      <section aria-labelledby="calorie-heading" className="grid gap-10 lg:grid-cols-[minmax(0,1fr)_280px] lg:gap-14">
        <div>
          <SectionHeader title={<span id="calorie-heading">Calories vs target</span>} subtitle="Daily intake. Red bars are over target." />
          <div className="mt-5 h-[240px]">
            {isLoading ? <Skeleton className="h-full rounded-2xl" /> : loggedDays.length === 0 ? (
              <div className="flex h-full items-center justify-center rounded-2xl border border-dashed border-line text-sm text-ink-2">
                No food logged in this range.
              </div>
            ) : <CalorieChart data={trend} />}
          </div>
        </div>
        <div className="flex flex-col divide-y divide-line border-y border-line lg:self-start">
          <Metric label="Protein hit-rate" footer={proteinRate === null ? 'Log food to measure' : `${proteinHits} of ${loggedDays.length} logged days`}>
            <span className={cn(big, proteinRate !== null && proteinRate >= 80 && 'text-done')}>{proteinRate === null ? '—' : formatNumber(proteinRate)}</span>
            {proteinRate !== null ? <span className="text-sm text-ink-2">%</span> : null}
          </Metric>
          <Metric label="Within calorie target" footer={loggedDays.length ? `${calorieHits} of ${loggedDays.length} logged days` : undefined}>
            <span className={big}>{loggedDays.length ? formatNumber((calorieHits * 100) / loggedDays.length) : '—'}</span>
            {loggedDays.length ? <span className="text-sm text-ink-2">%</span> : null}
          </Metric>
          <Metric label="Daily average" footer={avgProtein !== null ? `${formatAmount(avgProtein, 0)} g protein` : undefined}>
            <span className={big}>{avgCalories === null ? '—' : formatNumber(avgCalories)}</span>
            {avgCalories !== null ? <span className="text-sm text-ink-2">kcal</span> : null}
          </Metric>
        </div>
      </section>

      <section aria-labelledby="weight-heading">
        <SectionHeader
          title={<span id="weight-heading">Body weight</span>}
          subtitle={weightChange !== null ? <span className="num">7-day average {formatSigned(weightChange)} kg over this range</span> : 'Daily weigh-ins with a 7-day moving average.'}
          action={
            <ul className="hidden items-center gap-4 text-[13px] text-ink-2 sm:flex" aria-label="Legend">
              <li className="flex items-center gap-1.5"><span className="h-0.5 w-4 rounded bg-ink" aria-hidden />7-day average</li>
              <li className="flex items-center gap-1.5"><span className="size-2 rounded-full border-[1.5px] border-ink-3" aria-hidden />Weigh-in</li>
            </ul>
          }
        />
        <ul className="mt-3 flex items-center gap-4 text-[13px] text-ink-2 sm:hidden" aria-hidden>
          <li className="flex items-center gap-1.5"><span className="h-0.5 w-4 rounded bg-ink" />7-day average</li>
          <li className="flex items-center gap-1.5"><span className="size-2 rounded-full border-[1.5px] border-ink-3" />Weigh-in</li>
        </ul>
        <div className="mt-5 h-[260px]">
          {isLoading ? <Skeleton className="h-full rounded-2xl" /> : weight.length === 0 ? (
            <div className="flex h-full items-center justify-center rounded-2xl border border-dashed border-line text-sm text-ink-2">
              No weigh-ins in this range. Log one from Nutrition.
            </div>
          ) : <WeightChart data={weight} />}
        </div>
      </section>

      <section aria-labelledby="journal-heading">
        <SectionHeader title={<span id="journal-heading">Daily reflections</span>} subtitle="Your most recent notes in this range." />
        {isLoading ? (
          <div className="mt-4 flex flex-col gap-3"><Skeleton className="h-16" /><Skeleton className="h-16" /></div>
        ) : (data?.dailyNotes ?? []).filter((note) => note.content.trim()).length === 0 ? (
          <EmptyState icon={<BookOpen className="size-5" aria-hidden />} title="No reflections yet" body="Write a line on Overview at the end of each day." />
        ) : (
          <ul className="mt-4 divide-y divide-line border-t border-line">
            {(data?.dailyNotes ?? []).filter((note) => note.content.trim()).map((note) => (
              <li key={note.dateKey} className="grid gap-1 py-4 sm:grid-cols-[140px_minmax(0,1fr)] sm:gap-6">
                <time dateTime={note.dateKey} className="num text-[13px] font-semibold text-ink-2">{formatLongDate(note.dateKey)}</time>
                <p className="whitespace-pre-line text-[15px] leading-relaxed">{note.content}</p>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}

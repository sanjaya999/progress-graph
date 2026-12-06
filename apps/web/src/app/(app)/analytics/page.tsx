'use client';

import type { AnalyticsRange, Cadence } from '@progress-graph/core';
import { BookOpen, Flame, Trophy } from 'lucide-react';
import { useState } from 'react';
import type { ReactNode } from 'react';
import { CalorieChart, WeightChart } from '@/components/analytics/analytics-charts';
import { AsOfPicker, LIVE_AS_OF, asOfAnchor, asOfWindow } from '@/components/analytics/as-of-picker';
import type { AsOfState } from '@/components/analytics/as-of-picker';
import { DeltaPill } from '@/components/analytics/chart-parts';
import {
  CollectionComparison, ConsistencyHeatmap, OutcomeBreakdown, WeekdayPatternChart,
} from '@/components/analytics/multi-angle';
import { RANGE_OPTIONS, useAnalytics } from '@/components/analytics/use-analytics';
import { ColorDot } from '@/components/collections/collection-parts';
import { ALL_COLLECTIONS, CollectionPills } from '@/components/collections/collection-pills';
import { useCollections } from '@/components/collections/use-collections';
import {
  CHART_MODE_OPTIONS, GhostReadout, GhostToggle, MomentumChart, rangeLabelOf, ScoreLegend,
} from '@/components/overview/momentum-hero';
import type { ChartMode } from '@/components/overview/momentum-hero';
import { usePreferences } from '@/components/providers/preferences-provider';
import {
  EmptyState, ErrorNotice, PillGroup, ProgressBar, SectionHeader, Segmented, Skeleton,
} from '@/components/ui/controls';
import { formatPillDate, formatRangeLabel } from '@/components/ui/calendar-math';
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
  const { preferences } = usePreferences();
  const [range, setRange] = useState<AnalyticsRange>('30d');
  const [mode, setMode] = useState<ChartMode>('momentum');
  const [collectionId, setCollectionId] = useState<string>(ALL_COLLECTIONS);
  const [asOf, setAsOf] = useState<AsOfState>(LIVE_AS_OF);
  const anchor = asOfAnchor(asOf, today);
  const dataWindow = asOfWindow(anchor, range);
  const { collections } = useCollections(today);
  const selected = collections.find((collection) => collection.id === collectionId) ?? null;
  const { data, error, isLoading, isPlaceholder, reload } = useAnalytics(range, 'all', anchor, selected?.id);
  const ghost = isPlaceholder ? undefined : data?.ghost;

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
      <header className="flex flex-col gap-4">
        <div className="flex flex-wrap items-end justify-between gap-4">
          <div className="min-w-0">
            <h1 className="flex items-center gap-2.5 text-[28px] font-bold leading-tight tracking-[-0.025em] md:text-[32px]">
              {selected ? <ColorDot color={selected.color} className="size-3" /> : null}
              <span className="truncate">{selected ? selected.name : 'Analytics'}</span>
            </h1>
            <p className="mt-1 text-sm text-ink-2">
              {selected ? 'One collection, every angle.' : preferences.nutritionEnabled ? 'Goals, fuel and body in one honest view.' : 'Every goal combined, from every angle.'}
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
            <AsOfPicker value={asOf} onChange={setAsOf} range={range} onRangeChange={setRange} today={today} />
            <span className="hidden h-5 w-px bg-line sm:block" aria-hidden />
            <PillGroup<AnalyticsRange> label="Range" size="sm" value={range} onChange={setRange} options={RANGE_OPTIONS} />
          </div>
        </div>
        {asOf.day !== null ? (
          <p className="num -mt-1 text-[13px] text-ink-2" aria-live="polite">
            {dataWindow ? <>Showing <span className="font-semibold text-ink">{formatRangeLabel(dataWindow)}</span></> : <>All history through <span className="font-semibold text-ink">{formatPillDate(anchor, today)}</span></>}
          </p>
        ) : null}
        {collections.length ? (
          <CollectionPills
            collections={collections}
            value={selected ? selected.id : ALL_COLLECTIONS}
            onChange={setCollectionId}
            allLabel="All combined"
            label="Collection"
          />
        ) : null}
      </header>

      {error && !data ? <ErrorNotice message={errorMessage(error)} onRetry={() => void reload()} /> : null}

      <section aria-label="Summary" className="grid grid-cols-2 gap-x-5 border-y border-line md:grid-cols-4 md:gap-x-0 md:divide-x md:divide-line">
        {isLoading || !summary ? (
          [0, 1, 2, 3].map((index) => <div key={index} className="py-5 md:px-6"><Skeleton className="h-16" /></div>)
        ) : (
          <>
            <Metric label="Momentum index" footer={<DeltaPill delta={summary.netDelta} status={deltaStatus(summary.netDelta)} className="h-6 text-xs" />}>
              <span className={big}>{formatNumber(summary.currentIndex, 1)}</span>
            </Metric>
            <Metric label="Current streak" footer="Consecutive days with a Done">
              <Flame className={cn('size-5 self-center', summary.streakDays > 0 ? 'text-semi' : 'text-ink-3')} strokeWidth={2.2} aria-hidden />
              <span className={big}>{summary.streakDays}</span>
              <span className="text-sm text-ink-2">days</span>
            </Metric>
            <Metric
              label="Best streak"
              footer={summary.bestStreakDays > 0 && summary.streakDays >= summary.bestStreakDays ? <span className="font-semibold text-done">You’re on your best run</span> : 'Longest run in history'}
            >
              <Trophy className="size-5 self-center text-ink-2" strokeWidth={2} aria-hidden />
              <span className={big}>{summary.bestStreakDays}</span>
              <span className="text-sm text-ink-2">days</span>
            </Metric>
            <Metric label="Avg completion" footer={<ProgressBar value={summary.avgCompletionRate} tone={scoreTone(summary.avgCompletionRate)} label="Average completion" />}>
              <span className={big}>{formatNumber(summary.avgCompletionRate)}</span>
              <span className="text-sm text-ink-2">%</span>
            </Metric>
          </>
        )}
      </section>

      <section aria-labelledby="trajectory-heading">
        <SectionHeader
          title={<span id="trajectory-heading">{mode === 'momentum' ? 'Momentum trajectory' : 'Period score'}</span>}
          subtitle={mode === 'momentum'
            ? '100 = start of range. Done adds the goal weight, Miss subtracts it.'
            : 'Weighted completion per period. 80%+ is on track.'}
          action={(
            <div className="flex flex-wrap items-center gap-2">
              <GhostToggle ghost={ghost} rangeLabel={rangeLabelOf(range)} />
              <Segmented<ChartMode> label="Chart metric" value={mode} onChange={setMode} options={CHART_MODE_OPTIONS} />
            </div>
          )}
        />
        <GhostReadout className="mt-3" ghost={ghost} mode={mode} rangeLabel={rangeLabelOf(range)} />
        <MomentumChart
          className="relative mt-2 h-[260px] md:h-[300px] xl:h-[360px]"
          points={data?.points ?? []}
          ghost={ghost}
          mode={mode}
          isLoading={isLoading}
          error={error}
          onRetry={() => void reload()}
        />
        {mode === 'score' ? <ScoreLegend /> : null}
      </section>

      <section aria-labelledby="heatmap-heading" className="grid gap-10 border-t border-line pt-10 lg:grid-cols-[auto_minmax(0,1fr)] lg:gap-14">
        <div>
          <SectionHeader title={<span id="heatmap-heading">Consistency</span>} subtitle="Last 90 days, by weighted completion." />
          <div className="mt-5">
            {isLoading || !data ? <Skeleton className="h-[140px] w-full min-w-[280px] rounded-xl" /> : <ConsistencyHeatmap cells={data.heatmap} />}
          </div>
        </div>
        <div className="min-w-0">
          <SectionHeader
            title={<span id="compare-heading">Collections compared</span>}
            subtitle="Which collection is climbing, and which one is dragging the total down."
          />
          <div className="mt-5">
            {isLoading || !data ? <Skeleton className="h-[140px] rounded-xl" /> : <CollectionComparison summaries={data.collectionSummaries ?? []} />}
          </div>
        </div>
      </section>

      <section aria-label="Patterns" className="grid gap-10 border-t border-line pt-10 lg:grid-cols-2 lg:gap-14">
        <div className="min-w-0">
          <SectionHeader title="Day-of-week pattern" subtitle="Average completion for each weekday." />
          <div className="mt-5">
            {isLoading || !data ? <Skeleton className="h-[220px] rounded-2xl" /> : <WeekdayPatternChart data={data.weekdayPattern} />}
          </div>
        </div>
        <div className="min-w-0">
          <SectionHeader title="Outcome breakdown" subtitle="Share of goal weight that landed Done, Semi or Miss." />
          <div className="mt-6">
            {isLoading || !data ? <Skeleton className="h-24 rounded-2xl" /> : <OutcomeBreakdown data={data.outcomeDistribution} />}
          </div>
        </div>
      </section>

      <section aria-labelledby="cadence-heading" className="border-t border-line pt-10">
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

      {preferences.nutritionEnabled ? (
      <>
      <section aria-labelledby="calorie-heading" className="grid gap-10 border-t border-line pt-10 lg:grid-cols-[minmax(0,1fr)_280px] lg:gap-14">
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

      <section aria-labelledby="weight-heading" className="border-t border-line pt-10">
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

      </>
      ) : null}

      <section aria-labelledby="journal-heading" className="border-t border-line pt-10">
        <SectionHeader title={<span id="journal-heading">Daily reflections</span>} subtitle="Your most recent notes in this range." />
        {isLoading ? (
          <div className="mt-4 flex flex-col gap-3"><Skeleton className="h-16" /><Skeleton className="h-16" /></div>
        ) : (data?.dailyNotes ?? []).filter((note) => note.content.trim() || note.gratitude?.trim()).length === 0 ? (
          <EmptyState icon={<BookOpen className="size-5" aria-hidden />} title="No reflections yet" body="Write a line on Overview at the end of each day." />
        ) : (
          <ul className="mt-4 divide-y divide-line border-t border-line">
            {(data?.dailyNotes ?? []).filter((note) => note.content.trim() || note.gratitude?.trim()).map((note) => (
              <li key={note.dateKey} className="grid gap-1 py-4 sm:grid-cols-[140px_minmax(0,1fr)] sm:gap-6">
                <time dateTime={note.dateKey} className="num text-[13px] font-semibold text-ink-2">{formatLongDate(note.dateKey)}</time>
                <div className="grid gap-1.5">
                  {note.content.trim() ? <p className="max-w-[72ch] whitespace-pre-line text-[15px] leading-relaxed">{note.content}</p> : null}
                  {note.gratitude?.trim() ? (
                    <p className="max-w-[72ch] whitespace-pre-line text-[15px] leading-relaxed text-ink-2">
                      <span className="font-semibold">Grateful for: </span>{note.gratitude}
                    </p>
                  ) : null}
                </div>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}

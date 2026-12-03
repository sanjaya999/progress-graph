'use client';

import type { AnalyticsRange, MomentumPoint } from '@progress-graph/core';
import Link from 'next/link';
import { useState } from 'react';
import type { ReactNode } from 'react';
import {
  Area, AreaChart, Bar, BarChart, CartesianGrid, Cell, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis,
} from 'recharts';
import { AXIS_TICK, DeltaPill, toneColor, TooltipCard } from '@/components/analytics/chart-parts';
import { CADENCE_OPTIONS, RANGE_OPTIONS, useAnalytics } from '@/components/analytics/use-analytics';
import type { CadenceFilter } from '@/components/analytics/use-analytics';
import { ColorDot, StreakBadge } from '@/components/collections/collection-parts';
import { ALL_COLLECTIONS, CollectionPills } from '@/components/collections/collection-pills';
import { ErrorNotice, PillGroup, Segmented, Skeleton } from '@/components/ui/controls';
import { errorMessage } from '@/lib/api-client';
import type { CollectionWithSummary } from '@/lib/api-client';
import { deltaStatus, formatNumber, formatPercent, formatSigned, formatWeekdayDate, scoreTone } from '@/lib/format';

export type ChartMode = 'momentum' | 'score';

export const CHART_MODE_OPTIONS: Array<{ value: ChartMode; label: string }> = [
  { value: 'momentum', label: 'Momentum' },
  { value: 'score', label: 'Period score' },
];

function pointTooltip(point: MomentumPoint) {
  return (
    <TooltipCard
      title={point.label}
      rows={[
        { label: 'Index', value: formatNumber(point.index, 1) },
        {
          label: 'Delta',
          value: formatSigned(point.delta),
          valueClass: point.delta > 0 ? 'text-done' : point.delta < 0 ? 'text-miss' : undefined,
        },
        { label: 'Completion', value: formatPercent(point.completionRate) },
      ]}
      footer={
        <span className="num flex gap-3 text-xs">
          <span><span className="text-done">✓</span> {point.doneCount}</span>
          <span><span className="text-semi">◐</span> {point.semiDoneCount}</span>
          <span><span className="text-miss">✕</span> {point.notDoneCount}</span>
          {point.pendingCount ? <span>· {point.pendingCount} pending</span> : null}
        </span>
      }
    />
  );
}

/** Momentum (area, 100 baseline) or weighted period score (threshold-colored bars). */
export function MomentumChart({
  points, mode, isLoading, error, onRetry, emptyText = 'Add a goal and check in to start your graph.', className,
}: {
  points: MomentumPoint[];
  mode: ChartMode;
  isLoading: boolean;
  error?: Error;
  onRetry?: () => void;
  emptyText?: string;
  className?: string;
}) {
  const indexes = points.map((point) => point.index);
  const low = Math.min(100, ...indexes);
  const high = Math.max(100, ...indexes);
  const pad = Math.max(4, (high - low) * 0.15);
  const domain: [number, number] = [Math.floor(low - pad), Math.ceil(high + pad)];
  const scoredPoints = points.filter((point) => point.completionRate !== null).length;

  return (
    <div className={className ?? 'relative h-[260px] md:h-[300px]'} aria-busy={isLoading}>
      {error && points.length === 0 && !isLoading ? (
        <div className="flex h-full items-center"><ErrorNotice message={errorMessage(error)} onRetry={onRetry} /></div>
      ) : isLoading ? (
        <Skeleton className="h-full w-full rounded-2xl" />
      ) : points.length === 0 ? (
        <div className="flex h-full items-center justify-center rounded-2xl border border-dashed border-line px-6 text-center text-sm text-ink-2">
          {emptyText}
        </div>
      ) : (
        <>
          <ResponsiveContainer width="100%" height="100%">
            {mode === 'momentum' ? (
              <AreaChart data={points} margin={{ top: 8, right: 4, bottom: 0, left: -12 }}>
                <CartesianGrid vertical={false} stroke="var(--pg-grid)" />
                <XAxis dataKey="label" tick={AXIS_TICK} tickLine={false} axisLine={false} minTickGap={28} tickMargin={10} />
                <YAxis domain={domain} tick={AXIS_TICK} tickLine={false} axisLine={false} width={44} allowDecimals={false} />
                <ReferenceLine
                  y={100}
                  stroke="var(--pg-ink-3)"
                  strokeDasharray="4 4"
                  label={{ value: '100', position: 'insideTopRight', fill: 'var(--pg-ink-2)', fontSize: 11 }}
                />
                <Tooltip
                  cursor={{ stroke: 'var(--pg-line-strong)', strokeWidth: 1 }}
                  content={({ active, payload }) => (active && payload?.[0] ? pointTooltip(payload[0].payload as MomentumPoint) : null)}
                />
                <Area
                  type="monotone"
                  dataKey="index"
                  stroke="var(--pg-ink)"
                  strokeWidth={2}
                  fill="var(--pg-chart-area)"
                  fillOpacity={1}
                  dot={false}
                  activeDot={{ r: 5, fill: 'var(--pg-ink)', stroke: 'var(--pg-canvas)', strokeWidth: 2 }}
                  animationDuration={500}
                />
              </AreaChart>
            ) : (
              <BarChart data={points} margin={{ top: 8, right: 4, bottom: 0, left: -12 }} barCategoryGap="18%">
                <CartesianGrid vertical={false} stroke="var(--pg-grid)" />
                <XAxis dataKey="label" tick={AXIS_TICK} tickLine={false} axisLine={false} minTickGap={28} tickMargin={10} />
                <YAxis
                  domain={[0, 100]}
                  ticks={[0, 50, 80, 100]}
                  tick={AXIS_TICK}
                  tickLine={false}
                  axisLine={false}
                  width={44}
                  tickFormatter={(value: number) => `${value}%`}
                />
                <ReferenceLine y={80} stroke="var(--pg-ink-3)" strokeDasharray="4 4" />
                <Tooltip
                  cursor={{ fill: 'var(--pg-subtle)' }}
                  content={({ active, payload }) => (active && payload?.[0] ? pointTooltip(payload[0].payload as MomentumPoint) : null)}
                />
                <Bar dataKey="completionRate" radius={[4, 4, 0, 0]} maxBarSize={28} animationDuration={500}>
                  {points.map((point) => (
                    <Cell key={point.periodKey} fill={toneColor(scoreTone(point.completionRate))} />
                  ))}
                </Bar>
              </BarChart>
            )}
          </ResponsiveContainer>
          {mode === 'score' && scoredPoints === 0 ? (
            <p className="pointer-events-none absolute inset-0 flex items-center justify-center text-sm text-ink-2">
              No scored periods in this range yet.
            </p>
          ) : null}
        </>
      )}
    </div>
  );
}

/** Always laid out; `hidden` only hides it, so switching chart mode never moves what follows. */
export function ScoreLegend({ hidden = false }: { hidden?: boolean }) {
  return (
    <ul
      className={`mt-3 flex flex-wrap gap-4 text-xs text-ink-2 ${hidden ? 'invisible' : ''}`}
      aria-label="Legend"
      aria-hidden={hidden || undefined}
    >
      <li className="flex items-center gap-1.5"><span className="size-2 rounded-full bg-done" aria-hidden />≥ 80% on track</li>
      <li className="flex items-center gap-1.5"><span className="size-2 rounded-full bg-semi" aria-hidden />50–79% partial</li>
      <li className="flex items-center gap-1.5"><span className="size-2 rounded-full bg-miss" aria-hidden />&lt; 50% off track</li>
    </ul>
  );
}

export function MomentumHero({
  today, collections, collectionId, onCollectionChange, onNewCollection, dateControl,
}: {
  today: string;
  /** Replaces the static date eyebrow (e.g. with a calendar date picker). */
  dateControl?: ReactNode;
  collections: CollectionWithSummary[];
  collectionId: string;
  onCollectionChange: (id: string) => void;
  onNewCollection: () => void;
}) {
  const [mode, setMode] = useState<ChartMode>('momentum');
  const [range, setRange] = useState<AnalyticsRange>('30d');
  const [cadence, setCadence] = useState<CadenceFilter>('all');
  const selected = collectionId === ALL_COLLECTIONS ? null : collections.find((item) => item.id === collectionId) ?? null;
  const { data, error, isLoading, isRefreshing, reload } = useAnalytics(range, cadence, today, selected?.id);

  const summary = data?.summary;
  const points = data?.points ?? [];

  return (
    <section aria-labelledby="momentum-heading" className="pt-2">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="min-w-0">
          {dateControl ?? <p className="text-[13px] font-medium text-ink-2">{formatWeekdayDate(today)}</p>}
          <h1 id="momentum-heading" className="mt-0.5 flex items-center gap-2.5 text-[28px] font-bold leading-tight tracking-[-0.025em] md:text-[32px]">
            {selected ? <ColorDot color={selected.color} className="size-3" /> : null}
            <span className="truncate">{selected ? selected.name : mode === 'momentum' ? 'Momentum' : 'Period score'}</span>
          </h1>
        </div>
        <Segmented<ChartMode> label="Chart metric" value={mode} onChange={setMode} options={CHART_MODE_OPTIONS} />
      </div>

      <div className="mt-5 flex flex-wrap items-end gap-x-4 gap-y-2">
        {summary ? (
          <>
            <p className="num text-[52px] font-bold leading-none tracking-[-0.04em] md:text-[60px]" aria-live="polite">
              {mode === 'momentum' ? formatNumber(summary.currentIndex, 1) : (
                <>
                  {formatNumber(summary.avgCompletionRate, 0)}
                  <span className="ml-0.5 text-[28px] font-semibold text-ink-2">%</span>
                </>
              )}
            </p>
            <div className="flex flex-wrap items-center gap-2 pb-1.5">
              <DeltaPill delta={summary.netDelta} status={deltaStatus(summary.netDelta)} />
              <StreakBadge current={summary.streakDays} best={summary.bestStreakDays} />
            </div>
          </>
        ) : (
          <Skeleton className="h-[60px] w-56" />
        )}
      </div>
      <p className="mt-2 text-[13px] text-ink-2">
        {selected
          ? 'This collection only. 100 = start of range.'
          : mode === 'momentum'
            ? 'Every goal combined. A missed collection pulls the whole line down.'
            : 'Weighted completion per period. 80%+ is on track.'}
      </p>

      {collections.length > 0 ? (
        <div className="mt-5 flex flex-wrap items-center justify-between gap-x-4 gap-y-1">
          <CollectionPills
            collections={collections}
            value={selected ? selected.id : ALL_COLLECTIONS}
            onChange={onCollectionChange}
            onNew={onNewCollection}
            allLabel="All combined"
            className="min-w-0 flex-1"
          />
          {selected ? (
            <Link
              href={`/collections/${encodeURIComponent(selected.id)}`}
              className="inline-flex h-8 shrink-0 items-center gap-1 rounded-full px-1 text-[13px] font-semibold underline-offset-4 hover:underline"
            >
              Open collection <span aria-hidden>→</span>
            </Link>
          ) : null}
        </div>
      ) : null}

      <div className="mt-3 flex flex-wrap items-center justify-between gap-2">
        <PillGroup<AnalyticsRange> label="Timeframe" size="sm" value={range} onChange={setRange} options={RANGE_OPTIONS} />
        <PillGroup<CadenceFilter> label="Cadence" size="sm" value={cadence} onChange={setCadence} options={CADENCE_OPTIONS} />
      </div>

      <MomentumChart
        className="relative mt-4 h-[260px] md:h-[300px]"
        points={points}
        mode={mode}
        isLoading={isLoading}
        error={error}
        onRetry={() => void reload()}
        emptyText={selected ? 'Add goals to this collection and check in to start its graph.' : undefined}
      />
      {isRefreshing ? <span className="sr-only" aria-live="polite">Updating graph</span> : null}
      <ScoreLegend hidden={mode !== 'score'} />
    </section>
  );
}

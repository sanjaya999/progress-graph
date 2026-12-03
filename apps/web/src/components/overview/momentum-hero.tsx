'use client';

import type { AnalyticsRange, GhostComparison, MomentumPoint } from '@progress-graph/core';
import Link from 'next/link';
import { memo, useCallback, useMemo, useState, useSyncExternalStore } from 'react';
import type { ReactNode } from 'react';
import {
  Area, Bar, CartesianGrid, Cell, ComposedChart, Line, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis,
} from 'recharts';
import { AXIS_TICK, DeltaPill, toneColor, TooltipCard } from '@/components/analytics/chart-parts';
import { CADENCE_OPTIONS, RANGE_OPTIONS, useAnalytics } from '@/components/analytics/use-analytics';
import type { CadenceFilter } from '@/components/analytics/use-analytics';
import { ColorDot, StreakBadge } from '@/components/collections/collection-parts';
import { ALL_COLLECTIONS, CollectionPills } from '@/components/collections/collection-pills';
import { ghostHint, ghostRows, leadText, momentumScale, periodScore } from '@/components/overview/ghost-rows';
import type { GhostRow } from '@/components/overview/ghost-rows';
import { ErrorNotice, PillGroup, Segmented, Skeleton } from '@/components/ui/controls';
import { cn } from '@/lib/cn';
import { errorMessage } from '@/lib/api-client';
import type { CollectionWithSummary } from '@/lib/api-client';
import { deltaStatus, formatNumber, formatPercent, formatSigned, formatWeekdayDate, scoreTone } from '@/lib/format';

export type ChartMode = 'momentum' | 'score';

export const CHART_MODE_OPTIONS: Array<{ value: ChartMode; label: string }> = [
  { value: 'momentum', label: 'Momentum' },
  { value: 'score', label: 'Period score' },
];

const MARGIN = { top: 8, right: 4, bottom: 0, left: -12 };
const SCORE_DOMAIN: [number, number] = [0, 100];
const SCORE_TICKS = [0, 50, 80, 100];
const BASELINE_LABEL = { value: '100', position: 'insideTopRight', fill: 'var(--pg-ink-2)', fontSize: 11 } as const;
const LINE_CURSOR = { stroke: 'var(--pg-line-strong)', strokeWidth: 1 };
const BAR_CURSOR = { fill: 'var(--pg-subtle)' };
const ACTIVE_DOT = { r: 5, fill: 'var(--pg-ink)', stroke: 'var(--pg-canvas)', strokeWidth: 2 };
const GHOST_DOT = { r: 3, fill: 'var(--pg-canvas)', stroke: 'var(--pg-ink-3)', strokeWidth: 1.5 };
const BAR_RADIUS: [number, number, number, number] = [4, 4, 0, 0];
const EMPTY_POINTS: MomentumPoint[] = [];
const percentTick = (value: number) => `${value}%`;

const GHOST_KEY = 'pg.chartGhost';
const ghostListeners = new Set<() => void>();
/** Survives a blocked localStorage for the rest of the session. */
let ghostMemory: boolean | null = null;

function readGhost(): boolean {
  try {
    const stored = localStorage.getItem(GHOST_KEY);
    if (stored !== null) return stored !== 'false';
  } catch {
    // Blocked storage: fall back to this session's choice.
  }
  return ghostMemory ?? true;
}

function subscribeGhost(listener: () => void) {
  // Another tab changed or cleared the choice: its storage now wins over this tab's memory.
  const onStorage = (event: StorageEvent) => {
    if (event.key !== GHOST_KEY && event.key !== null) return;
    ghostMemory = null;
    listener();
  };
  ghostListeners.add(listener);
  window.addEventListener('storage', onStorage);
  return () => {
    ghostListeners.delete(listener);
    window.removeEventListener('storage', onStorage);
  };
}

/** Whether charts draw the ghost. Shared by every chart and toggle on the page; on by default. */
export function useGhostPreference(): [boolean, (on: boolean) => void] {
  const on = useSyncExternalStore(subscribeGhost, readGhost, () => true);
  const set = useCallback((next: boolean) => {
    ghostMemory = next;
    try {
      localStorage.setItem(GHOST_KEY, String(next));
    } catch {
      // Private mode or a full quota: the in-memory value holds for this session.
      // Drop any older stored value, so readGhost falls through to memory.
      try {
        localStorage.removeItem(GHOST_KEY);
      } catch {
        // Storage is blocked outright; readGhost already falls back to memory.
      }
    }
    ghostListeners.forEach((listener) => listener());
  }, []);
  return [on, set];
}

function DashSwatch() {
  return (
    <svg width="14" height="14" viewBox="0 0 14 14" aria-hidden className="shrink-0">
      <line x1="0" x2="14" y1="7" y2="7" stroke="currentColor" strokeWidth="1.5" strokeDasharray="3.2 2.2" />
    </svg>
  );
}

/** Toggles the ghost. Stays in place, faded, while the range has no ghost. */
export function GhostToggle({ ghost, rangeLabel }: { ghost?: GhostComparison; rangeLabel: string }) {
  const [on, setOn] = useGhostPreference();
  const available = ghost?.available === true;
  // Drawn off while disabled; the stored choice survives for the next range with a ghost.
  const filled = on && available;
  return (
    <button
      type="button"
      aria-pressed={filled}
      disabled={!available}
      title={ghostHint(ghost, rangeLabel) ?? (on ? 'Hide the previous period' : 'Race the previous period')}
      onClick={() => setOn(!on)}
      className={cn(
        'inline-flex h-8 shrink-0 items-center gap-1.5 rounded-full border px-3 text-[13px] font-semibold transition-[background-color,border-color,color,transform,opacity] duration-150 active:scale-[0.97] disabled:cursor-not-allowed disabled:opacity-40 disabled:active:scale-100',
        filled ? 'border-primary bg-primary text-primary-ink' : 'border-line bg-surface text-ink shadow-pill hover:border-line-strong',
      )}
    >
      <DashSwatch />
      Ghost
    </button>
  );
}

function LeadValue({ lead, digits, unit }: { lead: number; digits: number; unit?: string }) {
  const { tone, text } = leadText(lead, digits, unit);
  return <span className={cn('font-semibold', tone === 'done' ? 'text-done' : tone === 'miss' ? 'text-miss' : 'text-ink')}>{text}</span>;
}

/**
 * "Ghost 99.5 · +4.5 ahead", or why there is no ghost. Always one line tall,
 * so the ghost arriving or leaving never moves the chart.
 */
export function GhostReadout({ ghost, mode, rangeLabel, className }: {
  ghost?: GhostComparison;
  mode: ChartMode;
  rangeLabel: string;
  className?: string;
}) {
  const [on] = useGhostPreference();
  let content: ReactNode = null;
  if (on && ghost?.available) {
    const { ghostIndex, lead, ghostScore, scoreLead } = ghost.summary;
    if (mode === 'momentum') {
      content = <>Ghost {formatNumber(ghostIndex, 1)} · <LeadValue lead={lead} digits={1} /></>;
    } else if (ghostScore !== null && scoreLead !== null) {
      content = <>Ghost {formatNumber(ghostScore)}% · <LeadValue lead={scoreLead} digits={0} unit=" pts" /></>;
    }
  } else if (on) {
    content = ghostHint(ghost, rangeLabel);
  }
  return (
    <p className={cn('num h-5 truncate text-[13px] leading-5 text-ink-2', className)} aria-live="polite">
      {content}
    </p>
  );
}

function MomentumTooltip({ active, payload, mode, showGhost }: {
  active?: boolean;
  payload?: ReadonlyArray<{ payload?: unknown }>;
  mode: ChartMode;
  showGhost: boolean;
}) {
  const row = active ? (payload?.[0]?.payload as GhostRow | undefined) : undefined;
  if (!row) return null;
  const ghostValue = mode === 'momentum' ? row.ghostIndex : row.ghostCompletionRate;
  const lead = mode === 'momentum' ? row.lead : row.scoreLead;
  const racing = showGhost && ghostValue !== null && row.ghostLabel !== null;
  const ghostRowsShown = racing
    ? [
      {
        label: 'Ghost',
        value: mode === 'momentum' ? formatNumber(ghostValue, 1) : formatPercent(ghostValue),
        swatch: 'var(--pg-ink-3)',
      },
      ...(lead === null ? [] : [{
        label: 'Lead',
        value: <LeadValue lead={lead} digits={mode === 'momentum' ? 1 : 0} unit={mode === 'momentum' ? '' : ' pts'} />,
      }]),
    ]
    : [];
  return (
    <TooltipCard
      title={racing ? `${row.label} vs ${row.ghostLabel}` : row.label}
      rows={[
        { label: 'Index', value: formatNumber(row.index, 1) },
        ...(mode === 'momentum' ? ghostRowsShown : []),
        {
          label: 'Delta',
          value: formatSigned(row.delta),
          valueClass: row.delta > 0 ? 'text-done' : row.delta < 0 ? 'text-miss' : undefined,
        },
        { label: 'Completion', value: formatPercent(row.completionRate) },
        ...(mode === 'score' ? ghostRowsShown : []),
      ]}
      footer={
        <span className="num flex gap-3 text-xs">
          <span><span className="text-done">✓</span> {row.doneCount}</span>
          <span><span className="text-semi">◐</span> {row.semiDoneCount}</span>
          <span><span className="text-miss">✕</span> {row.notDoneCount}</span>
          {row.pendingCount ? <span>· {row.pendingCount} pending</span> : null}
        </span>
      }
    />
  );
}

/**
 * A 2px ghost score tick, a little wider than the bar it sits over. Bars fill
 * 82% of their slot (barCategoryGap 18%), so the overhang stays within the
 * 11%-of-bar gap on each side and dense 90D ticks never touch.
 */
function GhostTick({ x, y, width, payload, visible }: {
  x?: number;
  y?: number;
  width?: number;
  payload?: GhostRow;
  visible: boolean;
}) {
  if (!visible || payload?.ghostCompletionRate == null || x === undefined || y === undefined || width === undefined) return <g />;
  const overhang = Math.min(2, width * 0.1);
  return <line x1={x - overhang} x2={x + width + overhang} y1={y} y2={y} stroke="var(--pg-ink-3)" strokeWidth={2} />;
}

/** Momentum (area, 100 baseline) or weighted period score (threshold-colored bars), each raced by its ghost. */
export const MomentumChart = memo(function MomentumChart({
  points, ghost, mode, isLoading, error, onRetry, emptyText = 'Add a goal and check in to start your graph.', className,
}: {
  points: MomentumPoint[];
  /** The previous window. Missing from payloads cached before 1.2. */
  ghost?: GhostComparison;
  mode: ChartMode;
  isLoading: boolean;
  error?: Error;
  onRetry?: () => void;
  emptyText?: string;
  className?: string;
}) {
  const [ghostOn] = useGhostPreference();
  const hasGhost = ghost?.available === true;
  const showGhost = ghostOn && hasGhost;
  const rows = useMemo(() => ghostRows(points, ghost), [points, ghost]);
  const scale = useMemo(() => momentumScale(rows), [rows]);
  const scoredPoints = points.filter((point) => point.completionRate !== null).length;
  const tooltip = <MomentumTooltip mode={mode} showGhost={showGhost} />;

  return (
    <div
      className={cn(className ?? 'relative h-[260px] md:h-[300px]', 'touch-pan-y')}
      aria-busy={isLoading}
    >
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
              <ComposedChart data={rows} margin={MARGIN}>
                <CartesianGrid vertical={false} stroke="var(--pg-grid)" />
                <XAxis dataKey="label" tick={AXIS_TICK} tickLine={false} axisLine={false} minTickGap={28} tickMargin={10} />
                <YAxis domain={scale.domain} ticks={scale.ticks} tick={AXIS_TICK} tickLine={false} axisLine={false} width={44} />
                <ReferenceLine y={100} stroke="var(--pg-ink-3)" strokeDasharray="4 4" label={BASELINE_LABEL} />
                <Tooltip cursor={LINE_CURSOR} content={tooltip} animationDuration={0} isAnimationActive={false} />
                <Area
                  type="linear"
                  dataKey="index"
                  stroke="var(--pg-ink)"
                  strokeWidth={2}
                  fill="var(--pg-chart-area)"
                  fillOpacity={1}
                  dot={false}
                  activeDot={ACTIVE_DOT}
                  isAnimationActive={false}
                />
                {hasGhost ? (
                  <Line
                    dataKey="ghostIndex"
                    type="linear"
                    stroke="var(--pg-ink-3)"
                    strokeWidth={1.5}
                    strokeDasharray="4 3"
                    strokeLinecap="round"
                    strokeOpacity={showGhost ? 1 : 0}
                    className="[&_path]:transition-[stroke-opacity] [&_path]:duration-200"
                    connectNulls={false}
                    dot={false}
                    activeDot={showGhost ? GHOST_DOT : false}
                    isAnimationActive={false}
                  />
                ) : null}
              </ComposedChart>
            ) : (
              <ComposedChart data={rows} margin={MARGIN} barCategoryGap="18%">
                <CartesianGrid vertical={false} stroke="var(--pg-grid)" />
                <XAxis dataKey="label" tick={AXIS_TICK} tickLine={false} axisLine={false} minTickGap={28} tickMargin={10} />
                {/* Same categories, hidden: the ghost ticks get their own band that sits exactly over each bar. */}
                <XAxis xAxisId="ghost" dataKey="label" hide />
                <YAxis
                  domain={SCORE_DOMAIN}
                  ticks={SCORE_TICKS}
                  tick={AXIS_TICK}
                  tickLine={false}
                  axisLine={false}
                  width={44}
                  tickFormatter={percentTick}
                />
                <ReferenceLine y={80} stroke="var(--pg-ink-3)" strokeDasharray="4 4" />
                {/* Unscored periods have a null rate; keep their tooltip instead of dropping it. */}
                <Tooltip cursor={BAR_CURSOR} content={tooltip} filterNull={false} animationDuration={0} isAnimationActive={false} />
                <Bar dataKey="completionRate" radius={BAR_RADIUS} maxBarSize={28} isAnimationActive={false}>
                  {rows.map((row) => (
                    <Cell key={row.periodKey} fill={toneColor(scoreTone(row.completionRate))} />
                  ))}
                </Bar>
                {hasGhost ? (
                  <Bar
                    xAxisId="ghost"
                    dataKey="ghostCompletionRate"
                    maxBarSize={28}
                    isAnimationActive={false}
                    shape={<GhostTick visible={showGhost} />}
                    activeBar={false}
                  />
                ) : null}
              </ComposedChart>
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
});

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

/** "84%" with a smaller percent sign, or "—" when nothing was scored. */
export function PeriodScoreFigure({ score, percentClass }: { score: number | null; percentClass: string }) {
  if (score === null) return <>—</>;
  return (
    <>
      {formatNumber(score, 0)}
      <span className={percentClass}>%</span>
    </>
  );
}

export function rangeLabelOf(range: AnalyticsRange): string {
  return RANGE_OPTIONS.find((option) => option.value === range)?.label ?? range;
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
  const { data, error, isLoading, isRefreshing, isPlaceholder, reload } = useAnalytics(range, cadence, today, selected?.id);

  const summary = data?.summary;
  const points = data?.points ?? EMPTY_POINTS;
  // A kept-previous payload's ghost belongs to the old range; race nothing until the new one lands.
  const ghost = isPlaceholder ? undefined : data?.ghost;
  const rangeLabel = rangeLabelOf(range);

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
                <PeriodScoreFigure score={periodScore(summary, points)} percentClass="ml-0.5 text-[28px] font-semibold text-ink-2" />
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
      <GhostReadout className="mt-2" ghost={ghost} mode={mode} rangeLabel={rangeLabel} />
      <p className="mt-1 text-[13px] text-ink-2">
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
        <div className="flex min-w-0 items-center gap-2">
          <PillGroup<AnalyticsRange> label="Timeframe" size="sm" value={range} onChange={setRange} options={RANGE_OPTIONS} />
          <GhostToggle ghost={ghost} rangeLabel={rangeLabel} />
        </div>
        <PillGroup<CadenceFilter> label="Cadence" size="sm" value={cadence} onChange={setCadence} options={CADENCE_OPTIONS} />
      </div>

      <MomentumChart
        className="relative mt-4 h-[260px] md:h-[300px]"
        points={points}
        ghost={ghost}
        mode={mode}
        isLoading={isLoading}
        error={error}
        onRetry={reload}
        emptyText={selected ? 'Add goals to this collection and check in to start its graph.' : undefined}
      />
      {isRefreshing ? <span className="sr-only" aria-live="polite">Updating graph</span> : null}
      <ScoreLegend hidden={mode !== 'score'} />
    </section>
  );
}

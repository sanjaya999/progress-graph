'use client';

import { parseDateKey } from '@progress-graph/core';
import type { CollectionSummary, HeatmapCell, OutcomeDistribution, WeekdayPatternPoint } from '@progress-graph/core';
import Link from 'next/link';
import { useMemo, useRef, useState } from 'react';
import type { FocusEvent, MouseEvent, ReactNode } from 'react';
import { Bar, BarChart, CartesianGrid, Cell, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { ColorDot } from '@/components/collections/collection-parts';
import { cn } from '@/lib/cn';
import { formatLongDate, formatNumber, formatPercent, formatSigned, scoreTone } from '@/lib/format';
import { AXIS_TICK, toneColor, TooltipCard } from './chart-parts';

/* ------------------------------------------------------------------ */
/* 90-day consistency heatmap                                           */
/* ------------------------------------------------------------------ */

const LEVEL_FILL = ['var(--pg-track)', 'color-mix(in srgb, var(--pg-done) 24%, transparent)', 'color-mix(in srgb, var(--pg-done) 48%, transparent)', 'color-mix(in srgb, var(--pg-done) 74%, transparent)', 'var(--pg-done)'];
const ROW_LABELS = ['Mon', '', 'Wed', '', 'Fri', '', 'Sun'];

function cellFill(cell: HeatmapCell) {
  // A scored day at 0% is a real miss, not an empty day.
  if (cell.completionRate === 0) return 'var(--pg-miss-soft)';
  return LEVEL_FILL[cell.level];
}

export function ConsistencyHeatmap({ cells }: { cells: HeatmapCell[] }) {
  const [hover, setHover] = useState<{ cell: HeatmapCell; x: number; y: number } | null>(null);
  const outerRef = useRef<HTMLDivElement>(null);

  function show(cell: HeatmapCell, event: MouseEvent<HTMLElement> | FocusEvent<HTMLElement>) {
    const outer = outerRef.current?.getBoundingClientRect();
    if (!outer) return;
    const rect = event.currentTarget.getBoundingClientRect();
    const x = Math.min(Math.max(rect.left - outer.left + rect.width / 2, 92), Math.max(92, outer.width - 92));
    setHover({ cell, x, y: rect.top - outer.top });
  }

  // Monday-first columns: pad the first week so rows line up with weekdays.
  const slots = useMemo(() => {
    if (!cells.length) return [];
    const lead = (parseDateKey(cells[0].dateKey).getDay() + 6) % 7;
    return [...Array.from({ length: lead }, () => null), ...cells];
  }, [cells]);
  const weeks = Math.ceil(slots.length / 7);
  const scored = cells.filter((cell) => cell.completionRate !== null).length;

  return (
    <div>
      <div ref={outerRef} className="relative" onMouseLeave={() => setHover(null)}>
        <div className="no-scrollbar flex gap-2 overflow-x-auto">
          <div className="grid shrink-0 grid-rows-7 gap-[3px] pr-1 text-[10px] leading-none text-ink-2 md:gap-1">
            {ROW_LABELS.map((label, index) => (
              <span key={index} className="flex h-3.5 items-center md:h-4">{label}</span>
            ))}
          </div>
          <div
            role="grid"
            aria-label={`Daily completion for the last ${cells.length} days`}
            className="grid grid-flow-col grid-rows-7 gap-[3px] md:gap-1"
            style={{ gridTemplateColumns: `repeat(${weeks}, auto)` }}
          >
            {slots.map((cell, index) => cell ? (
              <button
                key={cell.dateKey}
                type="button"
                role="gridcell"
                aria-label={`${formatLongDate(cell.dateKey)}: ${cell.completionRate === null ? 'nothing scored' : `${formatPercent(cell.completionRate)} complete, ${cell.doneCount} done, ${cell.semiDoneCount} semi, ${cell.notDoneCount} missed`}`}
                onMouseEnter={(event) => show(cell, event)}
                onFocus={(event) => show(cell, event)}
                onBlur={() => setHover(null)}
                className="size-3.5 rounded-[3px] outline-offset-1 transition-transform duration-100 hover:scale-125 md:size-4"
                style={{ background: cellFill(cell) }}
              />
            ) : <span key={`pad-${index}`} className="size-3.5 md:size-4" aria-hidden />)}
          </div>
        </div>
        {hover ? (
          <div
            className="pointer-events-none absolute z-10 -translate-x-1/2 -translate-y-full"
            style={{ left: hover.x, top: hover.y - 6 }}
          >
            <TooltipCard
              title={formatLongDate(hover.cell.dateKey)}
              rows={[{ label: 'Completion', value: formatPercent(hover.cell.completionRate) }]}
              footer={hover.cell.completionRate === null ? <span className="text-xs">Nothing scored</span> : (
                <span className="num flex gap-3 text-xs">
                  <span><span className="text-done">✓</span> {hover.cell.doneCount}</span>
                  <span><span className="text-semi">◐</span> {hover.cell.semiDoneCount}</span>
                  <span><span className="text-miss">✕</span> {hover.cell.notDoneCount}</span>
                </span>
              )}
            />
          </div>
        ) : null}
      </div>
      <div className="mt-3 flex flex-wrap items-center justify-between gap-3 text-xs text-ink-2">
        <span className="num">{scored} of {cells.length} days scored</span>
        <span className="flex items-center gap-1.5" aria-hidden>
          Less
          {LEVEL_FILL.map((fill, index) => <span key={index} className="size-3 rounded-[3px]" style={{ background: fill }} />)}
          More
        </span>
      </div>
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Day-of-week pattern                                                  */
/* ------------------------------------------------------------------ */

export function WeekdayPatternChart({ data, height = 'h-[220px]' }: { data: WeekdayPatternPoint[]; height?: string }) {
  const sampled = data.filter((point) => point.sampleDays > 0);
  if (sampled.length === 0) {
    return <EmptyChart className={height}>Check in on a few days to see your weekly rhythm.</EmptyChart>;
  }
  const best = sampled.reduce((top, point) => ((point.avgCompletionRate ?? 0) > (top.avgCompletionRate ?? 0) ? point : top));
  const worst = sampled.reduce((low, point) => ((point.avgCompletionRate ?? 0) < (low.avgCompletionRate ?? 0) ? point : low));
  const points = data.map((point) => ({ ...point, value: point.avgCompletionRate ?? 0 }));

  return (
    <div>
      <div className={height}>
        <ResponsiveContainer width="100%" height="100%">
          <BarChart data={points} margin={{ top: 8, right: 4, bottom: 0, left: -12 }} barCategoryGap="22%">
            <CartesianGrid vertical={false} stroke="var(--pg-grid)" />
            <XAxis dataKey="label" tick={AXIS_TICK} tickLine={false} axisLine={false} tickMargin={10} />
            <YAxis domain={[0, 100]} ticks={[0, 50, 80, 100]} tick={AXIS_TICK} tickLine={false} axisLine={false} width={44} tickFormatter={(value: number) => `${value}%`} />
            <ReferenceLine y={80} stroke="var(--pg-ink-3)" strokeDasharray="4 4" />
            <Tooltip
              cursor={{ fill: 'var(--pg-subtle)' }}
              content={({ active, payload }) => {
                const point = active ? (payload?.[0]?.payload as (typeof points)[number] | undefined) : undefined;
                if (!point) return null;
                return (
                  <TooltipCard
                    title={point.label}
                    rows={[
                      { label: 'Avg completion', value: formatPercent(point.avgCompletionRate) },
                      { label: 'Net momentum', value: formatSigned(point.netDelta, 0), valueClass: point.netDelta > 0 ? 'text-done' : point.netDelta < 0 ? 'text-miss' : undefined },
                      { label: 'Days sampled', value: point.sampleDays },
                    ]}
                  />
                );
              }}
            />
            <Bar dataKey="value" radius={[4, 4, 0, 0]} maxBarSize={40} animationDuration={500}>
              {points.map((point) => (
                <Cell key={point.weekday} fill={point.sampleDays ? toneColor(scoreTone(point.avgCompletionRate)) : 'var(--pg-track)'} />
              ))}
            </Bar>
          </BarChart>
        </ResponsiveContainer>
      </div>
      <p className="num mt-3 text-[13px] text-ink-2">
        Strongest <span className="font-semibold text-ink">{best.label}</span> ({formatPercent(best.avgCompletionRate)})
        {best.weekday !== worst.weekday ? <> · weakest <span className="font-semibold text-ink">{worst.label}</span> ({formatPercent(worst.avgCompletionRate)})</> : null}
      </p>
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Weighted outcome breakdown                                           */
/* ------------------------------------------------------------------ */

const OUTCOMES = [
  { key: 'done', label: 'Done', bar: 'bg-done', text: 'text-done' },
  { key: 'semiDone', label: 'Semi', bar: 'bg-semi', text: 'text-semi' },
  { key: 'notDone', label: 'Miss', bar: 'bg-miss', text: 'text-miss' },
] as const;

export function OutcomeBreakdown({ data, compact = false }: { data: OutcomeDistribution; compact?: boolean }) {
  const total = data.doneCount + data.semiDoneCount + data.notDoneCount;
  if (total === 0) return <EmptyChart className="h-24">No check-ins scored in this range.</EmptyChart>;
  return (
    <div>
      <div className="flex h-3 w-full gap-[3px] overflow-hidden rounded-full" role="img" aria-label={`Done ${formatPercent(data.donePercent)}, Semi ${formatPercent(data.semiDonePercent)}, Miss ${formatPercent(data.notDonePercent)} of weighted check-ins`}>
        {OUTCOMES.map((outcome) => {
          const percent = data[`${outcome.key}Percent`];
          return percent > 0 ? (
            <span key={outcome.key} className={cn('h-full first:rounded-l-full last:rounded-r-full transition-[width] duration-500', outcome.bar)} style={{ width: `${percent}%` }} />
          ) : null;
        })}
      </div>
      <dl className={cn('mt-4 grid grid-cols-3', compact ? 'gap-3' : 'gap-6')}>
        {OUTCOMES.map((outcome) => (
          <div key={outcome.key} className="min-w-0">
            <dt className="flex items-center gap-1.5 text-[13px] font-medium text-ink-2">
              <span className={cn('size-2 rounded-full', outcome.bar)} aria-hidden />{outcome.label}
            </dt>
            <dd className={cn('num mt-1 font-bold leading-none tracking-[-0.02em]', compact ? 'text-[20px]' : 'text-[26px]')}>
              {formatNumber(data[`${outcome.key}Percent`])}<span className="text-[13px] font-semibold text-ink-2">%</span>
            </dd>
            <dd className="num mt-1 text-xs text-ink-2">
              {data[`${outcome.key}Count`]} check-in{data[`${outcome.key}Count`] === 1 ? '' : 's'} · W{formatNumber(data[`${outcome.key}Weight`], 0)}
            </dd>
          </div>
        ))}
      </dl>
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Collection comparison (diverging net delta)                          */
/* ------------------------------------------------------------------ */

export function CollectionComparison({ summaries }: { summaries: CollectionSummary[] }) {
  if (summaries.length === 0) {
    return <EmptyChart className="h-28">Create a collection to compare where momentum comes from.</EmptyChart>;
  }
  const sorted = [...summaries].sort((a, b) => b.netDelta - a.netDelta);
  const maxAbs = Math.max(1, ...sorted.map((summary) => Math.abs(summary.netDelta)));

  return (
    <div>
      <div className="hidden grid-cols-[minmax(0,180px)_minmax(0,1fr)_64px_56px] gap-4 pb-2 text-xs font-medium text-ink-2 sm:grid">
        <span>Collection</span>
        <span className="text-center">Net momentum</span>
        <span className="text-right">Delta</span>
        <span className="text-right">Avg</span>
      </div>
      <ul className="divide-y divide-line border-y border-line">
        {sorted.map((summary) => {
          const width = (Math.abs(summary.netDelta) / maxAbs) * 50;
          const positive = summary.netDelta >= 0;
          return (
            <li key={summary.id}>
              <Link
                href={`/collections/${encodeURIComponent(summary.id)}`}
                className="-mx-2 grid grid-cols-[minmax(0,1fr)_64px] items-center gap-x-4 gap-y-2 rounded-lg px-2 py-3 transition-colors hover:bg-hover sm:grid-cols-[minmax(0,180px)_minmax(0,1fr)_64px_56px]"
              >
                <span className="flex min-w-0 items-center gap-2 text-[15px] font-semibold">
                  <ColorDot color={summary.color} />
                  <span className="truncate">{summary.name}</span>
                </span>
                <span className="relative order-last col-span-2 h-2 rounded-full bg-subtle sm:order-none sm:col-span-1" aria-hidden>
                  <span className="absolute inset-y-[-3px] left-1/2 w-px bg-line-strong" />
                  <span
                    className={cn('absolute inset-y-0 rounded-full transition-[width] duration-500', positive ? 'left-1/2 bg-done' : 'right-1/2 bg-miss')}
                    style={{ width: `${width}%` }}
                  />
                </span>
                <span className={cn('num text-right text-sm font-semibold', summary.netDelta > 0 ? 'text-done' : summary.netDelta < 0 ? 'text-miss' : 'text-ink-2')}>
                  {formatSigned(summary.netDelta)}
                </span>
                <span className="num hidden text-right text-sm text-ink-2 sm:block">{formatNumber(summary.avgCompletionRate)}%</span>
              </Link>
            </li>
          );
        })}
      </ul>
      <p className="mt-3 text-[13px] text-ink-2">Green climbs the overall graph; red drags it down.</p>
    </div>
  );
}

export function EmptyChart({ children, className }: { children: ReactNode; className?: string }) {
  return (
    <div className={cn('flex items-center justify-center rounded-2xl border border-dashed border-line px-6 text-center text-sm text-ink-2', className)}>
      {children}
    </div>
  );
}

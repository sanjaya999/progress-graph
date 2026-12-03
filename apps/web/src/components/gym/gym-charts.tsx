'use client';

import { displayWeight } from '@progress-graph/core';
import type { LoggedExerciseSummary, MuscleDistributionPoint, WeeklyVolumePoint, WeightUnit } from '@progress-graph/core';
import type { ReactNode } from 'react';
import {
  Bar, BarChart, CartesianGrid, Cell, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis,
} from 'recharts';
import { AXIS_TICK, TooltipCard } from '@/components/analytics/chart-parts';
import { EmptyChart } from '@/components/analytics/multi-angle';
import { EquipmentIcon, MUSCLE_LABEL } from '@/components/EquipmentIcon';
import { Skeleton } from '@/components/ui/controls';
import type { GymAnalyticsResponse, GymRange } from '@/lib/api-client';
import { cn } from '@/lib/cn';
import { formatAmount, formatNumber, formatShortDate } from '@/lib/format';
import { volumeValue, weightText, weightValue } from './use-gym';

export const GYM_RANGE_OPTIONS: Array<{ value: GymRange; label: string }> = [
  { value: '30d', label: '30D' },
  { value: '90d', label: '90D' },
  { value: 'all', label: 'All' },
];

/* ------------------------------------------------------------------ */
/* Machine selector                                                     */
/* ------------------------------------------------------------------ */

export function MachineSelector({
  logged, value, onChange,
}: {
  logged: LoggedExerciseSummary[];
  value: string | null;
  onChange: (exerciseId: string) => void;
}) {
  return (
    <div role="radiogroup" aria-label="Machine" className="no-scrollbar -mx-1 flex gap-2 overflow-x-auto px-1 py-1">
      {logged.map((exercise) => {
        const selected = exercise.exerciseId === value;
        return (
          <button
            key={exercise.exerciseId}
            type="button"
            role="radio"
            aria-checked={selected}
            onClick={() => onChange(exercise.exerciseId)}
            className={cn(
              'inline-flex h-10 shrink-0 items-center gap-2 rounded-full border pl-2.5 pr-4 text-[13px] font-semibold transition-[background-color,border-color,color,transform] duration-150 active:scale-[0.97]',
              selected ? 'border-primary bg-primary text-primary-ink' : 'border-line bg-surface text-ink shadow-pill hover:border-line-strong',
            )}
          >
            <EquipmentIcon equipment={exercise.equipment} size={20} />
            <span className="max-w-[200px] truncate">{exercise.exerciseName}</span>
          </button>
        );
      })}
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Strength progression                                                 */
/* ------------------------------------------------------------------ */

function PrStat({ label, children, footer }: { label: string; children: ReactNode; footer?: ReactNode }) {
  return (
    <div className="min-w-0 py-4 md:px-5 md:first:pl-0 md:last:pr-0">
      <p className="text-[13px] font-medium text-ink-2">{label}</p>
      <p className="mt-1 flex items-baseline gap-1">{children}</p>
      {footer ? <p className="mt-1 truncate text-xs text-ink-2">{footer}</p> : null}
    </div>
  );
}

const statValue = 'num text-[24px] font-bold leading-none tracking-[-0.03em]';

export function StrengthProgression({
  progress, unit, isLoading,
}: {
  progress: GymAnalyticsResponse['exerciseProgress'];
  unit: WeightUnit;
  isLoading: boolean;
}) {
  let runningBest = 0;
  const points = (progress?.points ?? []).map((point) => {
    const pr = point.estimated1RMKg > runningBest + 0.001;
    runningBest = Math.max(runningBest, point.estimated1RMKg);
    return {
      ...point,
      label: formatShortDate(point.dateKey),
      e1rm: displayWeight(point.estimated1RMKg, unit),
      top: displayWeight(point.topWeightKg, unit),
      pr,
    };
  });
  const records = progress?.personalRecords;
  const values = points.flatMap((point) => [point.e1rm, point.top]);
  const low = values.length ? Math.min(...values) : 0;
  const high = values.length ? Math.max(...values) : 0;
  const pad = Math.max(unit === 'lb' ? 5 : 2.5, (high - low) * 0.15);

  return (
    <div>
      <div className="relative h-[240px] md:h-[280px]">
        {isLoading && !progress ? <Skeleton className="h-full rounded-2xl" /> : points.length === 0 ? (
          <EmptyChart className="h-full">No working sets for this machine in this range.</EmptyChart>
        ) : (
          <ResponsiveContainer width="100%" height="100%">
            <LineChart data={points} margin={{ top: 12, right: 8, bottom: 0, left: -4 }}>
              <CartesianGrid vertical={false} stroke="var(--pg-grid)" />
              <XAxis dataKey="label" tick={AXIS_TICK} tickLine={false} axisLine={false} minTickGap={24} tickMargin={10} />
              <YAxis
                domain={[Math.max(0, Math.floor(low - pad)), Math.ceil(high + pad)]}
                tick={AXIS_TICK}
                tickLine={false}
                axisLine={false}
                width={48}
                tickFormatter={(value: number) => formatAmount(value, 0)}
              />
              <Tooltip
                cursor={{ stroke: 'var(--pg-line-strong)' }}
                content={({ active, payload }) => {
                  const point = active ? (payload?.[0]?.payload as (typeof points)[number] | undefined) : undefined;
                  if (!point) return null;
                  return (
                    <TooltipCard
                      title={<span className="flex items-center gap-2">{point.label}{point.pr ? <span className="rounded-full bg-done px-1.5 text-[11px] font-bold text-white">PR</span> : null}</span>}
                      rows={[
                        { label: 'Est. 1RM', value: weightText(point.estimated1RMKg, unit), swatch: 'var(--pg-ink)' },
                        { label: 'Top set', value: `${weightText(point.topWeightKg, unit)} × ${point.bestReps}`, swatch: 'var(--pg-ink-3)' },
                        { label: 'Volume', value: `${volumeValue(point.totalVolumeKg, unit)} ${unit}` },
                        { label: 'Working sets', value: point.setCount },
                      ]}
                    />
                  );
                }}
              />
              <Line
                type="monotone"
                dataKey="top"
                name="Top set"
                stroke="var(--pg-ink-3)"
                strokeWidth={1.5}
                strokeDasharray="4 4"
                dot={false}
                activeDot={{ r: 4, fill: 'var(--pg-ink-3)', stroke: 'var(--pg-canvas)', strokeWidth: 2 }}
                animationDuration={500}
              />
              <Line
                type="monotone"
                dataKey="e1rm"
                name="Estimated 1RM"
                stroke="var(--pg-ink)"
                strokeWidth={2.25}
                animationDuration={500}
                dot={(props: { cx?: number; cy?: number; index?: number; payload?: { pr: boolean; dateKey: string } }) => {
                  const { cx, cy, payload, index } = props;
                  if (cx === undefined || cy === undefined || !payload) return <g key={`dot-${index}`} />;
                  return payload.pr ? (
                    <circle key={`dot-${payload.dateKey}`} cx={cx} cy={cy} r={4.5} fill="var(--pg-done)" stroke="var(--pg-canvas)" strokeWidth={2} />
                  ) : (
                    <circle key={`dot-${payload.dateKey}`} cx={cx} cy={cy} r={2.5} fill="var(--pg-ink)" />
                  );
                }}
                activeDot={{ r: 5, fill: 'var(--pg-ink)', stroke: 'var(--pg-canvas)', strokeWidth: 2 }}
              />
            </LineChart>
          </ResponsiveContainer>
        )}
      </div>
      <ul className="mt-3 flex flex-wrap items-center gap-4 text-[13px] text-ink-2" aria-label="Legend">
        <li className="flex items-center gap-1.5"><span className="h-0.5 w-4 rounded bg-ink" aria-hidden />Estimated 1RM</li>
        <li className="flex items-center gap-1.5"><span className="h-0 w-4 border-t-[1.5px] border-dashed border-ink-3" aria-hidden />Top set</li>
        <li className="flex items-center gap-1.5"><span className="size-2 rounded-full bg-done" aria-hidden />New PR</li>
      </ul>

      <div className="mt-5 grid grid-cols-2 gap-x-5 border-y border-line md:grid-cols-4 md:gap-x-0 md:divide-x md:divide-line">
        {records ? (
          <>
            <PrStat label="Max weight"><span className={statValue}>{weightValue(records.maxWeightKg, unit)}</span><span className="text-[13px] text-ink-2">{unit}</span></PrStat>
            <PrStat label="Est. 1RM" footer="Epley, all-time best">
              <span className={cn(statValue, records.maxEstimated1RMKg > 0 && 'text-done')}>{weightValue(records.maxEstimated1RMKg, unit)}</span>
              <span className="text-[13px] text-ink-2">{unit}</span>
            </PrStat>
            <PrStat label="Best session volume">
              <span className={statValue}>{volumeValue(records.maxSessionVolumeKg, unit)}</span><span className="text-[13px] text-ink-2">{unit}</span>
            </PrStat>
            <PrStat label="Total sets" footer="Working sets, all-time"><span className={statValue}>{formatNumber(records.totalSets)}</span></PrStat>
          </>
        ) : [0, 1, 2, 3].map((index) => <div key={index} className="py-4 md:px-5"><Skeleton className="h-12" /></div>)}
      </div>
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Weekly volume & muscle distribution                                  */
/* ------------------------------------------------------------------ */

export function WeeklyVolumeChart({ data, unit }: { data: WeeklyVolumePoint[]; unit: WeightUnit }) {
  if (!data.some((week) => week.totalVolumeKg > 0)) {
    return <EmptyChart className="h-[220px]">Log a workout to see weekly volume.</EmptyChart>;
  }
  const points = data.map((week) => ({ ...week, label: formatShortDate(week.weekStartDateKey), volume: displayWeight(week.totalVolumeKg, unit) }));
  const lastIndex = points.length - 1;
  return (
    <div className="h-[220px]">
      <ResponsiveContainer width="100%" height="100%">
        <BarChart data={points} margin={{ top: 8, right: 4, bottom: 0, left: -4 }} barCategoryGap="22%">
          <CartesianGrid vertical={false} stroke="var(--pg-grid)" />
          <XAxis dataKey="label" tick={AXIS_TICK} tickLine={false} axisLine={false} minTickGap={20} tickMargin={10} />
          <YAxis
            tick={AXIS_TICK}
            tickLine={false}
            axisLine={false}
            width={48}
            tickFormatter={(value: number) => (value >= 1000 ? `${formatAmount(value / 1000)}k` : formatNumber(value))}
          />
          <Tooltip
            cursor={{ fill: 'var(--pg-subtle)' }}
            content={({ active, payload }) => {
              const point = active ? (payload?.[0]?.payload as (typeof points)[number] | undefined) : undefined;
              if (!point) return null;
              return (
                <TooltipCard
                  title={`Week of ${point.label}`}
                  rows={[
                    { label: 'Volume', value: `${volumeValue(point.totalVolumeKg, unit)} ${unit}` },
                    { label: 'Workouts', value: point.sessionCount },
                    { label: 'Working sets', value: point.totalSets },
                  ]}
                />
              );
            }}
          />
          <Bar dataKey="volume" radius={[4, 4, 0, 0]} maxBarSize={32} animationDuration={500}>
            {points.map((point, index) => (
              <Cell key={point.weekKey} fill="var(--pg-ink)" fillOpacity={index === lastIndex ? 1 : 0.32} />
            ))}
          </Bar>
        </BarChart>
      </ResponsiveContainer>
    </div>
  );
}

export function MuscleDistribution({ data, unit }: { data: MuscleDistributionPoint[]; unit: WeightUnit }) {
  if (data.length === 0) return <EmptyChart className="h-[220px]">No working sets in this range.</EmptyChart>;
  const max = Math.max(...data.map((point) => point.percent));
  return (
    <ul className="flex flex-col gap-3.5">
      {data.map((point) => (
        <li key={point.muscleGroup} className="grid grid-cols-[84px_minmax(0,1fr)_88px] items-center gap-3">
          <span className="text-[15px] font-semibold">{MUSCLE_LABEL[point.muscleGroup]}</span>
          <span className="h-2 overflow-hidden rounded-full bg-subtle" aria-hidden>
            <span className="block h-full rounded-full bg-ink transition-[width] duration-500" style={{ width: `${(point.percent / max) * 100}%` }} />
          </span>
          <span className="num text-right text-[13px]">
            <span className="font-semibold">{formatNumber(point.percent)}%</span>
            <span className="text-ink-2"> · {point.sets} sets</span>
            <span className="sr-only">, {volumeValue(point.volumeKg, unit)} {unit}</span>
          </span>
        </li>
      ))}
    </ul>
  );
}


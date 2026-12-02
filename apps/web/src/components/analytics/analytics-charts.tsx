'use client';

import type { WeightPoint } from '@progress-graph/core';
import {
  Bar, BarChart, CartesianGrid, Cell, Line, LineChart, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis,
} from 'recharts';
import type { NutritionTrendPoint } from '@/lib/api-client';
import { formatAmount, formatNumber, formatShortDate, formatSigned } from '@/lib/format';
import { AXIS_TICK, TooltipCard } from './chart-parts';

export function CalorieChart({ data }: { data: NutritionTrendPoint[] }) {
  const target = data[0]?.calorieTarget ?? 0;
  const points = data.map((point) => ({ ...point, label: formatShortDate(point.dateKey) }));
  const high = Math.max(target, ...points.map((point) => point.calories));

  return (
    <ResponsiveContainer width="100%" height="100%">
      <BarChart data={points} margin={{ top: 8, right: 4, bottom: 0, left: -8 }} barCategoryGap="20%">
        <CartesianGrid vertical={false} stroke="var(--pg-grid)" />
        <XAxis dataKey="label" tick={AXIS_TICK} tickLine={false} axisLine={false} minTickGap={24} tickMargin={10} />
        <YAxis domain={[0, Math.ceil((high * 1.1) / 100) * 100]} tick={AXIS_TICK} tickLine={false} axisLine={false} width={48} />
        <Tooltip
          cursor={{ fill: 'var(--pg-subtle)' }}
          content={({ active, payload }) => {
            const point = active ? (payload?.[0]?.payload as (typeof points)[number] | undefined) : undefined;
            if (!point) return null;
            const diff = point.calories - point.calorieTarget;
            return (
              <TooltipCard
                title={point.label}
                rows={[
                  { label: 'Eaten', value: `${formatNumber(point.calories)} kcal` },
                  { label: 'Target', value: `${formatNumber(point.calorieTarget)} kcal` },
                  { label: diff > 0 ? 'Over' : 'Under', value: `${formatNumber(Math.abs(diff))} kcal`, valueClass: diff > 0 ? 'text-miss' : undefined },
                  { label: 'Protein', value: `${formatAmount(point.protein, 0)} / ${point.proteinTarget} g` },
                ]}
              />
            );
          }}
        />
        <ReferenceLine
          y={target}
          stroke="var(--pg-ink-3)"
          strokeDasharray="4 4"
          label={{ value: 'Target', position: 'insideTopRight', fill: 'var(--pg-ink-2)', fontSize: 11 }}
        />
        <Bar dataKey="calories" radius={[4, 4, 0, 0]} maxBarSize={24}>
          {points.map((point) => (
            <Cell
              key={point.dateKey}
              fill={point.calories > point.calorieTarget ? 'var(--pg-miss)' : 'var(--pg-ink)'}
              fillOpacity={point.calories > point.calorieTarget ? 1 : 0.85}
            />
          ))}
        </Bar>
      </BarChart>
    </ResponsiveContainer>
  );
}

export function WeightChart({ data }: { data: WeightPoint[] }) {
  const points = data.map((point) => ({ ...point, label: formatShortDate(point.dateKey) }));
  const values = points.flatMap((point) => [point.weightKg, point.movingAvg7d]);
  const low = Math.min(...values);
  const high = Math.max(...values);
  const pad = Math.max(0.5, (high - low) * 0.2);

  return (
    <ResponsiveContainer width="100%" height="100%">
      <LineChart data={points} margin={{ top: 8, right: 8, bottom: 0, left: -8 }}>
        <CartesianGrid vertical={false} stroke="var(--pg-grid)" />
        <XAxis dataKey="label" tick={AXIS_TICK} tickLine={false} axisLine={false} minTickGap={24} tickMargin={10} />
        <YAxis
          domain={[Math.floor((low - pad) * 2) / 2, Math.ceil((high + pad) * 2) / 2]}
          tick={AXIS_TICK}
          tickLine={false}
          axisLine={false}
          width={48}
          tickFormatter={(value: number) => formatAmount(value)}
        />
        <Tooltip
          cursor={{ stroke: 'var(--pg-line-strong)' }}
          content={({ active, payload }) => {
            const point = active ? (payload?.[0]?.payload as (typeof points)[number] | undefined) : undefined;
            if (!point) return null;
            const gap = point.weightKg - point.movingAvg7d;
            return (
              <TooltipCard
                title={point.label}
                rows={[
                  { label: 'Weigh-in', value: `${formatAmount(point.weightKg)} kg`, swatch: 'var(--pg-ink-3)' },
                  { label: '7-day avg', value: `${formatAmount(point.movingAvg7d)} kg`, swatch: 'var(--pg-ink)' },
                  { label: 'vs avg', value: `${formatSigned(gap)} kg` },
                ]}
              />
            );
          }}
        />
        <Line
          type="monotone"
          dataKey="weightKg"
          name="Weigh-in"
          stroke="var(--pg-ink-3)"
          strokeWidth={1.5}
          dot={{ r: 3, fill: 'var(--pg-canvas)', stroke: 'var(--pg-ink-3)', strokeWidth: 1.5 }}
          activeDot={{ r: 5, fill: 'var(--pg-ink-3)', stroke: 'var(--pg-canvas)', strokeWidth: 2 }}
          connectNulls
        />
        <Line
          type="monotone"
          dataKey="movingAvg7d"
          name="7-day average"
          stroke="var(--pg-ink)"
          strokeWidth={2.25}
          dot={false}
          activeDot={{ r: 5, fill: 'var(--pg-ink)', stroke: 'var(--pg-canvas)', strokeWidth: 2 }}
        />
      </LineChart>
    </ResponsiveContainer>
  );
}

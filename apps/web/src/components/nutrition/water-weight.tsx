'use client';

import { Droplet, Scale, Undo2 } from 'lucide-react';
import { useState } from 'react';
import type { FormEvent } from 'react';
import { useToast } from '@/components/providers/toast-provider';
import { Button } from '@/components/ui/button';
import { Badge, Input, ProgressBar, SectionHeader } from '@/components/ui/controls';
import { api, errorMessage } from '@/lib/api-client';
import type { NutritionDay } from '@/lib/api-client';
import { formatAmount, formatNumber, formatShortDate, formatSigned, shiftDateKey } from '@/lib/format';
import { invalidate } from '@/lib/use-api';
import { useWeightHistory } from './use-nutrition';

const WATER_AMOUNTS = [100, 250, 500];

export function WaterWeight({
  day, dateKey, addWater, undoWater,
}: {
  day?: NutritionDay;
  dateKey: string;
  addWater: (amountMl: number) => Promise<void>;
  undoWater: (log: NutritionDay['waterLogs'][number]) => Promise<void>;
}) {
  const toast = useToast();
  const weight = useWeightHistory();
  const [customMl, setCustomMl] = useState('');
  const [kg, setKg] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const waterMl = day?.summary.waterMl ?? 0;
  const targetMl = day?.target.waterMl ?? 0;
  const lastWater = day?.waterLogs.at(-1);
  const series = weight.data?.series ?? [];
  const latest = series.at(-1);
  const weekAgo = series.find((point) => point.dateKey >= (latest ? shiftDateKey(latest.dateKey, -7) : ''));
  const trend = latest && weekAgo && weekAgo !== latest ? latest.movingAvg7d - weekAgo.movingAvg7d : null;

  function onAddCustomWater(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!day || !event.currentTarget.checkValidity()) return;
    void addWater(Number(customMl));
    setCustomMl('');
  }

  async function onWeigh(event: FormEvent) {
    event.preventDefault();
    const value = Number(kg);
    if (!kg.trim() || !Number.isFinite(value) || value <= 0 || value > 500) {
      setError('Enter a weight between 0 and 500 kg');
      return;
    }
    setError(null);
    setSaving(true);
    try {
      await api.body.logWeight(dateKey, value);
      setKg('');
      await invalidate('weight:', `nutrition:${dateKey}`, 'analytics');
      toast(`Logged ${formatAmount(value)} kg`, { tone: 'success' });
    } catch (cause) {
      toast(errorMessage(cause), { tone: 'error' });
    } finally {
      setSaving(false);
    }
  }

  return (
    <section aria-label="Water and body weight" className="grid gap-10 md:grid-cols-2 md:gap-14 xl:grid-cols-1 xl:gap-12">
      <div>
        <SectionHeader title="Water" />
        <div className="mt-4 flex items-baseline gap-2">
          <Droplet className="size-5 self-center text-ink-2" aria-hidden />
          <span className="num text-[32px] font-bold tracking-[-0.03em]">{formatNumber(waterMl)}</span>
          <span className="num text-sm text-ink-2">/ {formatNumber(targetMl)} ml</span>
          {targetMl && waterMl >= targetMl ? <Badge tone="done" className="ml-auto">Goal hit</Badge> : null}
        </div>
        <ProgressBar className="mt-3" height="h-2" value={targetMl ? (waterMl / targetMl) * 100 : 0} tone={waterMl >= targetMl && targetMl ? 'done' : 'neutral'} label="Water vs target" />
        <div className="mt-4 grid grid-cols-3 gap-2">
          {WATER_AMOUNTS.map((amount) => (
            <Button key={amount} variant="secondary" size="sm" className="num" disabled={!day} onClick={() => void addWater(amount)}>
              +{amount} ml
            </Button>
          ))}
        </div>
        <form onSubmit={onAddCustomWater} className="mt-2 flex gap-2">
          <div className="relative min-w-0 flex-1">
            <Input
              type="number"
              inputMode="numeric"
              min={1}
              max={3000}
              step={1}
              required
              placeholder="Custom"
              aria-label="Custom water in milliliters, from 1 to 3000"
              value={customMl}
              disabled={!day}
              onChange={(event) => setCustomMl(event.target.value)}
              className="num pr-10"
            />
            <span className="pointer-events-none absolute inset-y-0 right-3.5 flex items-center text-[13px] text-ink-2">ml</span>
          </div>
          <Button type="submit" variant="secondary" size="lg" disabled={!day || !customMl}>Add</Button>
        </form>
        <div className="mt-2 h-9">
          <Button
            variant="ghost"
            size="sm"
            icon={<Undo2 className="size-4" aria-hidden />}
            disabled={!lastWater}
            aria-label={lastWater ? `Undo ${formatNumber(lastWater.amountMl)} ml of water` : 'Undo water'}
            onClick={() => { if (lastWater) void undoWater(lastWater); }}
          >
            Undo
          </Button>
        </div>
      </div>

      <div>
        <SectionHeader title="Body weight" />
        <div className="mt-4 flex flex-wrap items-baseline gap-x-3 gap-y-2">
          <Scale className="size-5 self-center text-ink-2" aria-hidden />
          {latest ? (
            <>
              <span className="num text-[32px] font-bold tracking-[-0.03em]">{formatAmount(latest.weightKg)}</span>
              <span className="text-sm text-ink-2">kg · {formatShortDate(latest.dateKey)}</span>
              <Badge className="self-center">7-day avg {formatAmount(latest.movingAvg7d)} kg</Badge>
              {trend !== null ? (
                <span className="num self-center text-[13px] text-ink-2">{formatSigned(trend)} kg / wk</span>
              ) : null}
            </>
          ) : (
            <span className="text-sm text-ink-2">No readings yet. Weigh in after waking for the steadiest trend.</span>
          )}
        </div>
        <form noValidate onSubmit={onWeigh} className="mt-4 flex items-start gap-2">
          <div className="relative w-40">
            <Input
              type="number"
              inputMode="decimal"
              step="0.1"
              min={0}
              placeholder={day?.weightLog ? formatAmount(day.weightLog.weightKg) : '72.4'}
              aria-label="Morning weight in kilograms"
              value={kg}
              invalid={Boolean(error)}
              onChange={(event) => setKg(event.target.value)}
              className="num pr-10"
            />
            <span className="pointer-events-none absolute inset-y-0 right-3.5 flex items-center text-[13px] text-ink-2">kg</span>
          </div>
          <Button type="submit" size="lg" loading={saving}>{day?.weightLog ? 'Update' : 'Log weight'}</Button>
        </form>
        {/* One reserved line for the error or the logged weigh-in, so neither moves the page. */}
        <p
          role={error ? 'alert' : undefined}
          className={`num mt-2 min-h-5 text-[13px] ${error ? 'font-medium text-miss' : 'text-ink-2'}`}
        >
          {error ??
            (day?.weightLog
              ? `Logged ${formatAmount(day.weightLog.weightKg)} kg for this day. Saving again replaces it.`
              : '\u00a0')}
        </p>
      </div>
    </section>
  );
}

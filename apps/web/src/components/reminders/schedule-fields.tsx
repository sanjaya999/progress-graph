'use client';

import { useId } from 'react';
import { Field, Input } from '@/components/ui/controls';
import { cn } from '@/lib/cn';
import { WEEKDAY_SHORT } from '@/lib/format';

const ORDER = [1, 2, 3, 4, 5, 6, 0];

/** Time + weekday chips. An empty day list means every day. */
export function ScheduleFields({
  time, onTimeChange, days, onDaysChange,
}: {
  time: string;
  onTimeChange: (time: string) => void;
  days: number[];
  onDaysChange: (days: number[]) => void;
}) {
  const timeId = useId();
  const everyDay = days.length === 0 || days.length === 7;

  function toggleDay(day: number) {
    const current = everyDay ? ORDER : days;
    const next = current.includes(day) ? current.filter((item) => item !== day) : [...current, day];
    onDaysChange(next.length === 7 ? [] : next.length === 0 ? [day] : next.sort());
  }

  return (
    <div className="flex flex-col gap-4">
      <Field label="Time" htmlFor={timeId}>
        <Input
          id={timeId}
          type="time"
          required
          value={time}
          onChange={(event) => onTimeChange(event.target.value)}
          className="num w-40"
        />
      </Field>
      <div className="flex flex-col gap-1.5">
        <span className="text-[13px] font-semibold text-ink">Repeat</span>
        <div className="flex flex-wrap gap-1.5" role="group" aria-label="Repeat on days">
          <button
            type="button"
            aria-pressed={everyDay}
            onClick={() => onDaysChange([])}
            className={cn(
              'h-9 rounded-full border px-3 text-[13px] font-semibold transition-colors active:scale-[0.97]',
              everyDay ? 'border-primary bg-primary text-primary-ink' : 'border-line-strong text-ink hover:border-ink',
            )}
          >
            Every day
          </button>
          {ORDER.map((day) => {
            const selected = !everyDay && days.includes(day);
            return (
              <button
                key={day}
                type="button"
                aria-pressed={selected}
                aria-label={WEEKDAY_SHORT[day]}
                onClick={() => toggleDay(day)}
                className={cn(
                  'size-9 rounded-full border text-[13px] font-semibold transition-colors active:scale-[0.95]',
                  selected ? 'border-primary bg-primary text-primary-ink' : 'border-line-strong text-ink hover:border-ink',
                )}
              >
                {WEEKDAY_SHORT[day][0]}
              </button>
            );
          })}
        </div>
      </div>
    </div>
  );
}

'use client';

import Link from 'next/link';
import type { ReactNode } from 'react';
import { EquipmentIcon } from '@/components/EquipmentIcon';
import { useGymAnalytics, useWorkouts, volumeValue } from '@/components/gym/use-gym';
import { usePreferences } from '@/components/providers/preferences-provider';
import { ArrowLink } from '@/components/ui/button';
import { SectionHeader, Skeleton } from '@/components/ui/controls';
import { cn } from '@/lib/cn';
import { relativeDayLabel } from '@/lib/format';

function Stat({ label, children, footer, className }: { label: string; children: ReactNode; footer?: ReactNode; className?: string }) {
  return (
    <div className={cn('flex min-w-0 flex-col py-4 md:px-5 md:first:pl-0 md:last:pr-0', className)}>
      <p className="text-[13px] font-medium text-ink-2">{label}</p>
      <div className="mt-1 flex min-h-9 items-baseline gap-1">{children}</div>
      {footer ? <div className="mt-1 truncate text-[13px] text-ink-2">{footer}</div> : null}
    </div>
  );
}

const big = 'num text-[26px] font-bold tracking-[-0.03em]';

export function GymStrip({ today }: { today: string }) {
  const { preferences } = usePreferences();
  const unit = preferences.weightUnit;
  const { data, isLoading } = useGymAnalytics(today);
  const { workouts, isLoading: workoutsLoading } = useWorkouts();
  const summary = data?.summary;
  const last = workouts[0];
  const thisWeekVolume = data?.weeklyVolume.at(-1)?.totalVolumeKg ?? 0;
  const lastEquipment = last?.sets[0]?.equipment;

  return (
    <section aria-labelledby="gym-strip-heading">
      <SectionHeader
        title={<span id="gym-strip-heading">Training</span>}
        action={<ArrowLink href="/gym" label="Open gym" />}
      />
      <div className="mt-3 grid grid-cols-2 gap-x-5 border-y border-line md:grid-cols-4 md:gap-x-0 md:divide-x md:divide-line">
        {isLoading || workoutsLoading || !summary ? (
          [0, 1, 2, 3].map((index) => <div key={index} className="py-4 md:px-5"><Skeleton className="h-14 w-full" /></div>)
        ) : (
          <>
            <Stat label="This week" footer={`${summary.totalWorkouts} all-time`}>
              <span className={big}>{summary.thisWeekWorkouts}</span>
              <span className="text-[13px] text-ink-2">workout{summary.thisWeekWorkouts === 1 ? '' : 's'}</span>
            </Stat>
            <Stat label="Weekly streak" footer="Weeks with a workout">
              <span className={cn(big, summary.streakWeeks > 0 && 'text-ink')}>{summary.streakWeeks}</span>
              <span className="text-[13px] text-ink-2">wk</span>
            </Stat>
            <Stat label="Volume this week" className="border-t border-line md:border-t-0" footer="Working sets only">
              <span className={big}>{volumeValue(thisWeekVolume, unit)}</span>
              <span className="text-[13px] text-ink-2">{unit}</span>
            </Stat>
            <Stat
              label="Last workout"
              className="border-t border-line md:border-t-0"
              footer={last ? `${relativeDayLabel(last.dateKey, today)} · ${last.workingSetsCount} sets` : (
                <Link href="/gym?log=1" className="font-semibold text-ink underline-offset-4 hover:underline">Log your first</Link>
              )}
            >
              {last ? (
                <span className="flex min-w-0 items-center gap-2 self-center">
                  {lastEquipment ? <EquipmentIcon equipment={lastEquipment} size={20} className="text-ink-2" /> : null}
                  <span className="truncate text-[17px] font-bold tracking-[-0.01em]">{last.title}</span>
                </span>
              ) : <span className="text-[26px] font-bold text-ink-3">—</span>}
            </Stat>
          </>
        )}
      </div>
    </section>
  );
}

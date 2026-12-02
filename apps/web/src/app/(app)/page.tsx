'use client';

import { MomentumHero } from '@/components/overview/momentum-hero';
import { NutritionStrip } from '@/components/overview/nutrition-strip';
import { ReflectionNote } from '@/components/overview/reflection-note';
import { TodayGoals } from '@/components/overview/today-goals';
import { useToday } from '@/lib/use-today';

export default function OverviewPage() {
  const today = useToday();
  return (
    <div className="flex flex-col gap-12 md:gap-14">
      <MomentumHero today={today} />
      <NutritionStrip today={today} />
      <div className="grid gap-12 lg:grid-cols-[minmax(0,1fr)_360px] lg:gap-14">
        <TodayGoals today={today} />
        <ReflectionNote key={today} today={today} />
      </div>
    </div>
  );
}

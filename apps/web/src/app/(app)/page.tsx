'use client';

import { useEffect, useState } from 'react';
import { CollectionEditor } from '@/components/collections/collection-editor';
import { ALL_COLLECTIONS } from '@/components/collections/collection-pills';
import { CollectionsStrip } from '@/components/collections/collections-strip';
import { useCollections } from '@/components/collections/use-collections';
import { GymStrip } from '@/components/overview/gym-strip';
import { MomentumHero } from '@/components/overview/momentum-hero';
import { NutritionStrip } from '@/components/overview/nutrition-strip';
import { ReflectionNote } from '@/components/overview/reflection-note';
import { TodayGoals } from '@/components/overview/today-goals';
import { usePreferences } from '@/components/providers/preferences-provider';
import { DateStepper } from '@/components/ui/calendar-picker';
import { formatPillDate } from '@/components/ui/calendar-math';
import { relativeDayLabel } from '@/lib/format';
import { useToday } from '@/lib/use-today';

export default function OverviewPage() {
  const today = useToday();
  const { preferences } = usePreferences();
  // The day being viewed/edited. Everything below (check-ins, reflection, momentum) is anchored to it.
  const [viewDate, setViewDate] = useState(today);
  const { collections, isLoading: collectionsLoading } = useCollections(viewDate);
  const [collectionId, setCollectionId] = useState<string>(ALL_COLLECTIONS);
  const [creating, setCreating] = useState(false);
  const selected = collections.find((collection) => collection.id === collectionId) ?? null;

  // Follow the calendar when the day rolls over while viewing "today".
  const [lastToday, setLastToday] = useState(today);
  useEffect(() => {
    if (today !== lastToday) {
      if (viewDate === lastToday) setViewDate(today);
      setLastToday(today);
    }
  }, [today, lastToday, viewDate]);

  const isToday = viewDate === today;
  const dayName = relativeDayLabel(viewDate, today);
  const dayLabel = isToday ? 'Today' : dayName === 'Yesterday' ? 'Yesterday' : formatPillDate(viewDate, today);

  return (
    <div className="grid gap-12 md:gap-14 xl:grid-cols-[minmax(0,1fr)_400px] xl:gap-16">
      <div className="flex min-w-0 flex-col gap-12 md:gap-14">
        <MomentumHero
          today={viewDate}
          collections={collections}
          collectionId={selected ? selected.id : ALL_COLLECTIONS}
          onCollectionChange={setCollectionId}
          onNewCollection={() => setCreating(true)}
          dateControl={
            <DateStepper
              value={viewDate}
              onChange={setViewDate}
              today={today}
              arrows="past"
              size="sm"
              align="start"
              todayLabel="Back to today"
              className="-ml-0.5 mb-1"
            />
          }
        />
        <CollectionsStrip collections={collections} isLoading={collectionsLoading} onNew={() => setCreating(true)} />
        {preferences.nutritionEnabled ? (
          <NutritionStrip today={viewDate} title={isToday ? 'Today’s fuel & body' : `Fuel & body · ${dayLabel}`} />
        ) : null}
        {preferences.gymEnabled ? <GymStrip today={today} /> : null}
      </div>
      <div className="grid content-start gap-12 lg:grid-cols-[minmax(0,1fr)_360px] lg:gap-14 xl:grid-cols-1 xl:gap-12">
        <TodayGoals
          today={viewDate}
          collectionId={selected?.id}
          collectionName={selected?.name}
          title={isToday ? undefined : `Goals · ${dayLabel}`}
        />
        <ReflectionNote
          key={viewDate}
          today={viewDate}
          prompt={isToday ? undefined : `What moved you forward ${dayName === 'Yesterday' ? 'yesterday' : `on ${dayLabel}`}? What got in the way?`}
        />
      </div>
      <CollectionEditor open={creating} onClose={() => setCreating(false)} onSaved={(collection) => setCollectionId(collection.id)} />
    </div>
  );
}

'use client';

import { useState } from 'react';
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
import { useToday } from '@/lib/use-today';

export default function OverviewPage() {
  const today = useToday();
  const { preferences } = usePreferences();
  const { collections, isLoading: collectionsLoading } = useCollections(today);
  const [collectionId, setCollectionId] = useState<string>(ALL_COLLECTIONS);
  const [creating, setCreating] = useState(false);
  const selected = collections.find((collection) => collection.id === collectionId) ?? null;

  return (
    <div className="flex flex-col gap-12 md:gap-14">
      <MomentumHero
        today={today}
        collections={collections}
        collectionId={selected ? selected.id : ALL_COLLECTIONS}
        onCollectionChange={setCollectionId}
        onNewCollection={() => setCreating(true)}
      />
      <CollectionsStrip collections={collections} isLoading={collectionsLoading} onNew={() => setCreating(true)} />
      {preferences.nutritionEnabled ? <NutritionStrip today={today} /> : null}
      {preferences.gymEnabled ? <GymStrip today={today} /> : null}
      <div className="grid gap-12 lg:grid-cols-[minmax(0,1fr)_360px] lg:gap-14">
        <TodayGoals today={today} collectionId={selected?.id} collectionName={selected?.name} />
        <ReflectionNote key={today} today={today} />
      </div>
      <CollectionEditor open={creating} onClose={() => setCreating(false)} onSaved={(collection) => setCollectionId(collection.id)} />
    </div>
  );
}

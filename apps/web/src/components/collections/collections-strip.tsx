'use client';

import { ChevronRight, Flame, Layers } from 'lucide-react';
import Link from 'next/link';
import { SectionHeader, ProgressBar, Skeleton } from '@/components/ui/controls';
import type { CollectionWithSummary } from '@/lib/api-client';
import { cn } from '@/lib/cn';
import { formatNumber, formatSigned } from '@/lib/format';
import { ColorDot, sprintLabel } from './collection-parts';

export function CollectionRow({ collection, className }: { collection: CollectionWithSummary; className?: string }) {
  const sprint = sprintLabel(collection);
  const sprintPercent = collection.daysTotal ? ((collection.daysElapsed ?? 0) * 100) / collection.daysTotal : null;
  const delta = collection.netDelta;
  return (
    <li className={className}>
      <Link
        href={`/collections/${encodeURIComponent(collection.id)}`}
        className="-mx-2 grid grid-cols-[minmax(0,1fr)_auto_auto] items-center gap-4 rounded-xl px-2 py-3.5 transition-[background-color,transform] duration-150 hover:bg-hover active:scale-[0.99]"
      >
        <div className="min-w-0">
          <p className="flex items-center gap-2 text-[15px] font-semibold">
            <ColorDot color={collection.color} />
            <span className="truncate">{collection.name}</span>
          </p>
          <p className="num mt-1 flex flex-wrap items-center gap-x-2 gap-y-0.5 pl-[18px] text-[13px] text-ink-2">
            {sprint ? <span className="font-medium text-ink">{sprint}</span> : null}
            {sprint ? <span aria-hidden>·</span> : null}
            <span>{collection.goalCount} goal{collection.goalCount === 1 ? '' : 's'}</span>
            <span aria-hidden>·</span>
            <span className={cn('inline-flex items-center gap-0.5', collection.streakDays > 0 && 'text-ink')}>
              <Flame className={cn('size-3', collection.streakDays > 0 ? 'text-semi' : 'text-ink-3')} strokeWidth={2.4} aria-hidden />
              {collection.streakDays}d
              <span className="text-ink-2">/ best {collection.bestStreakDays}d</span>
            </span>
          </p>
          {sprintPercent !== null ? (
            <ProgressBar className="mt-2 ml-[18px] max-w-[260px]" height="h-1" value={sprintPercent} label={`${collection.name} sprint progress`} />
          ) : null}
        </div>
        <div className="text-right">
          <p className="num text-[17px] font-bold leading-none tracking-[-0.02em]">
            {formatNumber(collection.avgCompletionRate)}<span className="text-[13px] font-semibold text-ink-2">%</span>
          </p>
          <p className={cn('num mt-1 text-[13px] font-semibold', delta > 0 ? 'text-done' : delta < 0 ? 'text-miss' : 'text-ink-2')}>
            {formatSigned(delta)}
          </p>
        </div>
        <ChevronRight className="size-4 text-ink-3" aria-hidden />
      </Link>
    </li>
  );
}

export function CollectionsStrip({
  collections, isLoading, onNew,
}: {
  collections: CollectionWithSummary[];
  isLoading: boolean;
  onNew: () => void;
}) {
  if (!isLoading && collections.length === 0) {
    return (
      <section aria-labelledby="collections-heading" className="flex flex-wrap items-center justify-between gap-4 border-y border-line py-4">
        <div className="flex items-center gap-3">
          <span className="flex size-10 items-center justify-center rounded-full bg-subtle"><Layers className="size-[18px]" aria-hidden /></span>
          <div>
            <h2 id="collections-heading" className="text-[15px] font-semibold">Collections</h2>
            <p className="text-[13px] text-ink-2">Group goals into a sprint with its own graph and streak.</p>
          </div>
        </div>
        <button
          type="button"
          onClick={onNew}
          className="h-9 rounded-full border border-line-strong px-4 text-[13px] font-semibold transition-[border-color,transform] hover:border-ink active:scale-[0.97]"
        >
          New collection
        </button>
      </section>
    );
  }

  return (
    <section aria-labelledby="collections-heading">
      <SectionHeader
        title={<span id="collections-heading">Collections</span>}
        subtitle="Completion % and net momentum for this range. Each one feeds the overall graph."
      />
      {isLoading ? (
        <div className="mt-3 flex flex-col gap-3 border-y border-line py-3">{[0, 1].map((index) => <Skeleton key={index} className="h-12" />)}</div>
      ) : (
        <ul className="mt-3 grid border-y border-line md:grid-cols-2 md:gap-x-10">
          {collections.map((collection) => (
            <CollectionRow
              key={collection.id}
              collection={collection}
              className="border-b border-line last:border-b-0 md:[&:nth-last-child(2):nth-child(odd)]:border-b-0"
            />
          ))}
        </ul>
      )}
    </section>
  );
}

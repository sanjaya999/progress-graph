'use client';

import type { AnalyticsRange } from '@progress-graph/core';
import { Archive, ArchiveRestore, ChevronLeft, Layers, Pencil, Plus, Target, Trash2 } from 'lucide-react';
import Link from 'next/link';
import { useParams, useRouter } from 'next/navigation';
import { useMemo, useState } from 'react';
import { DeltaPill } from '@/components/analytics/chart-parts';
import { ConsistencyHeatmap, OutcomeBreakdown, WeekdayPatternChart } from '@/components/analytics/multi-angle';
import { RANGE_OPTIONS } from '@/components/analytics/use-analytics';
import { CollectionEditor } from '@/components/collections/collection-editor';
import { ColorDot, sprintLabel, StreakBadge } from '@/components/collections/collection-parts';
import { useCollectionDetail, useCollections } from '@/components/collections/use-collections';
import { GoalEditor } from '@/components/goals/goal-editor';
import { GoalRow } from '@/components/goals/goal-row';
import { useGoals } from '@/components/goals/use-goals';
import { periodScore } from '@/components/overview/ghost-rows';
import {
  CHART_MODE_OPTIONS, GhostReadout, GhostToggle, MomentumChart, PeriodScoreFigure, rangeLabelOf, ScoreLegend,
} from '@/components/overview/momentum-hero';
import type { ChartMode } from '@/components/overview/momentum-hero';
import { useToast } from '@/components/providers/toast-provider';
import { Button, IconButton } from '@/components/ui/button';
import { ConfirmDialog } from '@/components/ui/confirm';
import {
  EmptyState, ErrorNotice, PillGroup, ProgressBar, SectionHeader, Segmented, Skeleton,
} from '@/components/ui/controls';
import { api, ApiError, errorMessage } from '@/lib/api-client';
import { deltaStatus, formatLongDate, formatNumber, formatShortDate } from '@/lib/format';
import { invalidate } from '@/lib/use-api';
import { useToday } from '@/lib/use-today';

const DAY_MS = 86_400_000;

/** Sprint position from the collection's own dates (also works for archived collections). */
function sprintFor(startDate: string | null | undefined, targetDate: string | null | undefined, today: string) {
  if (!startDate || !targetDate) return null;
  const daysTotal = Math.round((Date.parse(targetDate) - Date.parse(startDate)) / DAY_MS) + 1;
  const daysElapsed = Math.max(0, Math.min(daysTotal, Math.round((Date.parse(today) - Date.parse(startDate)) / DAY_MS) + 1));
  return { daysTotal, daysElapsed, daysRemaining: daysTotal - daysElapsed };
}

export default function CollectionPage() {
  const params = useParams<{ id: string }>();
  const id = decodeURIComponent(params.id);
  const today = useToday();
  const router = useRouter();
  const toast = useToast();
  const [range, setRange] = useState<AnalyticsRange>('30d');
  const [mode, setMode] = useState<ChartMode>('momentum');
  const [editingCollection, setEditingCollection] = useState(false);
  const [goalEditorOpen, setGoalEditorOpen] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);

  const { data, error, isLoading, isPlaceholder, reload, mutate } = useCollectionDetail(id, range, 'all', today);
  const { collections } = useCollections(today);
  const goalsQuery = useGoals(today, false, id);
  const categories = useMemo(() => [...new Set(goalsQuery.goals.map((goal) => goal.category))], [goalsQuery.goals]);

  const collection = data?.collection;
  const summary = data?.summary;
  const ghost = isPlaceholder ? undefined : data?.ghost;
  const listed = collections.find((item) => item.id === id);
  // Prefer the server's sprint math; fall back to the stored dates for archived collections.
  const sprint = listed && listed.daysTotal !== null && listed.daysElapsed !== null
    ? { daysTotal: listed.daysTotal, daysElapsed: listed.daysElapsed, daysRemaining: listed.daysTotal - listed.daysElapsed }
    : sprintFor(collection?.startDate, collection?.targetDate, today);
  const archived = Boolean(collection?.archivedAt);

  async function setArchived(archive: boolean) {
    const archivedAt = archive ? new Date().toISOString() : null;
    const rollback = mutate((current) => current && { ...current, collection: { ...current.collection, archivedAt } });
    try {
      await api.collections.update(id, { archivedAt });
      void invalidate('analytics', 'goals:');
      toast(archive ? 'Collection archived' : 'Collection restored', {
        action: archive ? { label: 'Undo', onClick: () => void setArchived(false) } : undefined,
      });
    } catch (cause) {
      rollback();
      toast(errorMessage(cause), { tone: 'error' });
    }
  }

  async function remove() {
    try {
      await api.collections.remove(id);
      toast('Collection deleted. Its goals were kept.');
      router.replace('/plans');
      void invalidate('analytics', 'goals:');
    } catch (cause) {
      toast(errorMessage(cause), { tone: 'error' });
      throw cause;
    }
  }

  if (error && !data) {
    const missing = error instanceof ApiError && error.status === 404;
    return (
      <div className="mx-auto max-w-[560px] pt-10">
        {missing ? (
          <EmptyState
            icon={<Layers className="size-5" aria-hidden />}
            title="Collection not found"
            body="It may have been deleted. Its goals stay in Plans."
            action={<Link href="/plans" className="font-semibold underline underline-offset-4">Back to plans</Link>}
          />
        ) : <ErrorNotice message={errorMessage(error)} onRetry={() => void reload()} />}
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-12">
      <header>
        <Link
          href="/plans"
          className="-ml-1 inline-flex h-8 items-center gap-1 rounded-full pr-2 text-[13px] font-semibold text-ink-2 transition-colors hover:text-ink"
        >
          <ChevronLeft className="size-4" aria-hidden /> Plans
        </Link>
        <div className="mt-2 flex flex-wrap items-start justify-between gap-4">
          <div className="min-w-0">
            {collection ? (
              <h1 className="flex items-center gap-3 text-[28px] font-bold leading-tight tracking-[-0.025em] md:text-[32px]">
                <ColorDot color={collection.color} className="size-3.5" />
                <span className="min-w-0 break-words">{collection.name}</span>
                {archived ? <span className="rounded-full bg-subtle px-2.5 py-1 text-xs font-semibold text-ink-2">Archived</span> : null}
              </h1>
            ) : <Skeleton className="h-9 w-64" />}
            {collection?.description ? <p className="mt-1.5 max-w-xl text-sm text-ink-2">{collection.description}</p> : null}
          </div>
          {collection ? (
            <div className="flex items-center gap-1">
              <IconButton label="Edit collection" tone="outline" size="sm" onClick={() => setEditingCollection(true)}>
                <Pencil className="size-4" aria-hidden />
              </IconButton>
              <IconButton label={archived ? 'Restore collection' : 'Archive collection'} tone="outline" size="sm" onClick={() => void setArchived(!archived)}>
                {archived ? <ArchiveRestore className="size-4" aria-hidden /> : <Archive className="size-4" aria-hidden />}
              </IconButton>
              <IconButton label="Delete collection" tone="outline" size="sm" className="hover:border-miss hover:text-miss" onClick={() => setConfirmDelete(true)}>
                <Trash2 className="size-4" aria-hidden />
              </IconButton>
            </div>
          ) : null}
        </div>

        {sprint && collection?.startDate && collection.targetDate ? (
          <div className="mt-6 max-w-xl">
            <div className="flex items-baseline justify-between gap-4 text-[13px]">
              <span className="num font-semibold">{sprintLabel(sprint)}</span>
              <span className="num text-ink-2">
                {formatShortDate(collection.startDate)} → {formatLongDate(collection.targetDate)}
                {sprint.daysElapsed > 0 ? ` · ${sprint.daysRemaining} day${sprint.daysRemaining === 1 ? '' : 's'} left` : ''}
              </span>
            </div>
            <ProgressBar
              className="mt-2"
              height="h-2"
              value={(sprint.daysElapsed * 100) / sprint.daysTotal}
              tone={sprint.daysRemaining === 0 ? 'done' : 'neutral'}
              label="Sprint progress"
            />
          </div>
        ) : null}
      </header>

      <div className="grid gap-12 xl:grid-cols-[minmax(0,1fr)_400px] xl:gap-16">
        <section aria-labelledby="collection-momentum-heading" className="min-w-0">
          <div className="flex flex-wrap items-start justify-between gap-4">
            <h2 id="collection-momentum-heading" className="text-[22px] font-bold leading-tight tracking-[-0.02em]">
              {mode === 'momentum' ? 'Momentum' : 'Period score'}
            </h2>
            <Segmented<ChartMode> label="Chart metric" value={mode} onChange={setMode} options={CHART_MODE_OPTIONS} />
          </div>
          <div className="mt-4 flex flex-wrap items-end gap-x-4 gap-y-2">
            {summary ? (
              <>
                <p className="num text-[48px] font-bold leading-none tracking-[-0.04em] md:text-[56px]" aria-live="polite">
                  {mode === 'momentum' ? formatNumber(summary.currentIndex, 1) : (
                    <PeriodScoreFigure score={periodScore(summary, data?.points ?? [])} percentClass="ml-0.5 text-[26px] font-semibold text-ink-2" />
                  )}
                </p>
                <div className="flex flex-wrap items-center gap-2 pb-1.5">
                  <DeltaPill delta={summary.netDelta} status={deltaStatus(summary.netDelta)} />
                  <StreakBadge current={summary.streakDays} best={summary.bestStreakDays} />
                </div>
              </>
            ) : <Skeleton className="h-[56px] w-56" />}
          </div>
          <GhostReadout className="mt-2" ghost={ghost} mode={mode} rangeLabel={rangeLabelOf(range)} />
          <div className="mt-3 flex min-w-0 items-center gap-2">
            <PillGroup<AnalyticsRange> label="Timeframe" size="sm" value={range} onChange={setRange} options={RANGE_OPTIONS} />
            <GhostToggle ghost={ghost} rangeLabel={rangeLabelOf(range)} />
          </div>
          <MomentumChart
            className="relative mt-4 h-[240px] md:h-[280px]"
            points={data?.points ?? []}
            ghost={ghost}
            mode={mode}
            isLoading={isLoading}
            error={error}
            onRetry={() => void reload()}
            emptyText="Add goals to this collection and check in to start its graph."
          />
          <ScoreLegend hidden={mode !== 'score'} />
        </section>

        <section aria-labelledby="collection-goals-heading" className="min-w-0 border-t border-line pt-10 xl:border-t-0 xl:pt-0">
          <SectionHeader
            title={<span id="collection-goals-heading">Goals</span>}
            subtitle={goalsQuery.goals.length ? `${goalsQuery.goals.length} active · check in for today, this week or this month` : undefined}
            action={archived ? undefined : (
              <Button size="sm" icon={<Plus className="size-4" aria-hidden />} onClick={() => setGoalEditorOpen(true)}>
                Add goal
              </Button>
            )}
          />
          <div className="mt-2">
            {goalsQuery.error && !goalsQuery.goals.length ? (
              <div className="pt-3"><ErrorNotice message={errorMessage(goalsQuery.error)} onRetry={() => void goalsQuery.reload()} /></div>
            ) : goalsQuery.isLoading ? (
              <div className="flex flex-col gap-4 pt-4">{[0, 1, 2].map((index) => <Skeleton key={index} className="h-12" />)}</div>
            ) : goalsQuery.goals.length === 0 ? (
              <EmptyState
                icon={<Target className="size-5" aria-hidden />}
                title="No goals in this collection"
                body="Add a weighted goal. Its check-ins drive this graph and the overall one."
                action={archived ? undefined : (
                  <Button icon={<Plus className="size-4" aria-hidden />} onClick={() => setGoalEditorOpen(true)}>Add goal to collection</Button>
                )}
              />
            ) : (
              <ul className="divide-y divide-line">
                {goalsQuery.goals.map((goal) => (
                  <GoalRow
                    key={goal.id}
                    goal={goal}
                    status={goalsQuery.statusOf(goal.id)}
                    onStatus={(next) => void goalsQuery.setStatus(goal, next)}
                  />
                ))}
              </ul>
            )}
          </div>
        </section>
      </div>

      <section aria-label="Collection breakdown" className="grid gap-10 border-t border-line pt-10 lg:grid-cols-[auto_minmax(0,1fr)_minmax(0,1fr)] lg:gap-12">
        <div>
          <SectionHeader as="h3" title="Consistency" subtitle="Last 90 days." />
          <div className="mt-5">
            {isLoading || !data ? <Skeleton className="h-[140px] min-w-[280px] rounded-xl" /> : <ConsistencyHeatmap cells={data.heatmap} />}
          </div>
        </div>
        <div className="min-w-0">
          <SectionHeader as="h3" title="Weekdays" subtitle="Average completion." />
          <div className="mt-5">
            {isLoading || !data ? <Skeleton className="h-[180px] rounded-xl" /> : <WeekdayPatternChart data={data.weekdayPattern} height="h-[180px]" />}
          </div>
        </div>
        <div className="min-w-0">
          <SectionHeader as="h3" title="Outcomes" subtitle="Weighted Done / Semi / Miss." />
          <div className="mt-6">
            {isLoading || !data ? <Skeleton className="h-24 rounded-xl" /> : <OutcomeBreakdown data={data.outcomeDistribution} compact />}
          </div>
        </div>
      </section>

      <CollectionEditor open={editingCollection} onClose={() => setEditingCollection(false)} collection={collection} />
      <GoalEditor
        open={goalEditorOpen}
        onClose={() => setGoalEditorOpen(false)}
        categories={categories}
        defaultCollectionId={id}
      />
      <ConfirmDialog
        open={confirmDelete}
        onClose={() => setConfirmDelete(false)}
        title="Delete this collection?"
        body={<>“{collection?.name}” will be removed. Its goals and check-ins are kept and move to No collection.</>}
        onConfirm={remove}
      />
    </div>
  );
}

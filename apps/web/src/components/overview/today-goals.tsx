'use client';

import type { CheckInStatus, RecordedCheckInStatus } from '@progress-graph/core';
import { ChevronDown, ChevronUp, Plus, Target } from 'lucide-react';
import Link from 'next/link';
import { useId, useState } from 'react';
import { GoalRow } from '@/components/goals/goal-row';
import { useGoals } from '@/components/goals/use-goals';
import { ArrowLink, buttonClass } from '@/components/ui/button';
import { EmptyState, ErrorNotice, ProgressBar, SectionHeader, Skeleton } from '@/components/ui/controls';
import { errorMessage } from '@/lib/api-client';
import type { GoalRecord } from '@/lib/api-client';
import { STATUS_SCORE_FACTOR } from '@progress-graph/core';
import { formatNumber, formatSigned, momentumImpact, scoreTone } from '@/lib/format';
import { planOverviewGoals } from './overview-goal-order';

export function TodayGoals({ today, collectionId, collectionName, title }: { today: string; collectionId?: string | null; collectionName?: string; title?: string }) {
  const { goals, statusOf, setStatus, isLoading, error, reload } = useGoals(today, false, collectionId);
  const newHref = collectionId ? `/plans?new=1&collection=${encodeURIComponent(collectionId)}` : '/plans?new=1';

  let scored = 0;
  let earned = 0;
  let impact = 0;
  let logged = 0;
  for (const goal of goals) {
    const status = statusOf(goal.id);
    impact += momentumImpact(status, goal.weight);
    if (status === 'pending') continue;
    logged++;
    scored += goal.weight;
    earned += goal.weight * STATUS_SCORE_FACTOR[status];
  }
  const rate = scored ? (earned * 100) / scored : null;

  return (
    <section aria-labelledby="today-goals-heading">
      <SectionHeader
        title={<span id="today-goals-heading">{collectionName ? `${collectionName} goals` : title ?? 'Today’s goals'}</span>}
        subtitle={goals.length ? (
          <span className="num">
            {logged}/{goals.length} logged · {rate === null ? 'no score yet' : `${formatNumber(rate)}% score`} ·{' '}
            <span className={impact > 0 ? 'font-semibold text-done' : impact < 0 ? 'font-semibold text-miss' : undefined}>
              {formatSigned(impact, 0)} momentum
            </span>
          </span>
        ) : 'Weighted goals for today, this week and this month'}
        action={<ArrowLink href="/plans" label="Manage plans" />}
      />
      {goals.length ? <ProgressBar className="mt-4" value={rate ?? 0} tone={scoreTone(rate)} label="Today’s weighted score" /> : null}

      <div className="mt-2">
        {error && !goals.length ? (
          <div className="pt-3"><ErrorNotice message={errorMessage(error)} onRetry={() => void reload()} /></div>
        ) : isLoading ? (
          <div className="flex flex-col gap-4 pt-4">
            {[0, 1, 2].map((index) => <Skeleton key={index} className="h-12 w-full" />)}
          </div>
        ) : goals.length === 0 ? (
          <EmptyState
            icon={<Target className="size-5" aria-hidden />}
            title={collectionId ? 'No goals in this collection' : 'No goals yet'}
            body="Create a weighted goal. Every Done lifts your momentum by its weight."
            action={<Link href={newHref} className={buttonClass('primary', 'md')}><Plus className="size-4" aria-hidden />New goal</Link>}
          />
        ) : (
          <GoalChecklist
            key={JSON.stringify([today, collectionId, goals.map((goal) => goal.id).sort()])}
            goals={goals}
            statusOf={statusOf}
            setStatus={setStatus}
            open={goals.length - logged}
          />
        )}
      </div>
    </section>
  );
}

function GoalChecklist({ goals, statusOf, setStatus, open }: {
  goals: GoalRecord[];
  statusOf: (id: string) => CheckInStatus;
  setStatus: (goal: GoalRecord, status: RecordedCheckInStatus) => Promise<void>;
  open: number;
}) {
  const listId = useId();
  const [expanded, setExpanded] = useState(false);
  const [{ ids, foldable }] = useState(() => planOverviewGoals(goals, statusOf));
  const visibleIds = foldable && !expanded ? ids.slice(0, 5) : ids;
  const goalsById = new Map(goals.map((goal) => [goal.id, goal]));
  const Chevron = expanded ? ChevronUp : ChevronDown;

  return (
    <>
      <ul id={listId} className="divide-y divide-line">
        {visibleIds.map((id) => {
          const goal = goalsById.get(id);
          return goal ? <GoalRow key={id} goal={goal} status={statusOf(id)} onStatus={(next) => void setStatus(goal, next)} /> : null;
        })}
      </ul>
      {foldable ? (
        <button
          type="button"
          aria-expanded={expanded}
          aria-controls={listId}
          onClick={() => setExpanded((value) => !value)}
          className="flex min-h-11 w-full items-center justify-between gap-2 border-t border-line py-2 text-left text-sm font-semibold transition-colors hover:text-ink-2"
        >
          <span>{expanded ? 'Show fewer' : `Show all ${goals.length} goals`} <span className="num font-normal text-ink-2">· {open} open</span></span>
          <Chevron className="size-4 shrink-0" aria-hidden />
        </button>
      ) : null}
    </>
  );
}

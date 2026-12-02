'use client';

import type { Cadence } from '@progress-graph/core';
import { Archive, ArchiveRestore, BellRing, Pencil, Plus, Target, Trash2 } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { GoalEditor } from '@/components/goals/goal-editor';
import { GoalRow } from '@/components/goals/goal-row';
import { useGoals } from '@/components/goals/use-goals';
import { useReminders } from '@/components/providers/reminders-provider';
import { useToast } from '@/components/providers/toast-provider';
import { Button, IconButton } from '@/components/ui/button';
import { ConfirmDialog } from '@/components/ui/confirm';
import { EmptyState, ErrorNotice, PillGroup, Skeleton } from '@/components/ui/controls';
import { api, errorMessage } from '@/lib/api-client';
import type { GoalRecord } from '@/lib/api-client';
import { CADENCE_LABEL, CADENCE_PERIOD, formatTimeOfDay } from '@/lib/format';
import { invalidate } from '@/lib/use-api';
import { useToday } from '@/lib/use-today';

type Filter = Cadence | 'archived';

export default function PlansPage() {
  const today = useToday();
  const toast = useToast();
  const { reminders } = useReminders();
  const { goals, statusOf, setStatus, isLoading, error, reload, mutate } = useGoals(today, true);
  const [filter, setFilter] = useState<Filter>('daily');
  const [editing, setEditing] = useState<GoalRecord | null>(null);
  const [editorOpen, setEditorOpen] = useState(false);
  const [deleting, setDeleting] = useState<GoalRecord | null>(null);

  useEffect(() => {
    if (new URLSearchParams(window.location.search).get('new')) {
      setEditing(null);
      setEditorOpen(true);
      window.history.replaceState(null, '', '/plans');
    }
  }, []);

  const active = goals.filter((goal) => !goal.archivedAt);
  const archived = goals.filter((goal) => goal.archivedAt);
  const visible = filter === 'archived' ? archived : active.filter((goal) => goal.cadence === filter);
  const categories = useMemo(() => [...new Set(goals.map((goal) => goal.category))], [goals]);
  const reminderByGoal = new Map(reminders.filter((reminder) => reminder.goalId).map((reminder) => [reminder.goalId!, reminder]));

  async function setArchived(goal: GoalRecord, archive: boolean) {
    const archivedAt = archive ? new Date().toISOString() : null;
    const rollback = mutate((data) => data && { ...data, goals: data.goals.map((item) => (item.id === goal.id ? { ...item, archivedAt } : item)) });
    try {
      await api.goals.update(goal.id, { archivedAt });
      void invalidate('goals:', 'analytics');
      toast(archive ? 'Goal archived' : 'Goal restored', {
        action: archive ? { label: 'Undo', onClick: () => void setArchived(goal, false) } : undefined,
      });
    } catch (cause) {
      rollback();
      toast(errorMessage(cause), { tone: 'error' });
    }
  }

  async function remove(goal: GoalRecord) {
    try {
      await api.goals.remove(goal.id);
      const reminder = reminderByGoal.get(goal.id);
      if (reminder) await api.reminders.remove(reminder.id).catch(() => undefined);
      await invalidate('goals:', 'analytics', 'reminders');
      toast('Goal deleted');
    } catch (cause) {
      toast(errorMessage(cause), { tone: 'error' });
      throw cause;
    }
  }

  const count = (cadence: Cadence) => active.filter((goal) => goal.cadence === cadence).length;

  return (
    <div>
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-[28px] font-bold leading-tight tracking-[-0.025em] md:text-[32px]">Plans</h1>
          <p className="mt-1 text-sm text-ink-2">Weighted goals that move your momentum.</p>
        </div>
        <Button
          icon={<Plus className="size-4" aria-hidden />}
          onClick={() => {
            setEditing(null);
            setEditorOpen(true);
          }}
        >
          New goal
        </Button>
      </div>

      <PillGroup<Filter>
        className="mt-6"
        label="Filter goals"
        value={filter}
        onChange={setFilter}
        options={[
          { value: 'daily', label: 'Daily', count: count('daily') },
          { value: 'weekly', label: 'Weekly', count: count('weekly') },
          { value: 'monthly', label: 'Monthly', count: count('monthly') },
          { value: 'archived', label: 'Archived', count: archived.length },
        ]}
      />

      <div className="mt-4 border-t border-line">
        {error && !goals.length ? (
          <div className="pt-4"><ErrorNotice message={errorMessage(error)} onRetry={() => void reload()} /></div>
        ) : isLoading ? (
          <div className="flex flex-col gap-4 pt-4">{[0, 1, 2, 3].map((index) => <Skeleton key={index} className="h-14" />)}</div>
        ) : visible.length === 0 ? (
          <EmptyState
            icon={filter === 'archived' ? <Archive className="size-5" aria-hidden /> : <Target className="size-5" aria-hidden />}
            title={filter === 'archived' ? 'Nothing archived' : `No ${CADENCE_LABEL[filter].toLowerCase()} goals`}
            body={filter === 'archived'
              ? 'Archived goals keep their history but stop counting from the day you archive them.'
              : 'Add one and give it a weight from 1 to 10.'}
            action={filter === 'archived' ? undefined : (
              <Button icon={<Plus className="size-4" aria-hidden />} onClick={() => { setEditing(null); setEditorOpen(true); }}>
                New {CADENCE_LABEL[filter].toLowerCase()} goal
              </Button>
            )}
          />
        ) : (
          <>
            {filter !== 'archived' ? (
              <p className="pt-4 text-xs font-semibold uppercase tracking-[0.08em] text-ink-2">{CADENCE_PERIOD[filter]}</p>
            ) : null}
            <ul className="divide-y divide-line">
              {visible.map((goal) => {
                const reminder = reminderByGoal.get(goal.id);
                const isArchived = Boolean(goal.archivedAt);
                return (
                  <GoalRow
                    key={goal.id}
                    goal={goal}
                    showCadence={false}
                    showDescription
                    muted={isArchived}
                    status={statusOf(goal.id)}
                    onStatus={isArchived ? undefined : (next) => void setStatus(goal, next)}
                    actions={
                      <div className="flex items-center gap-0.5">
                        {reminder ? (
                          <span className="num mr-1 hidden items-center gap-1 text-xs text-ink-2 lg:inline-flex" title="Reminder">
                            <BellRing className="size-3.5" aria-hidden />{formatTimeOfDay(reminder.timeOfDay)}
                          </span>
                        ) : null}
                        {isArchived ? (
                          <IconButton label={`Restore ${goal.title}`} size="sm" onClick={() => void setArchived(goal, false)}>
                            <ArchiveRestore className="size-4" aria-hidden />
                          </IconButton>
                        ) : (
                          <>
                            <IconButton label={`Edit ${goal.title}`} size="sm" onClick={() => { setEditing(goal); setEditorOpen(true); }}>
                              <Pencil className="size-4" aria-hidden />
                            </IconButton>
                            <IconButton label={`Archive ${goal.title}`} size="sm" onClick={() => void setArchived(goal, true)}>
                              <Archive className="size-4" aria-hidden />
                            </IconButton>
                          </>
                        )}
                        <IconButton label={`Delete ${goal.title}`} size="sm" onClick={() => setDeleting(goal)} className="hover:text-miss">
                          <Trash2 className="size-4" aria-hidden />
                        </IconButton>
                      </div>
                    }
                  />
                );
              })}
            </ul>
          </>
        )}
      </div>

      <GoalEditor
        open={editorOpen}
        onClose={() => setEditorOpen(false)}
        goal={editing}
        categories={categories}
        defaultCadence={filter === 'archived' ? 'daily' : filter}
      />
      <ConfirmDialog
        open={Boolean(deleting)}
        onClose={() => setDeleting(null)}
        title="Delete this goal?"
        body={<>“{deleting?.title}” and all of its check-ins will be removed, and your momentum history will be recalculated. Archive it instead to keep history.</>}
        onConfirm={() => (deleting ? remove(deleting) : undefined)}
      />
    </div>
  );
}

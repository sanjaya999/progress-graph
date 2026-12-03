'use client';

import { estimate1RM } from '@progress-graph/core';
import type { WeightUnit } from '@progress-graph/core';
import { ChevronDown, Dumbbell, Pencil, Trash2 } from 'lucide-react';
import { useState } from 'react';
import { EquipmentIcon, EquipmentTile, MUSCLE_LABEL } from '@/components/EquipmentIcon';
import { useToast } from '@/components/providers/toast-provider';
import { IconButton } from '@/components/ui/button';
import { ConfirmDialog } from '@/components/ui/confirm';
import { EmptyState, Skeleton } from '@/components/ui/controls';
import { api, errorMessage } from '@/lib/api-client';
import type { WorkoutRecord, WorkoutSetRecord } from '@/lib/api-client';
import { cn } from '@/lib/cn';
import { formatLongDate, relativeDayLabel } from '@/lib/format';
import { refreshGym, volumeValue, weightValue } from './use-gym';

function groupByExercise(sets: WorkoutSetRecord[]) {
  const groups = new Map<string, WorkoutSetRecord[]>();
  for (const set of sets) {
    const bucket = groups.get(set.exerciseId);
    if (bucket) bucket.push(set);
    else groups.set(set.exerciseId, [set]);
  }
  return [...groups.values()];
}

function WorkoutRow({
  workout, unit, today, expanded, onToggle, onEdit, onDelete,
}: {
  workout: WorkoutRecord;
  unit: WeightUnit;
  today: string;
  expanded: boolean;
  onToggle: () => void;
  onEdit: () => void;
  onDelete: () => void;
}) {
  const groups = groupByExercise(workout.sets);
  const daysAgo = Math.round((Date.parse(today) - Date.parse(workout.dateKey)) / 86_400_000);
  const when = daysAgo >= 0 && daysAgo < 7 ? relativeDayLabel(workout.dateKey, today) : formatLongDate(workout.dateKey);

  return (
    <li className="py-1">
      <div className="flex items-center gap-2">
        <button
          type="button"
          aria-expanded={expanded}
          onClick={onToggle}
          className="-mx-2 flex min-w-0 flex-1 items-center gap-3 rounded-xl px-2 py-3 text-left transition-[background-color,transform] duration-150 hover:bg-hover active:scale-[0.995]"
        >
          <div className="min-w-0 flex-1">
            <p className="flex items-baseline gap-2">
              <span className="truncate text-[15px] font-semibold">{workout.title}</span>
              <span className="num shrink-0 text-[13px] text-ink-2">{when}</span>
            </p>
            <div className="mt-1.5 flex items-center gap-2 text-ink-2">
              <span className="flex shrink-0 -space-x-0.5">
                {groups.slice(0, 5).map((sets) => (
                  <EquipmentIcon key={sets[0].exerciseId} equipment={sets[0].equipment} size={18} />
                ))}
              </span>
              <span className="num truncate text-[13px]">
                {groups.length} exercise{groups.length === 1 ? '' : 's'} · {workout.workingSetsCount} sets · {volumeValue(workout.totalVolumeKg, unit)} {unit}
                {workout.durationMin ? ` · ${workout.durationMin} min` : ''}
              </span>
            </div>
          </div>
          <ChevronDown className={cn('size-4 shrink-0 text-ink-2 transition-transform duration-200', expanded && 'rotate-180')} aria-hidden />
        </button>
        <IconButton label={`Edit ${workout.title}`} size="sm" className="text-ink-2 hover:text-ink" onClick={onEdit}>
          <Pencil className="size-4" aria-hidden />
        </IconButton>
        <IconButton label={`Delete ${workout.title}`} size="sm" className="text-ink-2 hover:text-miss" onClick={onDelete}>
          <Trash2 className="size-4" aria-hidden />
        </IconButton>
      </div>

      {expanded ? (
        <div className="pb-3 pl-0 sm:pl-2">
          {groups.length === 0 ? <p className="text-[13px] text-ink-2">No sets logged.</p> : (
            <ul className="divide-y divide-line border-l border-line pl-4">
              {groups.map((sets) => {
                const best = sets.filter((set) => !set.isWarmup)
                  .reduce((top, set) => Math.max(top, estimate1RM(set.weightKg, set.reps)), 0);
                return (
                  <li key={sets[0].exerciseId} className="flex gap-3 py-2.5">
                    <EquipmentTile equipment={sets[0].equipment} size="sm" />
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-[14px] font-semibold">
                        {sets[0].exerciseName}
                        <span className="ml-2 text-xs font-medium text-ink-2">{MUSCLE_LABEL[sets[0].muscleGroup]}</span>
                      </p>
                      <p className="num mt-0.5 flex flex-wrap gap-x-3 gap-y-0.5 text-[13px] text-ink-2">
                        {sets.map((set) => (
                          <span key={set.id} className={set.isWarmup ? 'text-ink-3' : 'text-ink'}>
                            {set.isWarmup ? 'W ' : ''}{weightValue(set.weightKg, unit)} × {set.reps}
                            {set.rpe ? <span className="text-ink-2"> @{set.rpe}</span> : null}
                          </span>
                        ))}
                      </p>
                    </div>
                    {best ? (
                      <span className="num shrink-0 text-right text-xs text-ink-2">
                        e1RM<br /><span className="text-[13px] font-semibold text-ink">{weightValue(best, unit)}</span>
                      </span>
                    ) : null}
                  </li>
                );
              })}
            </ul>
          )}
          {workout.notes ? <p className="mt-2 whitespace-pre-line pl-4 text-[13px] text-ink-2">{workout.notes}</p> : null}
        </div>
      ) : null}
    </li>
  );
}

export function WorkoutHistory({
  workouts, unit, today, isLoading, onEdit, onLog,
}: {
  workouts: WorkoutRecord[];
  unit: WeightUnit;
  today: string;
  isLoading: boolean;
  onEdit: (workout: WorkoutRecord) => void;
  onLog: () => void;
}) {
  const toast = useToast();
  const [expanded, setExpanded] = useState<string | null>(null);
  const [deleting, setDeleting] = useState<WorkoutRecord | null>(null);

  async function remove(workout: WorkoutRecord) {
    try {
      await api.gym.removeWorkout(workout.id);
      await refreshGym();
      toast('Workout deleted');
    } catch (error) {
      toast(errorMessage(error), { tone: 'error' });
      throw error;
    }
  }

  if (isLoading) {
    return <div className="flex flex-col gap-3 border-t border-line pt-4">{[0, 1, 2].map((index) => <Skeleton key={index} className="h-14" />)}</div>;
  }
  if (workouts.length === 0) {
    return (
      <EmptyState
        icon={<Dumbbell className="size-5" aria-hidden />}
        title="No workouts yet"
        body="Log your first session. Every set builds your strength graph."
        action={<button type="button" onClick={onLog} className="font-semibold underline underline-offset-4">Log workout</button>}
      />
    );
  }

  return (
    <>
      <ul className="divide-y divide-line border-y border-line">
        {workouts.map((workout) => (
          <WorkoutRow
            key={workout.id}
            workout={workout}
            unit={unit}
            today={today}
            expanded={expanded === workout.id}
            onToggle={() => setExpanded((current) => (current === workout.id ? null : workout.id))}
            onEdit={() => onEdit(workout)}
            onDelete={() => setDeleting(workout)}
          />
        ))}
      </ul>
      <ConfirmDialog
        open={Boolean(deleting)}
        onClose={() => setDeleting(null)}
        title="Delete this workout?"
        body={<>“{deleting?.title}” and its {deleting?.sets.length ?? 0} sets will be removed. PRs and graphs are recalculated.</>}
        onConfirm={() => (deleting ? remove(deleting) : undefined)}
      />
    </>
  );
}

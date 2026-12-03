'use client';

import { Plus } from 'lucide-react';
import { useEffect, useState } from 'react';
import type { ReactNode } from 'react';
import {
  GYM_RANGE_OPTIONS, MachineSelector, MuscleDistribution, StrengthProgression, WeeklyVolumeChart,
} from '@/components/gym/gym-charts';
import { UnitToggle } from '@/components/gym/unit-toggle';
import { useGymAnalytics, useWorkouts, volumeValue } from '@/components/gym/use-gym';
import { baselineFrom, useWorkoutSession, WorkoutLogger } from '@/components/gym/workout-logger';
import { WorkoutHistory } from '@/components/gym/workout-history';
import { usePreferences } from '@/components/providers/preferences-provider';
import { useToast } from '@/components/providers/toast-provider';
import { ModuleGate } from '@/components/shell/module-gate';
import { Button } from '@/components/ui/button';
import { EmptyState, ErrorNotice, PillGroup, SectionHeader, Skeleton } from '@/components/ui/controls';
import { errorMessage } from '@/lib/api-client';
import type { GymRange, WorkoutRecord } from '@/lib/api-client';
import { cn } from '@/lib/cn';
import { formatNumber } from '@/lib/format';
import { useToday } from '@/lib/use-today';

export default function GymPage() {
  return (
    <ModuleGate module="gymEnabled" name="Gym tracker">
      <GymView />
    </ModuleGate>
  );
}

function Kpi({ label, children, footer, className }: { label: string; children: ReactNode; footer?: ReactNode; className?: string }) {
  return (
    <div className={cn('min-w-0 py-5 md:px-6 md:first:pl-0 md:last:pr-0', className)}>
      <p className="text-[13px] font-medium text-ink-2">{label}</p>
      <p className="mt-1.5 flex items-baseline gap-1">{children}</p>
      {footer ? <p className="mt-1.5 truncate text-[13px] text-ink-2">{footer}</p> : null}
    </div>
  );
}

const big = 'num text-[30px] font-bold leading-none tracking-[-0.03em]';

function GymView() {
  const today = useToday();
  const toast = useToast();
  const { preferences } = usePreferences();
  const unit = preferences.weightUnit;
  const [range, setRange] = useState<GymRange>('90d');
  const [machineId, setMachineId] = useState<string | null>(null);
  const [loggerOpen, setLoggerOpen] = useState(false);
  const session = useWorkoutSession();

  const base = useGymAnalytics(today, range);
  const logged = base.data?.loggedExercises ?? [];
  const selectedId = machineId && logged.some((item) => item.exerciseId === machineId) ? machineId : logged[0]?.exerciseId ?? null;
  const detail = useGymAnalytics(today, range, selectedId);
  const { workouts, isLoading: workoutsLoading } = useWorkouts();
  const summary = base.data?.summary;

  function openLogger() {
    if (!session.draft) {
      session.start(today, baselineFrom(logged), base.data?.previousByExercise ?? {});
    }
    setLoggerOpen(true);
  }

  function editWorkout(workout: WorkoutRecord) {
    if (session.draft && session.draft.sessionId !== workout.id) {
      toast('Finish or discard the active workout first.', { action: { label: 'Open', onClick: () => setLoggerOpen(true) } });
      return;
    }
    if (!session.draft) session.load(workout, baselineFrom(logged), base.data?.previousByExercise ?? {});
    setLoggerOpen(true);
  }

  // `/gym?log=1` (from Overview) opens the logger once analytics are ready.
  const [pendingLog, setPendingLog] = useState(false);
  useEffect(() => {
    if (new URLSearchParams(window.location.search).get('log')) {
      setPendingLog(true);
      window.history.replaceState(null, '', '/gym');
    }
  }, []);
  useEffect(() => {
    if (pendingLog && base.data) {
      setPendingLog(false);
      openLogger();
    }
    // openLogger reads the latest render's data; run only when the request resolves.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pendingLog, base.data]);

  const activeSets = session.draft?.exercises.reduce((total, block) => total + block.sets.length, 0) ?? 0;

  return (
    <div className="flex flex-col gap-12">
      <header className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-[28px] font-bold leading-tight tracking-[-0.025em] md:text-[32px]">Gym progress</h1>
          <p className="mt-1 text-sm text-ink-2">Every set, every machine, one strength graph.</p>
        </div>
        <div className="flex items-center gap-2">
          <UnitToggle />
          <Button icon={<Plus className="size-4" aria-hidden />} onClick={openLogger}>
            {session.draft && !session.draft.existing ? 'Resume workout' : 'Log workout'}
          </Button>
        </div>
      </header>

      {session.draft && !loggerOpen ? (
        <button
          type="button"
          onClick={() => setLoggerOpen(true)}
          className="-mt-6 flex items-center justify-between gap-4 rounded-2xl border border-line px-4 py-3.5 text-left shadow-pill transition-transform active:scale-[0.99]"
        >
          <span className="flex items-center gap-3">
            <span className="relative flex size-2.5">
              <span className="absolute inline-flex size-full animate-ping rounded-full bg-done opacity-60" />
              <span className="relative inline-flex size-2.5 rounded-full bg-done" />
            </span>
            <span className="text-[15px] font-semibold">{session.draft.existing ? 'Editing' : 'Workout in progress'}: {session.draft.title || 'Workout'}</span>
          </span>
          <span className="num text-[13px] text-ink-2">{session.draft.exercises.length} machines · {activeSets} sets · Resume →</span>
        </button>
      ) : null}

      {base.error && !base.data ? <ErrorNotice message={errorMessage(base.error)} onRetry={() => void base.reload()} /> : null}

      <section aria-label="Training summary" className="grid grid-cols-2 gap-x-5 border-y border-line md:grid-cols-4 md:gap-x-0 md:divide-x md:divide-line">
        {!summary ? (
          [0, 1, 2, 3].map((index) => <div key={index} className="py-5 md:px-6"><Skeleton className="h-14" /></div>)
        ) : (
          <>
            <Kpi label="Total workouts" footer={`${formatNumber(summary.totalSets)} working sets`}>
              <span className={big}>{formatNumber(summary.totalWorkouts)}</span>
            </Kpi>
            <Kpi label="This week">
              <span className={big}>{summary.thisWeekWorkouts}</span>
              <span className="text-sm text-ink-2">workout{summary.thisWeekWorkouts === 1 ? '' : 's'}</span>
            </Kpi>
            <Kpi label="Weekly streak" footer="Consecutive weeks trained">
              <span className={cn(big, summary.streakWeeks > 0 && 'text-done')}>{summary.streakWeeks}</span>
              <span className="text-sm text-ink-2">wk</span>
            </Kpi>
            <Kpi label="Total volume" footer="Weight × reps, warm-ups excluded">
              <span className={big}>{volumeValue(summary.totalVolumeKg, unit)}</span>
              <span className="text-sm text-ink-2">{unit}</span>
            </Kpi>
          </>
        )}
      </section>

      <section aria-labelledby="strength-heading">
        <SectionHeader
          title={<span id="strength-heading">Strength progression</span>}
          subtitle="Estimated 1RM and top set per session for each machine."
          action={<PillGroup<GymRange> label="Range" size="sm" value={range} onChange={setRange} options={GYM_RANGE_OPTIONS} />}
        />
        {base.isLoading ? (
          <Skeleton className="mt-5 h-[280px] rounded-2xl" />
        ) : logged.length === 0 ? (
          <EmptyState
            title="No lifts logged yet"
            body="Log a workout and each machine gets its own strength graph and PR board."
            action={<Button icon={<Plus className="size-4" aria-hidden />} onClick={openLogger}>Log workout</Button>}
          />
        ) : (
          <>
            <MachineSelector logged={logged} value={selectedId} onChange={setMachineId} />
            <div className="mt-4">
              <StrengthProgression progress={detail.data?.exerciseProgress ?? null} unit={unit} isLoading={detail.isLoading} />
            </div>
          </>
        )}
      </section>

      <section aria-label="Volume and muscle balance" className="grid gap-10 border-t border-line pt-10 lg:grid-cols-[minmax(0,1.4fr)_minmax(0,1fr)] lg:gap-14">
        <div className="min-w-0">
          <SectionHeader title="Weekly volume" subtitle={`Last 12 weeks, in ${unit}. Current week in solid ink.`} />
          <div className="mt-5">
            {!base.data ? <Skeleton className="h-[220px] rounded-2xl" /> : <WeeklyVolumeChart data={base.data.weeklyVolume} unit={unit} />}
          </div>
        </div>
        <div className="min-w-0">
          <SectionHeader title="Muscle balance" subtitle="Share of working sets in this range." />
          <div className="mt-6">
            {!base.data ? <Skeleton className="h-[200px] rounded-2xl" /> : <MuscleDistribution data={base.data.muscleDistribution} unit={unit} />}
          </div>
        </div>
      </section>

      <section aria-labelledby="history-heading" className="border-t border-line pt-10">
        <SectionHeader title={<span id="history-heading">Recent workouts</span>} subtitle="Tap a workout to see every set." />
        <div className="mt-4">
          <WorkoutHistory workouts={workouts} unit={unit} today={today} isLoading={workoutsLoading} onEdit={editWorkout} onLog={openLogger} />
        </div>
      </section>

      <WorkoutLogger open={loggerOpen} onClose={() => setLoggerOpen(false)} session={session} />
    </div>
  );
}

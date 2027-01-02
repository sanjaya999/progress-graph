/** Today's answers, and what they add to the index before the chart's own numbers hold them. */
import type { Goal } from '@progress-graph/core';
import { useFocusEffect } from 'expo-router';
import { useCallback, useEffect, useRef, useState } from 'react';

import type { Analytics, ServerCheckIn } from '../../lib/api';
import type { Resource } from '../../lib/hooks';
import { missingPoints, missingWhile, movesSince, settleMoves } from '../../lib/indexMoves';
import type { IndexMove } from '../../lib/indexMoves';
import { outbox, readCache, subscribeReloadAll } from '../../lib/sync';
import { worth } from '../goals/answers';
import { useCheckInWriter, withCheckIn } from '../useCheckInWriter';

interface GoalsDay {
  goals: Goal[];
  checkIns?: ServerCheckIn[];
}

/** Kept with the account's cached reads, so an answer made offline still counts after a restart. */
const CACHE_KEY = 'index-moves';
const dayStart = () => new Date().setHours(0, 0, 0, 0);

function useMoves() {
  const [moves, setMoves] = useState<readonly IndexMove[]>([]);
  const restored = useRef(false);

  useEffect(() => {
    let active = true;
    /** Since when nothing waits to be sent; null while something does. */
    let emptyAt: number | null = null;
    const look = () => {
      const empty = outbox.getStatus().attached && !outbox.hasUnsentWrites();
      emptyAt = empty ? (emptyAt ?? Date.now()) : null;
      if (emptyAt !== null && restored.current) {
        const at = emptyAt;
        setMoves((all) => settleMoves(all, at));
      }
    };
    look();
    const stopWatching = outbox.subscribe(look);
    const stopReloads = subscribeReloadAll(() => setMoves([]));
    void readCache.get<IndexMove[]>(CACHE_KEY).then((cached) => {
      if (!active) return;
      restored.current = true;
      const kept = movesSince(cached?.data ?? [], dayStart());
      if (kept.length) setMoves((all) => [...kept, ...all]);
      look();
    });
    return () => {
      active = false;
      stopWatching();
      stopReloads();
    };
  }, []);

  useEffect(() => {
    if (restored.current) void readCache.set(CACHE_KEY, { data: moves, syncedAt: null });
  }, [moves]);

  return [moves, setMoves] as const;
}

export function useIndexMoves<T extends GoalsDay>(goals: Resource<T>, chart: Resource<Analytics>, dateKey: string) {
  const [moves, setMoves] = useMoves();

  // While another range loads, the chart on screen is still the one from before.
  const confirmed = useRef(chart.lastSyncedAt);
  if (!chart.placeholder) confirmed.current = chart.lastSyncedAt;

  // A failed write rolls back through the closure it started with, so what stands now is read from here.
  const latest = useRef({ goals: goals.data?.goals ?? [], checkIns: goals.data?.checkIns ?? [] });
  latest.current = { goals: goals.data?.goals ?? [], checkIns: goals.data?.checkIns ?? [] };

  const answer = useCheckInWriter({
    today: dateKey,
    rows: goals.data?.checkIns ?? [],
    apply: (goalId, periodKey, next) => {
      const { goals: all, checkIns } = latest.current;
      const goal = all.find((candidate) => candidate.id === goalId);
      const before = checkIns.find((row) => row.goalId === goalId && row.periodKey === periodKey);
      latest.current = { goals: all, checkIns: withCheckIn(checkIns, goalId, periodKey, next) };
      const points = goal ? worth(goal, next?.status) - worth(goal, before?.status) : 0;
      if (points) setMoves((given) => [...given, { points, settledAt: null }]);
      goals.mutate((data) => ({ ...data, checkIns: withCheckIn(data.checkIns ?? [], goalId, periodKey, next) }));
    },
  });

  return { answer, unsent: missingPoints(moves, confirmed.current) };
}

/** The same points for a page that only shows the index, so that it says what Today says. `syncedAt` is when its own numbers were confirmed. */
export function useUnsentPoints(syncedAt: number | null): number {
  const [now, setNow] = useState<{ moves: readonly IndexMove[]; waiting: boolean }>({ moves: [], waiting: false });
  useFocusEffect(
    useCallback(() => {
      let active = true;
      const look = () =>
        void readCache.get<IndexMove[]>(CACHE_KEY).then((cached) => {
          if (active) setNow({ moves: movesSince(cached?.data ?? [], dayStart()), waiting: outbox.hasUnsentWrites() });
        });
      look();
      const stop = outbox.subscribe(look);
      return () => {
        active = false;
        stop();
      };
    }, []),
  );
  return missingWhile(now.waiting, now.moves, syncedAt);
}

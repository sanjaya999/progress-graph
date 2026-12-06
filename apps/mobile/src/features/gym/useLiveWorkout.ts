/**
 * Keeps the live notification in step with the logger. Changes reach it after
 * a short pause, so typing a weight doesn't flood Android's notification rate
 * limit, and a pending change is sent if the logger closes first. Rests started
 * or changed from the notification come back through `onSynced`.
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import { AppState } from 'react-native';

import { WorkoutLive } from '../../../modules/workout-live';
import type { LiveRest, LiveWorkoutState } from '../../../modules/workout-live';

const PUSH_DELAY_MS = 250;

/**
 * `state` is undefined while the draft loads, and null for a draft with no
 * exercise, which clears any notification an earlier workout left behind.
 */
export function useLiveWorkout(
  state: LiveWorkoutState | null | undefined,
  onSynced: (rest: LiveRest | null) => void,
) {
  /** Whether the notification is showing, so the app can stay quiet when it alerts. */
  const [showing, setShowing] = useState(false);
  const latest = useRef(state);
  latest.current = state;
  const pending = useRef(false);
  const stopped = useRef(false);
  const synced = useRef(onSynced);
  synced.current = onSynced;
  const key = state === undefined ? undefined : JSON.stringify(state);

  const push = useCallback(() => {
    pending.current = false;
    if (latest.current && !stopped.current) setShowing(WorkoutLive.update(latest.current));
  }, []);

  useEffect(() => {
    if (key === undefined || stopped.current) return;
    if (key === 'null') {
      WorkoutLive.stop();
      return;
    }
    pending.current = true;
    const timer = setTimeout(push, PUSH_DELAY_MS);
    return () => clearTimeout(timer);
  }, [key, push]);

  useEffect(() => {
    const pull = (native: LiveWorkoutState | null | undefined) => {
      if (native) synced.current(native.rest);
    };
    const changes = WorkoutLive.addChangeListener(pull);
    const app = AppState.addEventListener('change', (next) => {
      if (next === 'active') pull(WorkoutLive.getState());
    });
    return () => {
      changes.remove();
      app.remove();
      if (pending.current && latest.current && !stopped.current) WorkoutLive.update(latest.current);
    };
  }, []);

  /** Removes the notification and its alert for good: the workout was saved or discarded. */
  const stop = useCallback(() => {
    stopped.current = true;
    pending.current = false;
    WorkoutLive.stop();
    setShowing(false);
  }, []);

  return { showing, refresh: push, stop };
}

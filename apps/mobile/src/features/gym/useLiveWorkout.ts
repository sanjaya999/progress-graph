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
  onEnded?: () => void,
) {
  /** Whether the notification is showing, so the app can stay quiet when it alerts. */
  const [showing, setShowing] = useState(false);
  const showingRef = useRef(false);
  const latest = useRef(state);
  latest.current = state;
  const pending = useRef(false);
  const stopped = useRef(false);
  const synced = useRef(onSynced);
  synced.current = onSynced;
  const ended = useRef(onEnded);
  ended.current = onEnded;
  const key = state === undefined ? undefined : JSON.stringify(state);

  const push = useCallback(() => {
    pending.current = false;
    if (latest.current && !stopped.current) {
      const visible = WorkoutLive.update(latest.current);
      showingRef.current = visible;
      setShowing(visible);
    }
  }, []);

  useEffect(() => {
    if (key === undefined) {
      showingRef.current = false;
      setShowing(false);
      return;
    }
    if (stopped.current) return;
    if (key === 'null') {
      WorkoutLive.stop();
      showingRef.current = false;
      setShowing(false);
      return;
    }
    pending.current = true;
    const timer = setTimeout(push, PUSH_DELAY_MS);
    return () => clearTimeout(timer);
  }, [key, push]);

  useEffect(() => {
    const pull = (native: LiveWorkoutState | null | undefined) => {
      // Paused (undefined): another owner (e.g. WorkoutLogger over TodayWorkout) controls the notification.
      if (latest.current === undefined) return;
      if (native) {
        if (latest.current && native.url === latest.current.url) {
          synced.current(native.rest);
        }
      } else if (native === null && showingRef.current && !stopped.current) {
        showingRef.current = false;
        setShowing(false);
        ended.current?.();
      }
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
    showingRef.current = false;
    setShowing(false);
  }, []);

  return { showing, refresh: push, stop };
}

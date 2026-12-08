/**
 * The workout shown outside the app: an ongoing Android notification whose
 * clock the system draws, promoted to a status-bar chip on Android 16. Its
 * Rest, Stop, Reset and +15 s buttons work without opening the app, so the
 * native side keeps the last state and JS reads it back.
 *
 * Only Android has a native side. Elsewhere every call does nothing and
 * `getState` returns `undefined`, so the in-app timer stands alone.
 */
import { requireOptionalNativeModule } from 'expo';
import type { NativeModule } from 'expo';

export interface LiveRest {
  /** The set whose tick started the rest, or `"notification"` for the notification's Rest button. */
  setKey: string;
  /** Epoch ms the rest began. Reset moves it to now, so a later start is a newer rest. */
  startedAt: number;
  /** Epoch ms when the countdown reaches zero. Stop moves it to now. */
  endsAt: number;
}

export interface LiveNext {
  /** Shown while resting, e.g. "Next: Bench press · set 3 · 80 kg × 8". */
  text: string;
  /** The alert when the rest runs out, e.g. "Rest over: Bench press set 3". */
  alertTitle: string;
  alertText: string;
}

export interface LiveWorkoutState {
  /** The workout's title, shown when not resting. */
  title: string;
  /** Epoch ms of the first ticked set or rest; the elapsed clock counts up from it. Null shows no clock. */
  startedAt: number | null;
  /** Shown when not resting, e.g. "8 sets done". */
  summary: string;
  /** One line per exercise for the expanded notification, e.g. "▶ Seated cable row 1/3". */
  lines: string[];
  /** Opened when the notification is tapped. */
  url: string;
  /** The length of a rest that Rest or Reset starts. */
  restMs: number;
  /** Whether the phone chimes when a rest ends, apart from the alert's own sound. */
  restSound: boolean;
  /** The set after this rest. */
  next: LiveNext;
  rest: LiveRest | null;
}

declare class WorkoutLiveNative extends NativeModule<{ onChange: (event: { state: LiveWorkoutState | null }) => void }> {
  /** Shows or replaces the notification and schedules the end-of-rest alert. Returns whether it is showing. */
  update(state: LiveWorkoutState): boolean;
  /** Removes the notifications and cancels the alert. */
  stop(): void;
  getState(): LiveWorkoutState | null;
}

const native = requireOptionalNativeModule<WorkoutLiveNative>('WorkoutLive');

export const WorkoutLive = {
  update: (state: LiveWorkoutState): boolean => native?.update(state) ?? false,
  stop: (): void => native?.stop(),
  /** `undefined` where there is no native side; `null` when nothing is showing. */
  getState: (): LiveWorkoutState | null | undefined => (native ? native.getState() : undefined),
  /** Called after a notification button started or changed a rest. */
  addChangeListener(listener: (state: LiveWorkoutState | null) => void): { remove: () => void } {
    const subscription = native?.addListener('onChange', (event) => listener(event.state));
    return { remove: () => subscription?.remove() };
  },
};

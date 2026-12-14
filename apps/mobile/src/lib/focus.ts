/**
 * Focus Shield's pure parts: focus totals per day and week, the bedtime window,
 * and which apps the shield pauses. The live state is kept by modules/screen-time
 * (FocusShield.kt), whose service runs with the app closed and mirrors
 * `inBedtime` and `isShielded`.
 */
import { DISTRACTING_CATEGORIES, dateKeyOf, dayRange } from './screenTime.ts';

/** One session as the phone records it, whether it ran to the end or End stopped it. */
export interface FocusSession {
  start: number;
  end: number;
  /** The length picked when it started. */
  plannedMs: number;
}

export const FOCUS_PRESETS_MS = [25, 45, 90].map((minutes) => minutes * 60_000);

export function completed(session: FocusSession): boolean {
  return session.end - session.start >= session.plannedMs;
}

/** Focus time per local day; a session across midnight counts on both days. */
function msByDay(sessions: readonly FocusSession[]): Map<string, number> {
  const out = new Map<string, number>();
  for (const session of sessions) {
    let from = session.start;
    while (from < session.end) {
      const day = dayRange(new Date(from));
      const to = Math.min(day.end, session.end);
      const key = dateKeyOf(day.start);
      out.set(key, (out.get(key) ?? 0) + to - from);
      from = to;
    }
  }
  return out;
}

/** Whole focus minutes per `YYYY-MM-DD`, for a goal such as "Focus ≥ 60 min". */
export function focusMinutesByDay(sessions: readonly FocusSession[]): Record<string, number> {
  return Object.fromEntries([...msByDay(sessions)].map(([key, ms]) => [key, Math.floor(ms / 60_000)]));
}

/** Local midnight starting the Monday-to-Sunday week that holds `time`, as weekly goals count weeks. */
export function weekStart(time: number): number {
  const date = new Date(time);
  return new Date(date.getFullYear(), date.getMonth(), date.getDate() - ((date.getDay() + 6) % 7)).getTime();
}

/** Focus time today and this week. Pass a running session with `end` set to now. */
export function focusTotals(sessions: readonly FocusSession[], now: number): { todayMs: number; weekMs: number } {
  const today = dayRange(new Date(now));
  const week = { start: weekStart(now), end: today.end };
  const within = (range: { start: number; end: number }) =>
    sessions.reduce((total, session) => total + Math.max(0, Math.min(session.end, range.end) - Math.max(session.start, range.start)), 0);
  return { todayMs: within(today), weekMs: within(week) };
}

/** A daily window in minutes after local midnight; it may cross midnight. */
export interface Bedtime {
  enabled: boolean;
  startMinute: number;
  endMinute: number;
}

export const DEFAULT_BEDTIME: Bedtime = { enabled: false, startMinute: 23 * 60, endMinute: 6 * 60 };

/** Whether `time` falls inside the window, enabled or not. Equal ends make no window. */
export function inBedtime(window: Bedtime, time: number): boolean {
  const date = new Date(time);
  const minute = date.getHours() * 60 + date.getMinutes();
  const { startMinute: start, endMinute: end } = window;
  if (start === end) return false;
  return start < end ? minute >= start && minute < end : minute >= start || minute < end;
}

/** "HH:MM" for the time picker. */
export function minuteToTime(minute: number): string {
  return `${String(Math.floor(minute / 60)).padStart(2, '0')}:${String(minute % 60).padStart(2, '0')}`;
}

export function timeToMinute(time: string): number {
  const [hour, minute] = time.split(':').map(Number);
  return hour * 60 + minute;
}

/** "11:00 PM" or "6:30 AM". */
export function minuteLabel(minute: number): string {
  const hour = Math.floor(minute / 60);
  return `${hour % 12 || 12}:${String(minute % 60).padStart(2, '0')} ${hour < 12 ? 'AM' : 'PM'}`;
}

/** The user's changes to the default list, which is every app in a distracting category. */
export interface ShieldApps {
  added: string[];
  removed: string[];
}

export function isShielded(app: string, category: number | undefined, list: ShieldApps): boolean {
  if (list.added.includes(app)) return true;
  return DISTRACTING_CATEGORIES.has(category ?? -1) && !list.removed.includes(app);
}

/** Pauses or frees one app, keeping only real departures from the default in the lists. */
export function setShielded(list: ShieldApps, app: string, category: number | undefined, on: boolean): ShieldApps {
  const added = list.added.filter((name) => name !== app);
  const removed = list.removed.filter((name) => name !== app);
  const byDefault = DISTRACTING_CATEGORIES.has(category ?? -1);
  if (on && !byDefault) added.push(app);
  if (!on && byDefault) removed.push(app);
  return { added, removed };
}

/** "18:42" or "1:12:05", counting down to `end`. */
export function countdown(end: number, now: number): string {
  const seconds = Math.max(0, Math.ceil((end - now) / 1000));
  const hours = Math.floor(seconds / 3600);
  const mm = String(Math.floor((seconds % 3600) / 60)).padStart(hours ? 2 : 1, '0');
  const ss = String(seconds % 60).padStart(2, '0');
  return hours ? `${hours}:${mm}:${ss}` : `${mm}:${ss}`;
}

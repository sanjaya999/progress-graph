/**
 * One-time tasks: something to do on one day, once. They are not goals, so they never touch the
 * score, streaks or charts. Every day here is the person's local day, passed in by the device.
 */
import { addDays, formatDateKey, formatPeriodLabel, parseDateKey } from './periods';
import { PRIORITY_WEIGHT, priorityOfWeight, weightForPriority } from './priority';
import type { GoalPriority } from './priority';
import type { Cadence, Task } from './types';

export const TASK_DEFAULTS = { weight: PRIORITY_WEIGHT.medium, category: 'General', description: null };

/** Keep the original weight within a priority and omit unchanged fields, including defaults on create. */
export function taskDetailChanges(
  fields: { category: string; description: string; priority: GoalPriority },
  previous: Pick<Task, 'weight' | 'category' | 'description'> = TASK_DEFAULTS,
) {
  const category = fields.category.trim() || TASK_DEFAULTS.category;
  const description = fields.description.trim() || null;
  const weight = weightForPriority(fields.priority, previous.weight);
  return {
    ...(category !== previous.category ? { category } : {}),
    ...(description !== previous.description ? { description } : {}),
    ...(weight !== previous.weight ? { weight } : {}),
  };
}

/** Open tasks one person may have. */
export const MAX_OPEN_TASKS = 200;
/** Ticked tasks a list still returns, newest first. */
export const DONE_TASKS_LISTED = 100;

/** What the form offers under "Repeat": a goal's cadence, or a task. */
export type Repeat = Cadence | 'once';

/**
 * One line that says what a repeat means. `days` is how many days an automatic goal counts per
 * period; null when the goals under one heading differ.
 */
export function repeatHint(repeat: Repeat, days: number | null = 1): string {
  switch (repeat) {
    case 'daily':
      return 'Every day';
    case 'weekly':
      return `${days === null ? 'Every week' : days > 1 ? `${days} days a week` : 'Once a week'}, Mon to Sun`;
    case 'monthly':
      return days === null ? 'Every month' : days > 1 ? `${days} days a month` : 'Once a month';
    case 'once':
      return 'One day only';
  }
}

const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

/** "Dec 24", with the year when it is not this one. */
function shortDay(dateKey: string, today: string): string {
  const day = formatPeriodLabel(dateKey, 'daily');
  return dateKey.slice(0, 4) === today.slice(0, 4) ? day : `${day}, ${dateKey.slice(0, 4)}`;
}

/** "Today", "Tomorrow", "Yesterday", "Wed, Dec 30" ahead, "Dec 24" behind. */
export function taskDayLabel(dateKey: string, today: string): string {
  if (dateKey === today) return 'Today';
  if (dateKey === addDays(today, 1)) return 'Tomorrow';
  if (dateKey === addDays(today, -1)) return 'Yesterday';
  const day = shortDay(dateKey, today);
  return dateKey > today ? `${WEEKDAYS[parseDateKey(dateKey).getDay()]}, ${day}` : day;
}

/** The label of an open task whose day has passed; null when it is not late. */
export function lateLabel(task: Pick<Task, 'dateKey' | 'doneAt'>, today: string): string | null {
  return !task.doneAt && task.dateKey < today ? taskDayLabel(task.dateKey, today) : null;
}

const rank = (task: Task) => PRIORITY_WEIGHT[priorityOfWeight(task.weight)];
const byDay = (a: Task, b: Task) =>
  a.dateKey.localeCompare(b.dateKey) || rank(b) - rank(a) || a.createdAt.localeCompare(b.createdAt) || a.id.localeCompare(b.id);

/**
 * What Today shows: open tasks due today or earlier, and those ticked today. The local day of the
 * tick is read on this device, so it follows the phone to another time zone. Ticking never reorders.
 */
export function tasksOnToday(tasks: readonly Task[], today: string): Task[] {
  return tasks
    .filter((task) => (task.doneAt ? formatDateKey(new Date(task.doneAt)) === today : task.dateKey <= today))
    .sort(byDay);
}

export interface TaskGroup {
  /** `overdue`, or the date key. */
  key: string;
  label: string;
  tasks: Task[];
}

/** Open tasks by day: Overdue, Today, Tomorrow, then dates. Empty groups are left out. */
export function openTaskGroups(tasks: readonly Task[], today: string): TaskGroup[] {
  const groups = new Map<string, TaskGroup>();
  for (const task of tasks.filter(({ doneAt }) => !doneAt).sort(byDay)) {
    const key = task.dateKey < today ? 'overdue' : task.dateKey;
    const group = groups.get(key) ?? { key, label: key === 'overdue' ? 'Overdue' : taskDayLabel(key, today), tasks: [] };
    group.tasks.push(task);
    groups.set(key, group);
  }
  return [...groups.values()];
}

/** Ticked tasks, the latest first. */
export function doneTasks(tasks: readonly Task[]): Task[] {
  return tasks.filter(({ doneAt }) => doneAt).sort((a, b) => b.doneAt!.localeCompare(a.doneAt!) || byDay(a, b));
}

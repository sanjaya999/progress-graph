/** A task's day and reminder, shared by the task sheet and the goal form's "Once". */
import { MAX_OPEN_TASKS, addDays, taskDayLabel, taskDetailChanges } from '@progress-graph/core';
import type { Task } from '@progress-graph/core';
import { CalendarDays } from 'lucide-react-native';
import { useState } from 'react';
import { Alert, View } from 'react-native';

import { CalendarModal } from '../../components/CalendarModal';
import { TimeWheelPicker } from '../../components/TimeWheelPicker';
import { Pill, Row, T, Toggle } from '../../components/ui';
import { todayKey } from '../../lib/format';
import { requestNotificationPermission } from '../../lib/notifications';
import { parseTime } from '../../lib/reminderPlan';
import { SPACE } from '../../lib/tokens';
import { generateUuid } from '../../lib/uuid';
import { PlanDetails } from '../PlanDetails';
import type { usePlanDetails } from '../PlanDetails';
import { writeTask } from './useTasks';

/** `openCount` is how many open tasks there are now; `task` is the one being edited. */
export function useTaskForm({ task, defaultDay, openCount }: { task?: Task; defaultDay: 'today' | 'tomorrow'; openCount: number }) {
  const [dateKey, setDateKey] = useState(() => task?.dateKey ?? (defaultDay === 'today' ? todayKey() : addDays(todayKey(), 1)));
  const [remind, setRemind] = useState(Boolean(task?.remindAt));
  const [time, setTime] = useState(task?.remindAt ?? '09:00');

  /** Queues the task. False after saying what to fix. */
  const save = async (title: string, fields: ReturnType<typeof usePlanDetails>): Promise<boolean> => {
    const today = todayKey();
    const moved = dateKey !== task?.dateKey;
    const refuse = (problem: string) => {
      Alert.alert(problem);
      return false;
    };
    if (!title.trim()) return refuse('Name your task');
    if (moved && dateKey < today) return refuse('Pick today or a later day');
    if (!task && openCount >= MAX_OPEN_TASKS) return refuse(`You have ${MAX_OPEN_TASKS} open tasks`);
    // A late task keeps whatever reminder it had; its time has passed.
    const remindAt = remind ? time : null;
    const changesReminder = dateKey >= today && (moved || remindAt !== (task?.remindAt ?? null));
    const clock = parseTime(time);
    const now = new Date();
    if (changesReminder && remindAt && dateKey === today && clock && clock.hour * 60 + clock.minute <= now.getHours() * 60 + now.getMinutes()) {
      return refuse('That time has passed today');
    }
    const name = title.trim();
    const details = taskDetailChanges(fields, task);
    const reminder = changesReminder ? { remindAt } : {};
    if (!task) {
      await writeTask({ kind: 'task.create', id: generateUuid(), title: name, dateKey, ...details, ...reminder });
    } else if (moved || changesReminder || name !== task.title || Object.keys(details).length) {
      const changes = { ...details, ...(name !== task.title ? { title: name } : {}), ...(moved ? { dateKey } : {}), ...reminder };
      await writeTask({ kind: 'task.update', id: task.id, label: name, changes }, task);
    }
    if (changesReminder && remindAt && !(await requestNotificationPermission().catch(() => false))) {
      Alert.alert('Notifications are off', 'Allow notifications for Progress Graph in your phone’s settings to be reminded.');
    }
    return true;
  };

  return { dateKey, setDateKey, remind, setRemind, time, setTime, save };
}

export type TaskForm = ReturnType<typeof useTaskForm>;

export function TaskFields({ form, details }: { form: TaskForm; details: ReturnType<typeof usePlanDetails> }) {
  const { dateKey, setDateKey, remind, setRemind, time, setTime } = form;
  const [picking, setPicking] = useState(false);
  const today = todayKey();
  const tomorrow = addDays(today, 1);
  const other = dateKey !== today && dateKey !== tomorrow;
  return (
    <>
      <View style={{ gap: SPACE.sm }}>
        <T variant="label">Day</T>
        <Row style={{ gap: SPACE.sm, flexWrap: 'wrap' }}>
          <Pill label="Today" selected={dateKey === today} onPress={() => setDateKey(today)} />
          <Pill label="Tomorrow" selected={dateKey === tomorrow} onPress={() => setDateKey(tomorrow)} />
          <Pill
            label={other ? taskDayLabel(dateKey, today) : 'Pick date'}
            selected={other}
            onPress={() => setPicking(true)}
            leading={(color) => <CalendarDays size={16} color={color} />}
          />
        </Row>
      </View>
      <PlanDetails fields={details} />
      {dateKey >= today ? (
        <Row style={{ justifyContent: 'space-between' }}>
          <T variant="strong" style={{ flex: 1 }}>
            Remind me
          </T>
          <Toggle label="Remind me" value={remind} onChange={setRemind} />
        </Row>
      ) : null}
      {dateKey >= today && remind ? (
        <View style={{ gap: SPACE.sm }}>
          <T variant="label">Time</T>
          <TimeWheelPicker value={time} onChange={setTime} />
        </View>
      ) : null}
      {picking ? (
        <CalendarModal
          selected={dateKey < today ? today : dateKey}
          today={today}
          future
          onSelect={setDateKey}
          onClose={() => setPicking(false)}
        />
      ) : null}
    </>
  );
}

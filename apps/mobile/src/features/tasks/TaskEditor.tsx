import type { Task } from '@progress-graph/core';
import { useState } from 'react';
import { Alert } from 'react-native';

import { Button, Field, Sheet } from '../../components/ui';
import { errorMessage } from '../../lib/api';
import { haptics, toast } from '../../lib/haptics';
import { savedLabel } from '../../lib/sync';
import { usePlanDetails } from '../PlanDetails';
import { TaskFields, useTaskForm } from './TaskFields';
import { writeTask } from './useTasks';

/** New task, or edit and delete one. Mount it only while open. */
export function TaskEditor({ task, openCount, defaultDay, onClose }: {
  task?: Task;
  openCount: number;
  /** Preselected for a new task. */
  defaultDay: 'today' | 'tomorrow';
  onClose: () => void;
}) {
  const form = useTaskForm({ task, defaultDay, openCount });
  const details = usePlanDetails(task);
  const [title, setTitle] = useState(task?.title ?? '');
  const [open, setOpen] = useState(true);
  const [busy, setBusy] = useState(false);

  const run = async (action: () => Promise<boolean | void>, message: string) => {
    setBusy(true);
    try {
      if ((await action()) === false) return;
      haptics.success();
      toast(savedLabel(message));
      setOpen(false);
    } catch (error) {
      haptics.error();
      Alert.alert('Couldn’t save', errorMessage(error));
    } finally {
      setBusy(false);
    }
  };

  const remove = (gone: Task) =>
    Alert.alert('Delete this task?', gone.title, [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Delete',
        style: 'destructive',
        onPress: () => void run(() => writeTask({ kind: 'task.delete', id: gone.id, label: gone.title }, gone), 'Task deleted'),
      },
    ]);

  return (
    <Sheet
      visible={open}
      title={task ? 'Edit task' : 'New task'}
      onClose={onClose}
      footer={<Button label={task ? 'Save changes' : 'Add task'} loading={busy} onPress={() => void run(() => form.save(title, details), task ? 'Task updated' : 'Task added')} />}
    >
      <Field label="Title" value={title} onChangeText={setTitle} maxLength={120} autoFocus={!task} />
      <TaskFields form={form} details={details} />
      {task ? <Button variant="danger" label="Delete" disabled={busy} onPress={() => remove(task)} /> : null}
    </Sheet>
  );
}

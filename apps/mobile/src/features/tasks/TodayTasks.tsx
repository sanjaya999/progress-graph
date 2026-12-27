import { tasksOnToday } from '@progress-graph/core';
import type { Task } from '@progress-graph/core';
import { Plus } from 'lucide-react-native';
import { useState } from 'react';

import { Divider, IconButton, Section } from '../../components/ui';
import { TaskEditor } from './TaskEditor';
import { TaskRow } from './TaskRow';
import type { TaskState } from './useTasks';

/** Today's one-time tasks, and the open ones from earlier days. */
export function TodayTasks({ today, state: { tasks, openCount, available } }: { today: string; state: TaskState }) {
  const [editing, setEditing] = useState<{ task?: Task } | null>(null);
  if (!available) return null;
  return (
    <>
      <Divider />
      <Section title="Tasks" action={<IconButton icon={Plus} size={36} label="New task" onPress={() => setEditing({})} />}>
        {tasksOnToday(tasks, today).map((task) => (
          <TaskRow key={task.id} task={task} today={today} onEdit={(chosen) => setEditing({ task: chosen })} />
        ))}
      </Section>
      {editing ? <TaskEditor task={editing.task} openCount={openCount} defaultDay="today" onClose={() => setEditing(null)} /> : null}
    </>
  );
}

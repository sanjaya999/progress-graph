import { doneTasks, openTaskGroups } from '@progress-graph/core';
import type { Task } from '@progress-graph/core';
import { useState } from 'react';
import { View } from 'react-native';

import { Button, Divider, EmptyState, T } from '../../components/ui';
import { GUTTER, SPACE } from '../../lib/tokens';
import { TaskRow } from './TaskRow';

/** Plans, "Once": open tasks by day, and the ticked ones folded away. */
export function OnceList({ tasks, today, onEdit }: { tasks: readonly Task[]; today: string; onEdit: (task: Task) => void }) {
  const [showDone, setShowDone] = useState(false);
  const groups = openTaskGroups(tasks, today);
  const done = doneTasks(tasks);
  return (
    <>
      {groups.length === 0 ? <EmptyState text="No open tasks." /> : null}
      {groups.map((group) => (
        <View key={group.key} style={{ paddingTop: SPACE.lg }}>
          <T variant="label" accessibilityRole="header" style={{ paddingHorizontal: GUTTER, paddingBottom: SPACE.xs }}>
            {group.label}
          </T>
          {group.tasks.map((task, index) => (
            <View key={task.id}>
              {index > 0 ? <Divider inset={GUTTER} /> : null}
              <TaskRow task={task} today={today} onEdit={onEdit} />
            </View>
          ))}
        </View>
      ))}
      {done.length > 0 ? (
        <View style={{ paddingTop: SPACE.md }}>
          <Button
            variant="ghost"
            label={showDone ? 'Hide done' : `Show done (${done.length})`}
            onPress={() => setShowDone((value) => !value)}
          />
          {showDone ? done.map((task) => <TaskRow key={task.id} task={task} today={today} onEdit={onEdit} />) : null}
        </View>
      ) : null}
    </>
  );
}

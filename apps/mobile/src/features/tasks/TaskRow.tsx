import { PRIORITY_LABEL, lateLabel, priorityOfWeight } from '@progress-graph/core';
import type { Task } from '@progress-graph/core';
import { Bell, Check } from 'lucide-react-native';
import { Pressable, StyleSheet, View } from 'react-native';

import { Row, T } from '../../components/ui';
import { timeLabel } from '../../lib/format';
import { useTheme } from '../../lib/theme';
import { CONTROL, GUTTER, RADIUS, SPACE } from '../../lib/tokens';
import { PriorityBadge } from '../GoalCheckInRow';
import { setTaskDone } from './useTasks';

/** A task with its tick. A late one says which day it was for. */
export function TaskRow({ task, today, onEdit }: { task: Task; today: string; onEdit: (task: Task) => void }) {
  const { colors, surfaces } = useTheme();
  const done = Boolean(task.doneAt);
  const late = lateLabel(task, today);
  const category = task.category === 'General' ? null : task.category;
  const priority = priorityOfWeight(task.weight);
  const time = task.remindAt ? timeLabel(task.remindAt) : null;
  return (
    <View style={styles.row}>
      <Pressable
        accessibilityRole="checkbox"
        accessibilityLabel={task.title}
        accessibilityState={{ checked: done }}
        onPress={() => setTaskDone(task, !done)}
        hitSlop={4}
        style={({ pressed }) => [styles.tick, { opacity: pressed ? 0.6 : 1 }]}
      >
        <View style={[styles.box, { borderColor: done ? colors.primary : colors.ink2 }, done && { backgroundColor: surfaces.primary }]}>
          {done ? <Check size={14} color={colors.onPrimary} strokeWidth={3} /> : null}
        </View>
      </Pressable>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={[`Edit ${task.title}`, `${PRIORITY_LABEL[priority]} priority`, category, late, time && `reminder at ${time}`].filter(Boolean).join(', ')}
        onPress={() => onEdit(task)}
        android_ripple={{ color: colors.hairline }}
        style={styles.body}
      >
        <T variant={done ? 'body' : 'strong'} muted={done} style={done ? styles.crossed : undefined}>
          {task.title}
        </T>
        {priority !== 'medium' || category || late || time ? (
          <Row style={{ gap: SPACE.sm, flexWrap: 'wrap' }}>
            <PriorityBadge weight={task.weight} />
            {category ? <T variant="caption" style={{ flexShrink: 1 }}>{category}</T> : null}
            {late ? <T variant="caption">{late}</T> : null}
            {time ? (
              <Row style={{ gap: SPACE.xs }}>
                <Bell size={13} color={colors.ink2} />
                <T variant="caption">{time}</T>
              </Row>
            ) : null}
          </Row>
        ) : null}
      </Pressable>
    </View>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', paddingLeft: GUTTER - SPACE.sm },
  tick: { width: CONTROL.iconButton, minHeight: CONTROL.button, alignItems: 'center', justifyContent: 'center' },
  box: { width: 22, height: 22, borderRadius: RADIUS.pill, borderWidth: 2, alignItems: 'center', justifyContent: 'center' },
  body: { flex: 1, minHeight: CONTROL.button, justifyContent: 'center', gap: 2, paddingVertical: SPACE.sm, paddingLeft: SPACE.sm, paddingRight: GUTTER },
  crossed: { textDecorationLine: 'line-through' },
});

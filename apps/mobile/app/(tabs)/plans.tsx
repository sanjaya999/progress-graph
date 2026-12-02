import type { Cadence } from '@progress-graph/core';
import { Bell, Plus } from 'lucide-react-native';
import { useState } from 'react';
import { Pressable, View } from 'react-native';

import { Screen } from '../../src/components/Screen';
import {
  Button,
  Divider,
  EmptyState,
  ErrorBanner,
  GUTTER,
  Loading,
  PillRow,
  Row,
  T,
} from '../../src/components/ui';
import { GoalEditor } from '../../src/features/GoalEditor';
import { WeightBadge } from '../../src/features/GoalCheckInRow';
import { api } from '../../src/lib/api';
import type { ServerGoal } from '../../src/lib/api';
import { useResource } from '../../src/lib/hooks';
import { useTheme } from '../../src/lib/theme';

export default function Plans() {
  const { colors } = useTheme();
  const [cadence, setCadence] = useState<Cadence>('daily');
  const [showArchived, setShowArchived] = useState(false);
  const [editing, setEditing] = useState<{ goal?: ServerGoal } | null>(null);

  const goals = useResource('plans', async () => {
    const [{ goals: list }, { reminders }] = await Promise.all([
      api.goals.list({ includeArchived: true }),
      api.reminders.list(),
    ]);
    return { list, reminders };
  });

  const all = goals.data?.list ?? [];
  const reminders = goals.data?.reminders ?? [];
  const active = all.filter((goal) => !goal.archivedAt);
  const visible = active.filter((goal) => goal.cadence === cadence);
  const archived = all.filter((goal) => goal.archivedAt && goal.cadence === cadence);
  const count = (value: Cadence) => active.filter((goal) => goal.cadence === value).length;
  const totalWeight = visible.reduce((sum, goal) => sum + goal.weight, 0);

  const row = (goal: ServerGoal) => {
    const reminder = reminders.find((r) => r.goalId === goal.id && r.enabled);
    return (
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={`Edit ${goal.title}`}
        onPress={() => setEditing({ goal })}
        android_ripple={{ color: colors.hairline }}
        style={{ flexDirection: 'row', alignItems: 'center', gap: 14, paddingHorizontal: GUTTER, paddingVertical: 16 }}
      >
        <WeightBadge weight={goal.weight} />
        <View style={{ flex: 1 }}>
          <T variant="strong" muted={Boolean(goal.archivedAt)}>
            {goal.title}
          </T>
          <T variant="caption" numberOfLines={1}>
            {[goal.category, goal.description].filter(Boolean).join(' · ')}
          </T>
        </View>
        {reminder ? (
          <Row style={{ gap: 4 }}>
            <Bell size={13} color={colors.ink2} />
            <T variant="caption">{reminder.timeOfDay}</T>
          </Row>
        ) : null}
      </Pressable>
    );
  };

  return (
    <>
      <Screen title="Plans" refreshing={goals.refreshing} onRefresh={goals.refresh}>
        <PillRow
          options={[
            { value: 'daily', label: `Daily · ${count('daily')}` },
            { value: 'weekly', label: `Weekly · ${count('weekly')}` },
            { value: 'monthly', label: `Monthly · ${count('monthly')}` },
          ]}
          value={cadence}
          onChange={setCadence}
        />
        <Row style={{ justifyContent: 'space-between', paddingHorizontal: GUTTER, paddingVertical: 12 }}>
          <T variant="label">{`${visible.length} active · total weight ${totalWeight}`}</T>
          <Button small icon={Plus} label="New goal" onPress={() => setEditing({})} disabled={!goals.data} />
        </Row>
        <ErrorBanner message={goals.error} onRetry={goals.reload} />
        <Divider />
        {!goals.data ? (
          goals.error ? null : (
            <Loading />
          )
        ) : visible.length === 0 ? (
          <EmptyState text={`No ${cadence} goals yet.`} />
        ) : (
          visible.map((goal) => (
            <View key={goal.id}>
              {row(goal)}
              <Divider inset={GUTTER} />
            </View>
          ))
        )}
        {archived.length > 0 ? (
          <View style={{ paddingTop: 12 }}>
            <Button
              variant="ghost"
              label={showArchived ? 'Hide archived' : `Show archived (${archived.length})`}
              onPress={() => setShowArchived((value) => !value)}
            />
            {showArchived
              ? archived.map((goal) => (
                  <View key={goal.id}>
                    {row(goal)}
                    <Divider inset={GUTTER} />
                  </View>
                ))
              : null}
          </View>
        ) : null}
      </Screen>
      {editing ? (
        <GoalEditor
          goal={editing.goal}
          reminders={editing.goal ? reminders.filter((r) => r.goalId === editing.goal!.id) : []}
          defaultCadence={cadence}
          onClose={() => setEditing(null)}
          onSaved={goals.reload}
        />
      ) : null}
    </>
  );
}

import { repeatHint } from '@progress-graph/core';
import type { Cadence, Repeat, Task } from '@progress-graph/core';
import { router } from 'expo-router';
import { Bell, ChevronRight, Pencil, Plus } from 'lucide-react-native';
import { useState } from 'react';
import { Pressable, View } from 'react-native';

import { Screen } from '../../src/components/Screen';
import {
  Button,
  Divider,
  EmptyState,
  ErrorBanner,
  IconButton,
  Loading,
  PillRow,
  Row,
  T,
} from '../../src/components/ui';
import { CollectionEditor } from '../../src/features/collections/CollectionEditor';
import { CollectionFilter } from '../../src/features/collections/CollectionFilter';
import { CollectionDot, SprintProgress } from '../../src/features/collections/shared';
import { useCollections } from '../../src/features/collections/useCollections';
import { GoalEditor } from '../../src/features/GoalEditor';
import { PriorityBadge } from '../../src/features/GoalCheckInRow';
import { OnceList } from '../../src/features/tasks/OnceList';
import { TaskEditor } from '../../src/features/tasks/TaskEditor';
import { useTasks } from '../../src/features/tasks/useTasks';
import { api } from '../../src/lib/api';
import type { ServerGoal } from '../../src/lib/api';
import { useGoalLinks } from '../../src/lib/goalLinks';
import { patchGoals } from '../../src/lib/goalList';
import { useResource, useToday } from '../../src/lib/hooks';
import { useTheme } from '../../src/lib/theme';
import { GUTTER } from '../../src/lib/tokens';

export default function Plans() {
  const { colors } = useTheme();
  const tasks = useTasks();
  const [picked, setPicked] = useState<Repeat>('daily');
  const repeat = tasks.available || picked !== 'once' ? picked : 'daily';
  /** Under "Once" the page lists tasks, not goals. */
  const cadence = repeat === 'once' ? null : repeat;
  const [editingTask, setEditingTask] = useState<{ task?: Task } | null>(null);
  const [showArchived, setShowArchived] = useState(false);
  const [editing, setEditing] = useState<{ goal?: ServerGoal } | null>(null);
  const [selected, setSelected] = useState<string | undefined>();
  const [collectionEditor, setCollectionEditor] = useState<{ id?: string } | null>(null);
  const today = useToday();
  const collections = useCollections(today);
  const groups = collections.data?.collections;
  const collection = groups?.find((c) => c.id === selected);

  const goals = useResource('plans', async () => {
    const [{ goals: list }, { reminders }] = await Promise.all([
      api.goals.list({ includeArchived: true }),
      api.reminders.list().catch(() => ({ reminders: [] })),
    ]);
    return { list, reminders };
  });

  const links = useGoalLinks();
  const auto = new Set(links.map((link) => link.goalId));
  const all = goals.data?.list ?? [];
  const reminders = goals.data?.reminders ?? [];
  const scoped = selected ? all.filter((goal) => goal.collectionId === selected) : all;
  const active = scoped.filter((goal) => !goal.archivedAt);
  const visible = active.filter((goal) => goal.cadence === cadence);
  const archived = scoped.filter((goal) => goal.archivedAt && goal.cadence === cadence);
  // An automatic goal may ask for several days a period; then "Once a week" would not hold for the list.
  const severalDays = links.some((link) => link.days > 1 && visible.some((goal) => goal.id === link.goalId));
  const count = (value: Cadence) => active.filter((goal) => goal.cadence === value).length;

  const row = (goal: ServerGoal) => {
    const reminder = reminders.find((r) => r.goalId === goal.id && r.enabled);
    // Under a collection filter the name would repeat on every row.
    const groupName = selected ? undefined : groups?.find((c) => c.id === goal.collectionId)?.name;
    return (
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={`Edit ${goal.title}`}
        onPress={() => setEditing({ goal })}
        android_ripple={{ color: colors.hairline }}
        style={{ flexDirection: 'row', alignItems: 'center', gap: 14, paddingHorizontal: GUTTER, paddingVertical: 16 }}
      >
        <PriorityBadge weight={goal.weight} />
        <View style={{ flex: 1 }}>
          <T variant="strong" muted={Boolean(goal.archivedAt)}>
            {goal.title}
          </T>
          <T variant="caption" numberOfLines={1}>
            {[auto.has(goal.id) ? 'Auto' : null, groupName, goal.category, goal.description].filter(Boolean).join(' · ')}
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
      <Screen
        title="Plans"
        refreshing={goals.refreshing}
        onRefresh={() => {
          goals.refresh();
          tasks.reload();
          collections.reload();
        }}
      >
        <CollectionFilter
          collections={groups}
          value={selected}
          onChange={setSelected}
          onNew={() => setCollectionEditor({})}
        />
        <ErrorBanner message={collections.error} onRetry={collections.reload} />
        {collection ? (
          <View style={{ paddingHorizontal: GUTTER, paddingVertical: 12, gap: 12 }}>
            <Row style={{ gap: 10 }}>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={`Open ${collection.name}`}
                onPress={() => router.push(`/collection/${encodeURIComponent(collection.id)}`)}
                style={({ pressed }) => ({ flex: 1, flexDirection: 'row', alignItems: 'center', gap: 8, opacity: pressed ? 0.6 : 1 })}
              >
                <CollectionDot color={collection.color} />
                <T variant="heading" numberOfLines={1} style={{ flexShrink: 1 }}>
                  {collection.name}
                </T>
                <ChevronRight size={18} color={colors.ink2} />
              </Pressable>
              <IconButton
                icon={Pencil}
                size={36}
                label="Edit collection"
                onPress={() => setCollectionEditor({ id: collection.id })}
              />
            </Row>
            {collection.description ? <T variant="label">{collection.description}</T> : null}
            <SprintProgress collection={collection} today={today} />
          </View>
        ) : null}
        <PillRow
          options={[
            { value: 'daily', label: `Daily · ${count('daily')}` },
            { value: 'weekly', label: `Weekly · ${count('weekly')}` },
            { value: 'monthly', label: `Monthly · ${count('monthly')}` },
            ...(tasks.available ? [{ value: 'once' as const, label: `Once · ${tasks.openCount}` }] : []),
          ]}
          value={repeat}
          onChange={setPicked}
        />
        <T variant="caption" style={{ paddingHorizontal: GUTTER }}>
          {repeatHint(repeat, severalDays ? null : 1)}
        </T>
        <Row style={{ justifyContent: 'space-between', paddingHorizontal: GUTTER, paddingVertical: 12 }}>
          <T variant="label">{cadence ? `${visible.length} active` : `${tasks.openCount} open`}</T>
          {cadence ? (
            <Button small icon={Plus} label="New goal" onPress={() => setEditing({})} disabled={!goals.data} />
          ) : (
            <Button small icon={Plus} label="New task" onPress={() => setEditingTask({})} />
          )}
        </Row>
        <ErrorBanner message={goals.error} onRetry={goals.reload} />
        <Divider />
        {!cadence ? (
          <OnceList tasks={tasks.tasks} today={today} onEdit={(task) => setEditingTask({ task })} />
        ) : !goals.data ? (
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
          defaultCadence={cadence ?? 'daily'}
          defaultCollectionId={selected}
          onClose={() => setEditing(null)}
          onSaved={() => {
            goals.reload();
            collections.reload();
          }}
          applyLocally={(goalId, patch) => {
            let before: ServerGoal[] | undefined;
            goals.mutate((current) => {
              before = current.list;
              return { ...current, list: patchGoals(current.list, goalId, patch) };
            });
            return () => goals.mutate((current) => (before ? { ...current, list: before } : current));
          }}
        />
      ) : null}
      {editingTask ? (
        <TaskEditor
          task={editingTask.task}
          openCount={tasks.openCount}
          defaultDay="tomorrow"
          onClose={() => setEditingTask(null)}
        />
      ) : null}
      {collectionEditor ? (
        <CollectionEditor
          collection={groups?.find((c) => c.id === collectionEditor.id)}
          today={today}
          onClose={() => setCollectionEditor(null)}
          onSaved={(saved) => {
            collections.reload().then(() => setSelected(saved.id));
          }}
          onDeleted={() => {
            setSelected(undefined);
            collections.reload();
            goals.reload();
          }}
        />
      ) : null}
    </>
  );
}

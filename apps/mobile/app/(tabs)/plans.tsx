import { isOpenGoal, oneDayGroups, repeatHint, repeatOf } from '@progress-graph/core';
import type { OneDayGroup, Repeat } from '@progress-graph/core';
import { router } from 'expo-router';
import { Bell, ChevronRight, Pencil, Plus } from 'lucide-react-native';
import { useCallback, useState } from 'react';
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
import { GoalCheckInRow, PriorityBadge } from '../../src/features/GoalCheckInRow';
import { currentStatuses, useCheckInWriter, withCheckIn } from '../../src/features/useCheckInWriter';
import { api } from '../../src/lib/api';
import type { ServerGoal } from '../../src/lib/api';
import { timeLabel } from '../../src/lib/format';
import { useGoalLinks } from '../../src/lib/goalLinks';
import { patchGoals } from '../../src/lib/goalList';
import { useResource, useToday } from '../../src/lib/hooks';
import { useTheme } from '../../src/lib/theme';
import { GUTTER, SPACE } from '../../src/lib/tokens';

export default function Plans() {
  const { colors } = useTheme();
  const [repeat, setRepeat] = useState<Repeat>('daily');
  const [showPast, setShowPast] = useState(false);
  const [showArchived, setShowArchived] = useState(false);
  const [editing, setEditing] = useState<{ goal?: ServerGoal } | null>(null);
  const [selected, setSelected] = useState<string | undefined>();
  const [collectionEditor, setCollectionEditor] = useState<{ id?: string } | null>(null);
  const today = useToday();
  const collections = useCollections(today);
  const groups = collections.data?.collections;
  const collection = groups?.find((c) => c.id === selected);

  const goals = useResource('plans', async () => {
    const [{ goals: list, checkIns = [] }, { reminders }] = await Promise.all([
      // The date brings the check-ins of one-day goals along.
      api.goals.list({ dateKey: today, includeArchived: true }),
      api.reminders.list().catch(() => ({ reminders: [] })),
    ]);
    return { list, checkIns, reminders };
  });

  const setStatus = useCheckInWriter({
    today,
    rows: goals.data?.checkIns ?? [],
    apply: (goalId, periodKey, next) =>
      goals.mutate((current) => ({ ...current, checkIns: withCheckIn(current.checkIns ?? [], goalId, periodKey, next) })),
  });
  const edit = useCallback((goal: ServerGoal) => setEditing({ goal }), []);

  const links = useGoalLinks();
  const auto = new Set(links.map((link) => link.goalId));
  const all = goals.data?.list ?? [];
  const reminders = goals.data?.reminders ?? [];
  const scoped = selected ? all.filter((goal) => goal.collectionId === selected) : all;
  const active = scoped.filter((goal) => isOpenGoal(goal, today));
  const visible = active.filter((goal) => repeatOf(goal) === repeat);
  // A one-day goal ends by itself. It is not archived.
  const archived = scoped.filter((goal) => goal.archivedAt && repeatOf(goal) === repeat && !goal.onDate);
  const oneDay = oneDayGroups(repeat === 'once' ? scoped : [], today);
  const pastCount = oneDay.past.reduce((sum, group) => sum + group.goals.length, 0);
  const statuses = currentStatuses(scoped, goals.data?.checkIns ?? [], today);
  // An automatic goal may ask for several days a period; then "Once a week" would not hold for the list.
  const severalDays = links.some((link) => link.days > 1 && visible.some((goal) => goal.id === link.goalId));
  const count = (value: Repeat) => active.filter((goal) => repeatOf(goal) === value).length;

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
            <T variant="caption">{timeLabel(reminder.timeOfDay)}</T>
          </Row>
        ) : null}
      </Pressable>
    );
  };

  /** One-day goals under their day, with the same ticks as on Today. */
  const dayGroup = (group: OneDayGroup<ServerGoal>) => (
    <View key={group.dateKey} style={{ paddingTop: SPACE.lg }}>
      <T variant="label" accessibilityRole="header" style={{ paddingHorizontal: GUTTER, paddingBottom: SPACE.xs }}>
        {group.label}
      </T>
      {group.goals.map((goal, index) => {
        const reminder = reminders.find((r) => r.goalId === goal.id && r.enabled);
        return (
          <View key={goal.id}>
            {index > 0 ? <Divider inset={GUTTER} /> : null}
            <GoalCheckInRow
              goal={goal}
              status={statuses.get(goal.id)}
              onSelect={setStatus}
              onEdit={edit}
              detail={reminder && goal.onDate! >= today ? timeLabel(reminder.timeOfDay) : undefined}
            />
          </View>
        );
      })}
    </View>
  );

  return (
    <>
      <Screen
        title="Plans"
        refreshing={goals.refreshing}
        onRefresh={() => {
          goals.refresh();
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
            { value: 'once', label: `Once · ${count('once')}` },
          ]}
          value={repeat}
          onChange={setRepeat}
        />
        <T variant="caption" style={{ paddingHorizontal: GUTTER }}>
          {repeatHint(repeat, severalDays ? null : 1)}
        </T>
        <Row style={{ justifyContent: 'space-between', paddingHorizontal: GUTTER, paddingVertical: 12 }}>
          <T variant="label">{`${visible.length} active`}</T>
          <Button small icon={Plus} label="New goal" onPress={() => setEditing({})} disabled={!goals.data} />
        </Row>
        <ErrorBanner message={goals.error} onRetry={goals.reload} />
        <Divider />
        {!goals.data ? (
          goals.error ? null : (
            <Loading />
          )
        ) : visible.length === 0 ? (
          <EmptyState text={repeat === 'once' ? 'No one-day goals.' : `No ${repeat} goals yet.`} />
        ) : repeat === 'once' ? (
          oneDay.upcoming.map(dayGroup)
        ) : (
          visible.map((goal) => (
            <View key={goal.id}>
              {row(goal)}
              <Divider inset={GUTTER} />
            </View>
          ))
        )}
        {pastCount > 0 ? (
          <View style={{ paddingTop: SPACE.md }}>
            <Button
              variant="ghost"
              label={showPast ? 'Hide past' : `Show past (${pastCount})`}
              onPress={() => setShowPast((value) => !value)}
            />
            {showPast ? oneDay.past.map(dayGroup) : null}
          </View>
        ) : null}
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
          defaultRepeat={repeat}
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

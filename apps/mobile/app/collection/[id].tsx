/** One collection: sprint, streaks, its own graph and its own goals. */
import { Redirect, router, useLocalSearchParams } from 'expo-router';
import { ChevronLeft, Pencil, Plus, Trash2 } from 'lucide-react-native';
import { useCallback, useState } from 'react';
import { RefreshControl, ScrollView, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { closeModal } from '../../src/components/ModalScreen';
import {
  Button,
  Divider,
  EmptyState,
  ErrorBanner,
  IconButton,
  Loading,
  Row,
  Section,
  T,
} from '../../src/components/ui';
import { CollectionEditor, confirmDeleteCollection } from '../../src/features/collections/CollectionEditor';
import { CollectionDot, SprintProgress } from '../../src/features/collections/shared';
import { GoalCheckInRow } from '../../src/features/GoalCheckInRow';
import { GoalEditor } from '../../src/features/GoalEditor';
import { ProgressChart } from '../../src/features/ProgressChart';
import { SyncStatusStrip } from '../../src/features/SyncStatusStrip';
import { currentStatuses, useCheckInWriter, withCheckIn } from '../../src/features/useCheckInWriter';
import { api } from '../../src/lib/api';
import type { ServerGoal } from '../../src/lib/api';
import { inSession, useAuth } from '../../src/lib/auth';
import { signedDelta, trendOf } from '../../src/lib/format';
import { patchGoals } from '../../src/lib/goalList';
import { useResource, useToday } from '../../src/lib/hooks';
import { useTheme } from '../../src/lib/theme';
import { GUTTER } from '../../src/lib/tokens';

function Stat({ label, value, color }: { label: string; value: string; color?: string }) {
  return (
    <View style={{ flex: 1, gap: 2 }}>
      <T variant="heading" color={color} numberOfLines={1} adjustsFontSizeToFit>
        {value}
      </T>
      <T variant="caption">{label}</T>
    </View>
  );
}

export default function CollectionScreen() {
  const { id = '' } = useLocalSearchParams<{ id: string }>();
  const { status } = useAuth();
  const { colors, surfaces } = useTheme();
  const today = useToday();
  const insets = useSafeAreaInsets();
  const [version, setVersion] = useState(0);
  const [editing, setEditing] = useState(false);
  const [goalEditor, setGoalEditor] = useState<{ goal?: ServerGoal } | null>(null);

  const detail = useResource(`collection:${id}:${today}`, () => api.collections.get(id, { dateKey: today }));
  const reminders = useResource('collection-reminders', () => api.reminders.list());
  const data = detail.data;

  const setStatus = useCheckInWriter({
    today,
    rows: data?.checkIns ?? [],
    apply: (goalId, periodKey, next) =>
      detail.mutate((current) => ({
        ...current,
        checkIns: withCheckIn(current.checkIns, goalId, periodKey, next),
      })),
  });
  const editGoal = useCallback((goal: ServerGoal) => setGoalEditor({ goal }), []);

  const changed = () => {
    detail.reload();
    reminders.reload();
    setVersion((value) => value + 1);
  };

  if (!inSession(status)) return <Redirect href="/login" />;

  const collection = data?.collection;
  const goals = (data?.goals ?? []).filter((goal) => (goal.onDate ? goal.onDate === today : !goal.archivedAt));
  const statuses = currentStatuses(goals, data?.checkIns ?? [], today);
  const summary = data?.summary;
  const trend = trendOf(summary?.netDelta ?? 0);
  const scored = data?.points.some((point) => point.completionRate !== null);

  return (
    <View
      style={{
        flex: 1,
        backgroundColor: surfaces.canvas,
        paddingTop: insets.top,
        paddingBottom: insets.bottom,
        paddingLeft: insets.left,
        paddingRight: insets.right,
      }}
    >
      <Row style={{ justifyContent: 'space-between', paddingHorizontal: GUTTER, paddingVertical: 10 }}>
        <IconButton icon={ChevronLeft} label="Back" onPress={closeModal} />
        {collection ? (
          <Row style={{ gap: 10 }}>
            <IconButton icon={Pencil} label="Edit collection" onPress={() => setEditing(true)} />
            <IconButton
              icon={Trash2}
              label="Delete collection"
              color={colors.miss}
              onPress={() => confirmDeleteCollection(collection, closeModal)}
            />
          </Row>
        ) : null}
      </Row>

      <ScrollView
        contentContainerStyle={{ paddingBottom: 96 }}
        refreshControl={
          <RefreshControl
            refreshing={detail.refreshing}
            onRefresh={() => {
              setVersion((value) => value + 1);
              detail.refresh();
            }}
            colors={[colors.ink]}
            progressBackgroundColor={colors.sheet}
          />
        }
      >
        <ErrorBanner message={detail.error} onRetry={detail.reload} />
        {!collection || !summary ? (
          detail.error ? (
            <EmptyState
              text="This collection couldn’t be opened."
              action={<Button small label="Back to Overview" onPress={() => router.replace('/')} />}
            />
          ) : (
            <Loading />
          )
        ) : (
          <>
            <View style={{ paddingHorizontal: GUTTER, paddingBottom: 18, gap: 14 }}>
              <View style={{ gap: 4 }}>
                <Row style={{ gap: 10 }}>
                  <CollectionDot color={collection.color} size={12} />
                  <T variant="title" accessibilityRole="header" style={{ flex: 1 }}>
                    {collection.name}
                  </T>
                </Row>
                {collection.description ? <T variant="label">{collection.description}</T> : null}
              </View>
              <SprintProgress collection={collection} today={today} />
              <Row style={{ gap: 12 }}>
                <Stat label="Current streak" value={`🔥 ${summary.streakDays}d`} />
                <Stat label="Best streak" value={`${summary.bestStreakDays}d`} />
                <Stat
                  label="Net momentum"
                  value={signedDelta(summary.netDelta)}
                  color={{ climbing: colors.done, steady: undefined, declining: colors.miss }[trend]}
                />
                <Stat label="Avg score" value={scored ? `${Math.round(summary.avgCompletionRate)}%` : '—'} />
              </Row>
            </View>

            <Divider />
            <View style={{ paddingTop: 12 }}>
              <ProgressChart today={today} version={version} collectionId={id} />
            </View>

            <Divider />
            <Section
              title="Goals"
              action={<Button small icon={Plus} label="Add goal" onPress={() => setGoalEditor({})} />}
            >
              {goals.length === 0 ? (
                <EmptyState text="No goals here yet. Add one, or move a goal in from Plans." />
              ) : (
                goals.map((goal, index) => (
                  <View key={goal.id}>
                    {index > 0 ? <Divider inset={GUTTER} /> : null}
                    <GoalCheckInRow goal={goal} status={statuses.get(goal.id)} onSelect={setStatus} onEdit={editGoal} />
                  </View>
                ))
              )}
            </Section>
          </>
        )}
      </ScrollView>
      <SyncStatusStrip />

      {editing && collection ? (
        <CollectionEditor
          collection={collection}
          today={today}
          onClose={() => setEditing(false)}
          onSaved={changed}
          onDeleted={closeModal}
        />
      ) : null}
      {goalEditor ? (
        <GoalEditor
          goal={goalEditor.goal}
          reminders={(reminders.data?.reminders ?? []).filter((r) => r.goalId && r.goalId === goalEditor.goal?.id)}
          defaultRepeat="daily"
          defaultCollectionId={id}
          onClose={() => setGoalEditor(null)}
          onSaved={changed}
          applyLocally={(goalId, patch) => {
            let before: ServerGoal[] | undefined;
            detail.mutate((current) => {
              before = current.goals;
              return { ...current, goals: patchGoals(current.goals, goalId, patch) };
            });
            return () => detail.mutate((current) => (before ? { ...current, goals: before } : current));
          }}
        />
      ) : null}
    </View>
  );
}

import { STATUS_SCORE_FACTOR } from '@progress-graph/core';
import { router } from 'expo-router';
import { useEffect, useState } from 'react';
import { Pressable, View } from 'react-native';

import { Screen } from '../../src/components/Screen';
import {
  Button,
  Divider,
  EmptyState,
  ErrorBanner,
  Field,
  GUTTER,
  Loading,
  ProgressBar,
  Row,
  Section,
  T,
} from '../../src/components/ui';
import { UpdateStrip } from '../../src/features/AppUpdate';
import { CollectionEditor } from '../../src/features/collections/CollectionEditor';
import { CollectionFilter } from '../../src/features/collections/CollectionFilter';
import { CollectionRow } from '../../src/features/collections/CollectionRow';
import { useCollections } from '../../src/features/collections/useCollections';
import { GoalCheckInRow } from '../../src/features/GoalCheckInRow';
import { ProgressChart } from '../../src/features/ProgressChart';
import { currentStatuses, useCheckInWriter, withCheckIn } from '../../src/features/useCheckInWriter';
import { useStreak } from '../../src/features/useStreaks';
import { api, errorMessage } from '../../src/lib/api';
import { useAuth } from '../../src/lib/auth';
import { formatAmount, formatNumber, longDate } from '../../src/lib/format';
import { haptics, toast } from '../../src/lib/haptics';
import { useResource, useToday } from '../../src/lib/hooks';
import { usePreferences } from '../../src/lib/preferences';
import { useTheme } from '../../src/lib/theme';

function greeting(): string {
  const hour = new Date().getHours();
  if (hour < 12) return 'Good morning';
  return hour < 18 ? 'Good afternoon' : 'Good evening';
}

export default function Overview() {
  const today = useToday();
  const { user } = useAuth();
  const { colors } = useTheme();
  const { preferences } = usePreferences();
  const showNutrition = preferences.nutritionEnabled;
  const [version, setVersion] = useState(0);
  const [selected, setSelected] = useState<string | undefined>();
  const [creating, setCreating] = useState(false);

  const goals = useResource(`goals:${today}`, () => api.goals.list({ dateKey: today }));
  const collections = useCollections(today);
  const groups = collections.data?.collections;
  // Streaks over all history, independent of the chart's range.
  const { streak, reload: reloadStreak } = useStreak(today, selected, groups);
  const nutrition = useResource(`overview-nutrition:${today}:${showNutrition}`, async () =>
    showNutrition ? api.nutrition.day(today) : null,
  );
  const weight = useResource(`overview-weight:${today}:${showNutrition}`, async () =>
    showNutrition ? api.weight.history('30d') : null,
  );
  const note = useResource(`note:${today}`, () => api.notes.get(today));

  const setStatus = useCheckInWriter({
    today,
    rows: goals.data?.checkIns ?? [],
    apply: (goalId, periodKey, next) =>
      goals.mutate((data) => ({ ...data, checkIns: withCheckIn(data.checkIns ?? [], goalId, periodKey, next) })),
    settled: async () => {
      await goals.reload();
      setVersion((value) => value + 1);
      collections.reload();
      reloadStreak();
    },
  });

  // The note draft follows the server until the user starts typing.
  const [draft, setDraft] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  useEffect(() => setDraft(null), [today]);
  const saved = note.data?.note?.content ?? '';
  const dirty = draft !== null && draft !== saved;

  const saveNote = async () => {
    if (draft === null) return;
    setSaving(true);
    try {
      const { note: stored } = await api.notes.save(today, draft);
      note.mutate(() => ({ note: stored }));
      setDraft(null);
      haptics.success();
      toast('Reflection saved');
    } catch (error) {
      toast(errorMessage(error), { alert: true });
    } finally {
      setSaving(false);
    }
  };

  const refresh = () => {
    setVersion((value) => value + 1);
    goals.refresh();
    collections.reload();
    reloadStreak();
    nutrition.reload();
    weight.reload();
    note.reload();
  };

  const all = goals.data?.goals ?? [];
  const list = selected ? all.filter((goal) => goal.collectionId === selected) : all;
  const statuses = currentStatuses(all, goals.data?.checkIns ?? [], today);
  let done = 0;
  let earned = 0;
  let scored = 0;
  for (const goal of list) {
    const status = statuses.get(goal.id);
    if (!status) continue;
    if (status === 'done') done++;
    earned += goal.weight * STATUS_SCORE_FACTOR[status];
    scored += goal.weight;
  }

  const day = nutrition.data;
  const latestWeight = weight.data?.series.at(-1);
  const firstName = user?.name.trim().split(/\s+/)[0];

  return (
    <>
      <Screen
        eyebrow={longDate(today)}
        title={firstName ? `${greeting()}, ${firstName}` : greeting()}
        refreshing={goals.refreshing}
        onRefresh={refresh}
      >
        <UpdateStrip />
        <CollectionFilter
          collections={groups}
          value={selected}
          onChange={setSelected}
          onNew={() => setCreating(true)}
        />
        <ProgressChart today={today} version={version} collectionId={selected} streak={streak} />

        <Divider />
        <Section title="Collections" action={<Button small variant="ghost" label="New" onPress={() => setCreating(true)} />}>
          <ErrorBanner message={collections.error} onRetry={collections.reload} />
          {!groups ? (
            collections.error ? null : (
              <Loading />
            )
          ) : groups.length === 0 ? (
            <EmptyState text="Group goals into a sprint or routine with its own graph and streak." />
          ) : (
            groups.map((item, index) => (
              <View key={item.id}>
                {index > 0 ? <Divider inset={GUTTER} /> : null}
                <CollectionRow collection={item} />
              </View>
            ))
          )}
        </Section>

        <Divider />
        <Section
          title="Today’s goals"
          action={
            list.length > 0 ? (
              <T variant="label">{`${done}/${list.length} done${scored ? ` · ${Math.round((earned * 100) / scored)}%` : ''}`}</T>
            ) : null
          }
        >
          <ErrorBanner message={goals.error} onRetry={goals.reload} />
          {!goals.data ? (
            goals.error ? null : (
              <Loading />
            )
          ) : list.length === 0 ? (
            <EmptyState
              text={selected ? 'No goals in this collection yet.' : 'No goals yet. Add what you want to keep up with.'}
              action={<Button small label="Add a goal" onPress={() => router.navigate('/plans')} />}
            />
          ) : (
            list.map((goal, index) => (
              <View key={goal.id}>
                {index > 0 ? <Divider inset={GUTTER} /> : null}
                <GoalCheckInRow goal={goal} status={statuses.get(goal.id)} onSelect={setStatus} />
              </View>
            ))
          )}
        </Section>

        <Divider />
        <Section title="Daily reflection">
          <View style={{ paddingHorizontal: GUTTER, gap: 10, paddingBottom: 24 }}>
            <ErrorBanner message={note.error} onRetry={note.reload} />
            <Field
              multiline
              placeholder="What moved you forward today? What got in the way?"
              maxLength={10_000}
              editable={Boolean(note.data)}
              value={draft ?? saved}
              onChangeText={setDraft}
            />
            {dirty ? <Button label="Save reflection" onPress={saveNote} loading={saving} /> : null}
          </View>
        </Section>

        {showNutrition ? (
          <>
            <Divider />
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Open nutrition and weight"
              onPress={() => router.navigate('/nutrition')}
              android_ripple={{ color: colors.hairline }}
              style={{ paddingHorizontal: GUTTER, paddingVertical: 20, gap: 10 }}
            >
              <Row style={{ alignItems: 'flex-start', gap: 20 }}>
                <View style={{ flex: 1, gap: 2 }}>
                  <T variant="label">{day && day.summary.surplusCalories > 0 ? 'Over target' : 'Calories left'}</T>
                  <T variant="title" color={day && day.summary.surplusCalories > 0 ? colors.miss : undefined}>
                    {day ? formatNumber(day.summary.surplusCalories || day.summary.remainingCalories) : '—'}
                  </T>
                  <T variant="caption">
                    {day ? `${formatNumber(day.summary.protein)} / ${formatNumber(day.target.protein)} g protein` : ' '}
                  </T>
                </View>
                <View style={{ width: 1, alignSelf: 'stretch', backgroundColor: colors.hairline }} />
                <View style={{ flex: 1, gap: 2 }}>
                  <T variant="label">Body weight</T>
                  <T variant="title">{latestWeight ? `${formatAmount(latestWeight.weightKg)} kg` : '—'}</T>
                  <T variant="caption">
                    {latestWeight ? `7-day avg ${latestWeight.movingAvg7d.toFixed(1)} kg` : 'No weigh-ins yet'}
                  </T>
                </View>
              </Row>
              {day ? (
                <>
                  <ProgressBar percent={day.summary.waterPercent} />
                  <T variant="caption">{`Water ${formatNumber(day.summary.waterMl)} / ${formatNumber(day.target.waterMl)} ml`}</T>
                </>
              ) : (
                <ErrorBanner message={nutrition.error} onRetry={nutrition.reload} />
              )}
            </Pressable>
          </>
        ) : null}
      </Screen>
      {creating ? (
        <CollectionEditor
          today={today}
          onClose={() => setCreating(false)}
          onSaved={(created) => {
            collections.reload().then(() => setSelected(created.id));
          }}
        />
      ) : null}
    </>
  );
}

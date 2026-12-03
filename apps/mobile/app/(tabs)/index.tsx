import { STATUS_SCORE_FACTOR } from '@progress-graph/core';
import { router } from 'expo-router';
import { Calendar } from 'lucide-react-native';
import { useRef, useState } from 'react';
import { Pressable, View } from 'react-native';

import { CalendarModal } from '../../src/components/CalendarModal';
import { Screen } from '../../src/components/Screen';
import {
  Button,
  Divider,
  EmptyState,
  ErrorBanner,
  Field,
  Loading,
  Pill,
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
import { GoalChecklist } from '../../src/features/GoalChecklist';
import { ProgressChart } from '../../src/features/ProgressChart';
import { currentStatuses, useCheckInWriter, withCheckIn } from '../../src/features/useCheckInWriter';
import { useStreak } from '../../src/features/useStreaks';
import { api, errorMessage } from '../../src/lib/api';
import { useAuth } from '../../src/lib/auth';
import { dateLabel, formatAmount, formatNumber } from '../../src/lib/format';
import { haptics, toast } from '../../src/lib/haptics';
import { useResource, useToday } from '../../src/lib/hooks';
import { usePreferences } from '../../src/lib/preferences';
import { outbox, savedLabel } from '../../src/lib/sync';
import { useTheme } from '../../src/lib/theme';
import { GUTTER } from '../../src/lib/tokens';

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
  // Null follows today, so the screen rolls over at midnight.
  const [chosen, setChosen] = useState<string | null>(null);
  const [picking, setPicking] = useState(false);
  const dateKey = chosen ?? today;
  const past = dateKey !== today;
  const dayLabel = dateLabel(dateKey, today);
  const chooseDate = (next: string) => setChosen(next >= today ? null : next);

  // Goals, check-ins, reflection and food follow the chosen date; the graph,
  // streak and collections always describe today.
  // Another date keeps the checklist up, dimmed and inert, until its check-ins arrive.
  const goals = useResource(`goals:${dateKey}`, () => api.goals.list({ dateKey }), { keepPrevious: true });
  const collections = useCollections(today);
  const groups = collections.data?.collections;
  // Streaks over all history, independent of the chart's range.
  const { streak, reload: reloadStreak } = useStreak(today, selected, groups);
  const nutrition = useResource(
    `overview-nutrition:${dateKey}:${showNutrition}`,
    async () => (showNutrition ? api.nutrition.day(dateKey) : null),
    { keepPrevious: true },
  );
  const weight = useResource(
    `overview-weight:${today}:${showNutrition}`,
    async () => (showNutrition ? api.weight.history('30d') : null),
    { keepPrevious: true },
  );
  const note = useResource(`note:${dateKey}`, () => api.notes.get(dateKey));

  const setStatus = useCheckInWriter({
    today: dateKey,
    rows: goals.data?.checkIns ?? [],
    apply: (goalId, periodKey, next) =>
      goals.mutate((data) => ({ ...data, checkIns: withCheckIn(data.checkIns ?? [], goalId, periodKey, next) })),
  });

  // A note draft follows the server until the user starts typing. Drafts are kept
  // per date, so looking at another day doesn't discard unsaved writing.
  const [drafts, setDrafts] = useState<Record<string, string>>({});
  const draft = drafts[dateKey] ?? null;
  const shownDate = useRef(dateKey);
  shownDate.current = dateKey;
  const saved = note.data?.note?.content ?? '';
  const dirty = draft !== null && draft !== saved;

  // Saved on screen at once; if it can't be queued the writing comes back as a draft.
  const saveNote = async () => {
    if (draft === null) return;
    const previous = saved;
    note.mutate((current) => ({ note: { ...current.note, dateKey, content: draft } }));
    setDrafts(({ [dateKey]: _, ...rest }) => rest);
    haptics.success();
    try {
      await outbox.enqueue({ kind: 'note.save', dateKey, content: draft });
      toast(savedLabel('Reflection saved'));
    } catch (error) {
      // The date may have changed while storing.
      if (shownDate.current === dateKey) {
        note.mutate((current) => ({ note: { ...current.note, dateKey, content: previous } }));
      }
      setDrafts((current) => ({ ...current, [dateKey]: draft }));
      toast(errorMessage(error), { alert: true });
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
  const statuses = currentStatuses(all, goals.data?.checkIns ?? [], dateKey);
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
  // A past date shows that day's weigh-in rather than the latest one.
  const shownWeight = past ? day?.weightLog?.weightKg : latestWeight?.weightKg;
  const firstName = user?.name.trim().split(/\s+/)[0];

  return (
    <>
      <Screen
        accessory={
          <Row style={{ gap: 8, paddingBottom: 8 }}>
            <Pill
              label={dayLabel}
              selected={past}
              leading={(ink) => <Calendar size={14} color={ink} strokeWidth={2} />}
              onPress={() => setPicking(true)}
            />
            {past ? <Pill label="Today" selected={false} onPress={() => setChosen(null)} /> : null}
          </Row>
        }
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
          title={past ? `Goals · ${dayLabel}` : 'Today’s goals'}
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
            <View pointerEvents={goals.placeholder ? 'none' : 'auto'} style={{ opacity: goals.placeholder ? 0.5 : 1 }}>
              <GoalChecklist
                goals={list}
                statuses={statuses}
                onSelect={setStatus}
                past={past}
                // Laid out again when the date's own check-ins replace the placeholder.
                layoutKey={`${dateKey}:${goals.placeholder}:${selected ?? 'all'}:${version}:${list.map((goal) => goal.id).join(',')}`}
              />
            </View>
          )}
        </Section>

        <Divider />
        <Section title={past ? `Reflection · ${dayLabel}` : 'Daily reflection'}>
          <View style={{ paddingHorizontal: GUTTER, gap: 10, paddingBottom: 24 }}>
            <ErrorBanner message={note.error} onRetry={note.reload} />
            <Field
              multiline
              placeholder={`What moved you forward ${past ? 'that day' : 'today'}? What got in the way?`}
              maxLength={10_000}
              editable={Boolean(note.data)}
              value={draft ?? saved}
              onChangeText={(text) => setDrafts((current) => ({ ...current, [dateKey]: text }))}
            />
            {/* Always laid out, so the first keystroke never pushes the page down. */}
            <Button label="Save reflection" disabled={!dirty} onPress={saveNote} />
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
                  <T variant="title">{shownWeight ? `${formatAmount(shownWeight)} kg` : '—'}</T>
                  <T variant="caption">
                    {past
                      ? shownWeight
                        ? `Weigh-in on ${dayLabel}`
                        : 'No weigh-in that day'
                      : latestWeight
                        ? `7-day avg ${latestWeight.movingAvg7d.toFixed(1)} kg`
                        : 'No weigh-ins yet'}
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
      {picking ? (
        <CalendarModal selected={dateKey} today={today} onSelect={chooseDate} onClose={() => setPicking(false)} />
      ) : null}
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

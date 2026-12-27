import { STATUS_SCORE_FACTOR } from '@progress-graph/core';
import type { NoteField } from '@progress-graph/core';
import { router } from 'expo-router';
import { useRef, useState } from 'react';
import { Pressable, View } from 'react-native';

import { Screen } from '../../src/components/Screen';
import {
  Button,
  Divider,
  EmptyState,
  ErrorBanner,
  Field,
  Loading,
  ProgressBar,
  Row,
  Section,
  Segmented,
  T,
} from '../../src/components/ui';
import { UpdateStrip } from '../../src/features/AppUpdate';
import { CollectionEditor } from '../../src/features/collections/CollectionEditor';
import { CollectionFilter } from '../../src/features/collections/CollectionFilter';
import { CollectionRow } from '../../src/features/collections/CollectionRow';
import { useCollections } from '../../src/features/collections/useCollections';
import { GoalChecklist } from '../../src/features/GoalChecklist';
import { ProgressChart } from '../../src/features/ProgressChart';
import { FacesRow } from '../../src/features/social/FacesRow';
import { TodayTasks } from '../../src/features/tasks/TodayTasks';
import { useTasks } from '../../src/features/tasks/useTasks';
import { currentStatuses, useCheckInWriter, withCheckIn } from '../../src/features/useCheckInWriter';
import { useStreak } from '../../src/features/useStreaks';
import { api, errorMessage } from '../../src/lib/api';
import { useAuth } from '../../src/lib/auth';
import { formatAmount, formatNumber } from '../../src/lib/format';
import { haptics, toast } from '../../src/lib/haptics';
import { useResource, useToday } from '../../src/lib/hooks';
import { usePreferences } from '../../src/lib/preferences';
import { outbox, savedLabel } from '../../src/lib/sync';
import { useTheme } from '../../src/lib/theme';
import { GUTTER } from '../../src/lib/tokens';

const NOTE_TABS: ReadonlyArray<{ value: NoteField; label: string }> = [
  { value: 'content', label: 'Reflection' },
  { value: 'gratitude', label: 'Gratitude' },
];

const NOTE_COPY: Record<NoteField, { placeholder: string; save: string; saved: string }> = {
  content: {
    placeholder: 'What moved you forward today? What got in the way?',
    save: 'Save reflection',
    saved: 'Reflection saved',
  },
  gratitude: {
    placeholder: 'Who or what are you grateful for today?',
    save: 'Save gratitude',
    saved: 'Gratitude saved',
  },
};

function greeting(): string {
  const hour = new Date().getHours();
  if (hour < 12) return 'Good morning';
  return hour < 18 ? 'Good afternoon' : 'Good evening';
}

export default function Overview() {
  const today = useToday();
  const { account } = useAuth();
  const { colors } = useTheme();
  const { preferences } = usePreferences();
  const showNutrition = preferences.nutritionEnabled;
  const [version, setVersion] = useState(0);
  const [selected, setSelected] = useState<string | undefined>();
  const [creating, setCreating] = useState(false);
  // Follows today, so the screen rolls over at midnight.
  const dateKey = today;

  // After midnight the checklist stays up, dimmed and inert, until the new day's check-ins arrive.
  const goals = useResource(`goals:${dateKey}`, () => api.goals.list({ dateKey }), { keepPrevious: true });
  const tasks = useTasks();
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

  // Reflection and gratitude are two entries for the same day; the tab picks which one you write.
  const [noteField, setNoteField] = useState<NoteField>('content');
  // A draft follows the server until the user starts typing. Drafts are kept per
  // date and entry, so swapping tabs or rolling over at midnight keeps unsaved writing.
  const [drafts, setDrafts] = useState<Record<string, string>>({});
  const draftKey = `${dateKey}:${noteField}`;
  const draft = drafts[draftKey] ?? null;
  const shownDate = useRef(dateKey);
  shownDate.current = dateKey;
  const saved = (noteField === 'gratitude' ? note.data?.note?.gratitude : note.data?.note?.content) ?? '';
  const dirty = draft !== null && draft !== saved;

  // Saved on screen at once; if it can't be queued the writing comes back as a draft.
  const saveNote = async () => {
    if (draft === null) return;
    const field = noteField;
    const key = draftKey;
    const previous = saved;
    const hadNoteData = note.data !== undefined;
    const show = (text: string) =>
      note.mutate((current) => ({ note: { content: '', ...current.note, dateKey, [field]: text } }));
    show(draft);
    // Keep the draft visible when today's note hasn't loaded yet (e.g. offline new day).
    if (hadNoteData) setDrafts(({ [key]: _, ...rest }) => rest);
    haptics.success();
    try {
      await outbox.enqueue({ kind: 'note.save', dateKey, content: draft, field });
      toast(savedLabel(NOTE_COPY[field].saved));
    } catch (error) {
      // The date may have changed while storing.
      if (shownDate.current === dateKey) show(previous);
      setDrafts((current) => ({ ...current, [key]: draft }));
      toast(errorMessage(error), { alert: true });
    }
  };

  const refresh = () => {
    setVersion((value) => value + 1);
    goals.refresh();
    tasks.reload();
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
  const firstName = account?.name.trim().split(/\s+/)[0];

  return (
    <>
      <Screen
        title={firstName ? `${greeting()}, ${firstName}` : greeting()}
        compactTitle
        refreshing={goals.refreshing}
        onRefresh={refresh}
      >
        <UpdateStrip />
        <FacesRow />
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

        <TodayTasks today={today} state={tasks} />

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
            <View pointerEvents={goals.placeholder ? 'none' : 'auto'} style={{ opacity: goals.placeholder ? 0.5 : 1 }}>
              <GoalChecklist
                goals={list}
                statuses={statuses}
                onSelect={setStatus}
                // Laid out again when the date's own check-ins replace the placeholder.
                layoutKey={`${dateKey}:${goals.placeholder}:${selected ?? 'all'}:${version}:${list.map((goal) => goal.id).join(',')}`}
              />
            </View>
          )}
        </Section>

        <Divider />
        <Section title="Daily reflection">
          <View style={{ paddingHorizontal: GUTTER, gap: 10, paddingBottom: 24 }}>
            <ErrorBanner message={note.error} onRetry={note.reload} />
            <Segmented options={NOTE_TABS} value={noteField} onChange={setNoteField} />
            <Field
              multiline
              placeholder={NOTE_COPY[noteField].placeholder}
              maxLength={10_000}
              editable={Boolean(note.data)}
              value={draft ?? saved}
              onChangeText={(text) => setDrafts((current) => ({ ...current, [draftKey]: text }))}
            />
            {/* Always laid out, so the first keystroke never pushes the page down. */}
            <Button label={NOTE_COPY[noteField].save} disabled={!dirty} onPress={saveNote} />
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
                    {latestWeight
                      ? `7-day avg ${latestWeight.movingAvg7d.toFixed(1)} kg`
                      : day
                        ? 'No weigh-ins yet'
                        : nutrition.error
                          ? 'Couldn’t load'
                          : ' '}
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

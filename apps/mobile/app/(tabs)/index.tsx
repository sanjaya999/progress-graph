import { STATUS_SCORE_FACTOR } from '@progress-graph/core';
import type { NoteField } from '@progress-graph/core';
import { router } from 'expo-router';
import { BookOpen, ChevronRight, Utensils } from 'lucide-react-native';
import { useRef, useState } from 'react';
import { Pressable, View } from 'react-native';

import { Screen } from '../../src/components/Screen';
import {
  Button,
  Divider,
  EmptyState,
  ErrorBanner,
  Field,
  ListRow,
  Loading,
  Row,
  Segmented,
  Sheet,
  T,
} from '../../src/components/ui';
import { UpdateStrip } from '../../src/features/AppUpdate';
import { CollectionFilter } from '../../src/features/collections/CollectionFilter';
import { useCollections } from '../../src/features/collections/useCollections';
import { GoalChecklist } from '../../src/features/GoalChecklist';
import { ProgressChart } from '../../src/features/ProgressChart';
import { currentStatuses, useCheckInWriter, withCheckIn } from '../../src/features/useCheckInWriter';
import { useStreak } from '../../src/features/useStreaks';
import { api, errorMessage } from '../../src/lib/api';
import { longDate } from '../../src/lib/format';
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

export default function Overview() {
  const today = useToday();
  const { colors } = useTheme();
  const { preferences } = usePreferences();
  const showNutrition = preferences.nutritionEnabled;
  const [version, setVersion] = useState(0);
  const [selected, setSelected] = useState<string | undefined>();
  const [sheet, setSheet] = useState<'progress' | 'journal' | null>(null);
  // Follows today, so the screen rolls over at midnight.
  const dateKey = today;

  // After midnight the checklist stays up, dimmed and inert, until the new day's check-ins arrive.
  const goals = useResource(`goals:${dateKey}`, () => api.goals.list({ dateKey }), { keepPrevious: true });
  const collections = useCollections(today);
  const groups = collections.data?.collections;
  // Streaks over all history, independent of the chart's range.
  const { momentum, streak, reload: reloadStreak } = useStreak(today, selected, groups);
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
    collections.reload();
    reloadStreak();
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

  return (
    <>
      <Screen title="Today" refreshing={goals.refreshing} onRefresh={refresh}>
        <T variant="label" style={{ paddingHorizontal: GUTTER }}>{longDate(today)}</T>
        <CollectionFilter collections={groups} value={selected} onChange={setSelected} />
        <Pressable
          accessibilityRole="button"
          accessibilityHint="Open progress chart"
          onPress={() => setSheet('progress')}
          android_ripple={{ color: colors.hairline }}
          style={{ paddingHorizontal: GUTTER, paddingVertical: 14 }}
        >
          <Row style={{ gap: 12 }}>
            <View style={{ flex: 1 }}>
              <T variant="label">All-time momentum</T>
              <T variant="title">{momentum?.toFixed(1) ?? '—'}</T>
            </View>
            {list.length ? (
              <View style={{ alignItems: 'flex-end' }}>
                <T variant="strong">{`${done}/${list.length} done`}</T>
                {scored ? <T variant="label">{`Score ${Math.round((earned * 100) / scored)}%`}</T> : null}
              </View>
            ) : null}
            <ChevronRight size={20} color={colors.ink2} />
          </Row>
        </Pressable>
        <Divider />
        <ErrorBanner message={collections.error} onRetry={collections.reload} />
        <ErrorBanner message={goals.error} onRetry={goals.reload} />
        {!goals.data ? (
          goals.error ? null : (
            <Loading />
          )
        ) : list.length === 0 ? (
          <EmptyState
            text={selected ? 'No goals in this collection yet.' : 'No goals yet.'}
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
        <Divider />
        <ListRow icon={BookOpen} title="Journal" detail="Reflection and gratitude" onPress={() => setSheet('journal')} />
        {showNutrition ? (
          <ListRow icon={Utensils} title="Nutrition" onPress={() => router.navigate('/nutrition')} />
        ) : null}
        <UpdateStrip />
      </Screen>
      {sheet === 'progress' ? (
        <Sheet visible full title="Progress" onClose={() => setSheet(null)}>
          <View style={{ marginHorizontal: -GUTTER }}>
            <ProgressChart today={today} version={version} collectionId={selected} streak={streak} />
          </View>
        </Sheet>
      ) : null}
      {sheet === 'journal' ? (
        <Sheet visible title="Journal" onClose={() => setSheet(null)}>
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
        </Sheet>
      ) : null}
    </>
  );
}

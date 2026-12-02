import { getPeriodKeyForCadence, STATUS_SCORE_FACTOR } from '@progress-graph/core';
import type { Goal, RecordedCheckInStatus } from '@progress-graph/core';
import { router } from 'expo-router';
import { useCallback, useEffect, useRef, useState } from 'react';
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
import { GoalCheckInRow } from '../../src/features/GoalCheckInRow';
import { ProgressChart } from '../../src/features/ProgressChart';
import { api, errorMessage } from '../../src/lib/api';
import type { ServerCheckIn } from '../../src/lib/api';
import { useAuth } from '../../src/lib/auth';
import { formatAmount, formatNumber, longDate } from '../../src/lib/format';
import { haptics, toast } from '../../src/lib/haptics';
import { useResource, useToday } from '../../src/lib/hooks';
import { useTheme } from '../../src/lib/theme';
import { scheduleWidgetRefresh } from '../../src/widgets/refreshWidgets';

function greeting(): string {
  const hour = new Date().getHours();
  if (hour < 12) return 'Good morning';
  return hour < 18 ? 'Good afternoon' : 'Good evening';
}

export default function Overview() {
  const today = useToday();
  const { user } = useAuth();
  const { colors } = useTheme();
  const [version, setVersion] = useState(0);

  const goals = useResource(`goals:${today}`, () => api.goals.list({ dateKey: today }));
  const nutrition = useResource(`overview-nutrition:${today}`, () => api.nutrition.day(today));
  const weight = useResource(`overview-weight:${today}`, () => api.weight.history('30d'));
  const note = useResource(`note:${today}`, () => api.notes.get(today));

  // Writes for one goal run in order, so quick re-taps can't land out of order.
  const queues = useRef(new Map<string, Promise<void>>());
  const pending = useRef(0);

  const setStatus = useCallback(
    (goal: Goal, tapped: RecordedCheckInStatus, current: ServerCheckIn | undefined) => {
      const periodKey = getPeriodKeyForCadence(today, goal.cadence);
      const next = current?.status === tapped ? undefined : tapped;
      haptics.tap();
      goals.mutate((data) => {
        const others = (data.checkIns ?? []).filter((row) => row.goalId !== goal.id);
        return {
          ...data,
          checkIns: next
            ? [...others, { ...current, id: current?.id ?? `pending-${goal.id}`, goalId: goal.id, periodKey, status: next }]
            : others,
        };
      });

      pending.current++;
      const write = async () => {
        try {
          if (next) {
            await api.checkIns.upsert({
              goalId: goal.id,
              periodKey,
              status: next,
              // The endpoint clears the note when it's omitted.
              note: current?.note ?? undefined,
            });
          } else {
            await api.checkIns.remove(goal.id, periodKey);
          }
        } catch (error) {
          haptics.error();
          toast(errorMessage(error));
        } finally {
          pending.current--;
          if (pending.current === 0) {
            await goals.reload();
            setVersion((value) => value + 1);
            scheduleWidgetRefresh();
          }
        }
      };
      const queued = (queues.current.get(goal.id) ?? Promise.resolve()).then(write);
      queues.current.set(goal.id, queued);
    },
    [goals, today],
  );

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
      toast(errorMessage(error));
    } finally {
      setSaving(false);
    }
  };

  const refresh = () => {
    setVersion((value) => value + 1);
    goals.refresh();
    nutrition.reload();
    weight.reload();
    note.reload();
  };

  const list = goals.data?.goals ?? [];
  const checkIns = new Map((goals.data?.checkIns ?? []).map((row) => [row.goalId, row]));
  let done = 0;
  let earned = 0;
  let scored = 0;
  for (const goal of list) {
    const status = checkIns.get(goal.id)?.status;
    if (!status) continue;
    if (status === 'done') done++;
    earned += goal.weight * STATUS_SCORE_FACTOR[status];
    scored += goal.weight;
  }

  const day = nutrition.data;
  const latestWeight = weight.data?.series.at(-1);
  const firstName = user?.name.trim().split(/\s+/)[0];

  return (
    <Screen
      eyebrow={longDate(today)}
      title={firstName ? `${greeting()}, ${firstName}` : greeting()}
      refreshing={goals.refreshing}
      onRefresh={refresh}
    >
      <UpdateStrip />
      <ProgressChart today={today} version={version} />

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
            text="No goals yet. Add what you want to keep up with."
            action={<Button small label="Add a goal" onPress={() => router.navigate('/plans')} />}
          />
        ) : (
          list.map((goal, index) => (
            <View key={goal.id}>
              {index > 0 ? <Divider inset={GUTTER} /> : null}
              <GoalCheckInRow
                goal={goal}
                status={checkIns.get(goal.id)?.status}
                onSelect={(status) => setStatus(goal, status, checkIns.get(goal.id))}
              />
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
            <T
              variant="title"
              color={day && day.summary.surplusCalories > 0 ? colors.miss : undefined}
            >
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
    </Screen>
  );
}

/** The Screen time screen's views: permission, day, week, one app, and the daily limit. */
import { formatDateKey } from '@progress-graph/core';
import { ChevronLeft, ChevronRight } from 'lucide-react-native';
import { useEffect, useMemo, useState } from 'react';
import { Pressable, View } from 'react-native';

import { Button, Divider, EmptyState, IconButton, PillRow, ProgressBar, Row, Section, Segmented, T } from '../../components/ui';
import type { NativeAppInfo } from '../../../modules/screen-time';
import { ScreenTime } from '../../../modules/screen-time';
import { longDate } from '../../lib/format';
import { errorMessage } from '../../lib/api';
import { haptics, toast } from '../../lib/haptics';
import {
  CLEAN_MORNING_MS,
  DISTRACTING_CATEGORIES,
  LIMIT_PRESETS_MS,
  byHour,
  categoryName,
  categoryTotals,
  clip,
  dayRange,
  dayRanges,
  dayStats,
  formatClock,
  formatDuration,
  habits,
  hourLabel,
  hourTick,
  limitHistory,
  limitStatus,
  limitUsedMs,
  weekStats,
} from '../../lib/screenTime';
import type { DayStats, DaySummary, LimitScope, Range, Usage, Visit } from '../../lib/screenTime';
import { useTheme } from '../../lib/theme';
import { GUTTER, RADIUS, SPACE } from '../../lib/tokens';
import { AppIcon, AppRow, CategoryStrip, DeltaPill, Stats, UsageBars } from './parts';
import { createLimitGoal, goalTitle, readLimitGoal, unlinkLimitGoal } from './limitGoal';
import type { LimitGoalLink } from './limitGoal';
import { useImpact } from './useImpact';
import { WINDOW_DAYS, appLabel } from './useScreenTime';

type Apps = Record<string, NativeAppInfo>;

const HOUR_TICKS = { 0: hourTick(0), 6: hourTick(6), 12: hourTick(12), 18: hourTick(18) };
const APPS_SHOWN = 8;
const VISITS_SHOWN = 12;
const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

const toMinutes = (ms: number) => ms / 60_000;
const weekday = (time: number) => WEEKDAYS[new Date(time).getDay()];

function dayName(range: Range, now: number): string {
  const today = dayRange(new Date(now)).start;
  if (range.start === today) return 'Today';
  if (range.start === dayRange(new Date(today - 1)).start) return 'Yesterday';
  return longDate(formatDateKey(new Date(range.start)));
}

function ShowMore({ shown, total, onPress }: { shown: number; total: number; onPress: () => void }) {
  const { colors } = useTheme();
  if (total <= shown) return null;
  return (
    <Pressable accessibilityRole="button" onPress={onPress} style={{ alignItems: 'center', paddingVertical: SPACE.md }}>
      <T variant="label" color={colors.primary} style={{ fontWeight: '600' }}>
        Show all {total}
      </T>
    </Pressable>
  );
}

export function PermissionView() {
  const { colors, surfaces } = useTheme();
  const steps = [
    'Tap Allow usage access.',
    'Find Progress Graph and turn on Permit usage access.',
    'Come back here. Your screen time is already waiting.',
  ];
  return (
    <View style={{ paddingHorizontal: GUTTER, paddingTop: SPACE.lg, gap: SPACE.lg }}>
      <T variant="title">See where your day goes</T>
      <T muted>Time in each app, every unlock, your busiest hours, a visit-by-visit timeline and a daily limit.</T>
      <View style={{ gap: SPACE.md }}>
        {steps.map((step, index) => (
          <Row key={step} style={{ gap: SPACE.md, alignItems: 'flex-start' }}>
            <View
              style={{
                width: 26,
                height: 26,
                borderRadius: RADIUS.pill,
                backgroundColor: surfaces.sunken,
                alignItems: 'center',
                justifyContent: 'center',
              }}
            >
              <T variant="label" muted={false} style={{ fontWeight: '700' }}>
                {index + 1}
              </T>
            </View>
            <T style={{ flex: 1, paddingTop: 2 }}>{step}</T>
          </Row>
        ))}
      </View>
      <T variant="caption" color={colors.ink2}>
        Android keeps this record on your phone. Progress Graph reads it there and never uploads it.
      </T>
      <Button label="Allow usage access" onPress={ScreenTime.openAccessSettings} />
    </View>
  );
}

/** Today's bar against the limit, with the words for where it stands. */
function LimitMeter({ usedMs, limitMs, live, scope }: { usedMs: number; limitMs: number; live: boolean; scope: LimitScope }) {
  const { colors } = useTheme();
  const status = limitStatus(usedMs, limitMs);
  const color = status.kind === 'over' ? colors.miss : status.kind === 'near' ? colors.semi : colors.primary;
  const limit = scope === 'all' ? formatDuration(limitMs) : `${formatDuration(limitMs)} distracting-app`;
  const text =
    status.kind === 'over'
      ? `Over your ${limit} limit by ${formatDuration(status.overMs)}`
      : live
        ? `${formatDuration(status.remainingMs)} left of your ${limit} limit`
        : `Stayed under your ${limit} limit by ${formatDuration(status.remainingMs)}`;
  return (
    <View style={{ paddingHorizontal: GUTTER, gap: SPACE.sm }}>
      <ProgressBar percent={Math.min(100, status.percent)} color={color} height={8} />
      <Row style={{ justifyContent: 'space-between', gap: SPACE.md }}>
        <T variant="label" color={status.kind === 'over' ? colors.miss : colors.ink} style={{ flex: 1 }}>
          {text}
        </T>
        <T variant="label">{Math.round(status.percent)}%</T>
      </Row>
    </View>
  );
}

/** The limit's pills: Off, then the presets. Changing it is instant and kept on the phone. */
export function LimitPicker({ limitMs, onChange }: { limitMs: number | null; onChange: (limitMs: number | null) => void }) {
  const options = useMemo(
    () => [{ value: 'off', label: 'Off' }, ...LIMIT_PRESETS_MS.map((ms) => ({ value: String(ms), label: formatDuration(ms) }))],
    [],
  );
  return (
    <PillRow
      options={options}
      value={limitMs === null ? 'off' : String(limitMs)}
      onChange={(value) => onChange(value === 'off' ? null : Number(value))}
    />
  );
}

const SCOPES = [
  { value: 'all', label: 'All apps' },
  { value: 'distracting', label: 'Social, video, games' },
] as const;

/** Makes staying under the limit a daily goal, checked in from the phone's record. */
function LimitGoalRow({ limitMs, scope }: { limitMs: number; scope: LimitScope }) {
  const { colors } = useTheme();
  const [link, setLink] = useState<LimitGoalLink | null | undefined>(undefined);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    readLimitGoal().then(setLink);
  }, []);
  if (link === undefined) return null;
  const track = async () => {
    setBusy(true);
    try {
      setLink(await createLimitGoal(limitMs, scope));
      haptics.success();
      toast(`Added "${goalTitle(limitMs, scope)}" to your daily goals`);
    } catch (error) {
      haptics.error();
      toast(errorMessage(error), { alert: true });
    } finally {
      setBusy(false);
    }
  };
  return (
    <View style={{ paddingHorizontal: GUTTER, paddingTop: SPACE.sm, gap: SPACE.sm }}>
      {link ? (
        <Row style={{ gap: SPACE.md }}>
          <T variant="label" style={{ flex: 1 }}>
            Counts toward your streak and Momentum Index as a daily goal: done when you stay under, missed when you go over.
          </T>
          <Pressable
            accessibilityRole="button"
            hitSlop={8}
            onPress={() => {
              void unlinkLimitGoal();
              setLink(null);
            }}
          >
            <T variant="label" color={colors.primary} style={{ fontWeight: '600' }}>
              Stop
            </T>
          </Pressable>
        </Row>
      ) : (
        <Button
          small
          variant="secondary"
          label="Track as a daily goal"
          loading={busy}
          onPress={() => void track()}
        />
      )}
    </View>
  );
}

function DayNav({ label, back, forward }: { label: string; back: (() => void) | null; forward: (() => void) | null }) {
  return (
    <Row style={{ justifyContent: 'space-between', paddingHorizontal: GUTTER, paddingVertical: SPACE.md }}>
      <View style={{ opacity: back ? 1 : 0.3 }} pointerEvents={back ? 'auto' : 'none'}>
        <IconButton icon={ChevronLeft} label="Previous day" size={36} onPress={() => back?.()} />
      </View>
      <T variant="strong">{label}</T>
      <View style={{ opacity: forward ? 1 : 0.3 }} pointerEvents={forward ? 'auto' : 'none'}>
        <IconButton icon={ChevronRight} label="Next day" size={36} onPress={() => forward?.()} />
      </View>
    </Row>
  );
}

function AppList({ stats, apps, onOpen, detail }: {
  stats: DayStats['apps'];
  apps: Apps;
  onOpen: (app: string) => void;
  detail?: (ms: number) => string;
}) {
  const [all, setAll] = useState(false);
  const shown = all ? stats : stats.slice(0, APPS_SHOWN);
  return (
    <>
      {shown.map((total) => (
        <AppRow
          key={total.app}
          total={total}
          info={apps[total.app]}
          label={appLabel(apps, total.app)}
          topMs={stats[0]?.ms ?? 0}
          detail={detail ? `${categoryName(apps[total.app]?.category)} · ${detail(total.ms)}` : undefined}
          onPress={() => onOpen(total.app)}
        />
      ))}
      {all ? null : <ShowMore shown={APPS_SHOWN} total={stats.length} onPress={() => setAll(true)} />}
    </>
  );
}

function VisitRow({ visit, apps, withDay, onPress }: { visit: Visit; apps: Apps; withDay?: boolean; onPress?: () => void }) {
  const { colors } = useTheme();
  const label = appLabel(apps, visit.app);
  return (
    <Pressable
      accessibilityRole={onPress ? 'button' : undefined}
      disabled={!onPress}
      onPress={onPress}
      android_ripple={{ color: colors.hairline }}
      style={{ flexDirection: 'row', alignItems: 'center', gap: SPACE.md, paddingHorizontal: GUTTER, paddingVertical: SPACE.sm }}
    >
      <AppIcon info={apps[visit.app]} label={label} size={24} />
      <View style={{ flex: 1, minWidth: 0 }}>
        <T numberOfLines={1}>{label}</T>
        <T variant="caption">
          {withDay ? `${weekday(visit.start)} ` : ''}
          {formatClock(visit.start)} – {formatClock(visit.end)}
        </T>
      </View>
      <T variant="strong">{formatDuration(visit.end - visit.start)}</T>
    </Pressable>
  );
}

const distracting = (apps: Apps) => (app: string) => DISTRACTING_CATEGORIES.has(apps[app]?.category ?? -1);

function HabitsBlock({ usage, day, apps }: { usage: Usage; day: DayStats; apps: Apps }) {
  const found = habits(usage, day, distracting(apps));
  const morning = found.morning;
  let story = 'No pickup yet today.';
  if (morning) {
    const first = morning.firstApp ? `, first app ${appLabel(apps, morning.firstApp)}` : '';
    const lead = `First pickup ${formatClock(morning.pickup)}${first}.`;
    if (!morning.distraction) story = `${lead} No social, video or game apps since. A clean day so far.`;
    else {
      const wait = formatDuration(morning.distraction.start - morning.pickup);
      const name = appLabel(apps, morning.distraction.app);
      story = morning.clean
        ? `${lead} ${name} waited ${wait}: a clean morning.`
        : `${lead} ${name} came ${wait} after waking. Holding off ${formatDuration(CLEAN_MORNING_MS)} makes a clean morning.`;
    }
  }
  return (
    <View style={{ gap: SPACE.lg }}>
      <Stats
        items={[
          { label: 'Quick checks', value: String(found.quickChecks) },
          { label: 'Longest break', value: found.longestBreakMs ? formatDuration(found.longestBreakMs) : '—' },
          { label: '11 PM – 5 AM', value: formatDuration(found.nightMs) },
        ]}
      />
      <T style={{ paddingHorizontal: GUTTER }}>{story}</T>
      <T style={{ paddingHorizontal: GUTTER }}>
        {found.longScrolls.length
          ? `${found.longScrolls.length} long ${found.longScrolls.length === 1 ? 'scroll' : 'scrolls'} of 20 minutes or more: ${found.longScrolls
              .slice(0, 3)
              .map((visit) => `${appLabel(apps, visit.app)} ${formatDuration(visit.end - visit.start)} at ${formatClock(visit.start)}`)
              .join(', ')}.`
          : 'No long scrolls: no social, video or game app held you for 20 minutes straight.'}
      </T>
      <T variant="caption" style={{ paddingHorizontal: GUTTER }}>
        A quick check is an unlock put away within a minute. The longest break is the widest gap between uses, from the first to the last of the day.
      </T>
    </View>
  );
}

export function DayView({
  usage,
  apps,
  now,
  offset,
  setOffset,
  limitMs,
  setLimit,
  scope,
  setScope,
  onOpenApp,
}: {
  usage: Usage;
  apps: Apps;
  now: number;
  offset: number;
  setOffset: (offset: number) => void;
  limitMs: number | null;
  setLimit: (limitMs: number | null) => void;
  scope: LimitScope;
  setScope: (scope: LimitScope) => void;
  onOpenApp: (app: string) => void;
}) {
  const [allVisits, setAllVisits] = useState(false);
  const { day, yesterday, average, canGoBack } = useMemo(() => {
    const date = new Date(now);
    date.setDate(date.getDate() - offset);
    const before = new Date(date);
    before.setDate(before.getDate() - 1);
    const prior = weekStats(usage, dayRanges(before, 7), now);
    return {
      day: dayStats(usage, dayRange(date)),
      yesterday: dayStats(usage, dayRange(before)),
      average: prior.averageMs,
      canGoBack: offset < WINDOW_DAYS - 1 && dayStats(usage, dayRange(before)).hasData,
    };
  }, [usage, now, offset]);

  const nav = (
    <DayNav
      label={dayName(day.range, now)}
      back={canGoBack ? () => setOffset(offset + 1) : null}
      forward={offset > 0 ? () => setOffset(offset - 1) : null}
    />
  );
  if (!day.hasData) {
    return (
      <>
        {nav}
        <EmptyState text="Android keeps about a week of screen time. This day is older than its record." />
      </>
    );
  }

  const peak = day.hours.indexOf(Math.max(...day.hours));
  const live = offset === 0;
  const visits = [...day.visits].reverse();
  return (
    <>
      {nav}
      <View style={{ paddingHorizontal: GUTTER, gap: SPACE.xs }}>
        <T variant="hero" accessibilityLabel={`${formatDuration(day.totalMs)} of screen time`}>
          {formatDuration(day.totalMs)}
        </T>
        {yesterday.hasData ? (
          <DeltaPill
            deltaMs={day.totalMs - yesterday.totalMs}
            against={`vs ${offset === 0 ? 'yesterday' : 'the day before'}${average ? ` · ${formatDuration(average)} daily average` : ''}`}
          />
        ) : null}
      </View>
      <View style={{ paddingTop: SPACE.xl }}>
        <Stats
          items={[
            { label: 'Unlocks', value: String(day.unlocks) },
            { label: 'First pickup', value: day.firstPickup ? formatClock(day.firstPickup) : '—' },
            { label: 'Longest visit', value: day.longest ? formatDuration(day.longest.end - day.longest.start) : '—' },
          ]}
        />
      </View>

      <Section title="Daily limit">
        {limitMs ? (
          <View style={{ paddingBottom: SPACE.sm }}>
            <LimitMeter usedMs={limitUsedMs(day, scope, distracting(apps))} limitMs={limitMs} live={live} scope={scope} />
          </View>
        ) : (
          <T muted style={{ paddingHorizontal: GUTTER, paddingBottom: SPACE.xs }}>
            Pick how long you want to be on your phone each day. You get a notification 15 minutes before and when you go over.
          </T>
        )}
        <LimitPicker limitMs={limitMs} onChange={setLimit} />
        {limitMs ? (
          <>
            <View style={{ paddingHorizontal: GUTTER, paddingTop: SPACE.xs, paddingBottom: SPACE.sm }}>
              <Segmented options={SCOPES} value={scope} onChange={setScope} />
            </View>
            <LimitGoalRow limitMs={limitMs} scope={scope} />
          </>
        ) : null}
      </Section>

      <Divider />
      <Section title="By hour">
        <UsageBars
          values={day.hours.map(toMinutes)}
          ticks={HOUR_TICKS}
          rest={day.totalMs ? `Busiest ${hourLabel(peak)} · ${formatDuration(day.hours[peak])}` : 'No screen time yet'}
          describe={(hour) => `${hourLabel(hour)} · ${formatDuration(day.hours[hour])}`}
        />
      </Section>

      <Divider />
      <Section title="Habits">
        <HabitsBlock usage={usage} day={day} apps={apps} />
      </Section>

      {day.apps.length ? (
        <>
          <Divider />
          <Section title="Where it went">
            <CategoryStrip categories={categoryTotals(day.apps, (app) => apps[app]?.category)} />
          </Section>
          <Divider />
          <Section title="Apps" action={<T variant="label">{day.apps.length} used</T>}>
            <AppList stats={day.apps} apps={apps} onOpen={onOpenApp} />
          </Section>
          <Divider />
          <Section title="Timeline" action={<T variant="label">{day.visits.length} visits</T>}>
            {(allVisits ? visits : visits.slice(0, VISITS_SHOWN)).map((visit) => (
              <VisitRow key={`${visit.app}-${visit.start}`} visit={visit} apps={apps} onPress={() => onOpenApp(visit.app)} />
            ))}
            {allVisits ? null : <ShowMore shown={VISITS_SHOWN} total={visits.length} onPress={() => setAllVisits(true)} />}
          </Section>
        </>
      ) : null}
    </>
  );
}

/** The plain-words read of the week against the limit. */
function limitSummary(
  days: DayStats[],
  limitMs: number,
  now: number,
  used: (day: DayStats) => number,
): { stats: Array<{ label: string; value: string }>; text: string } {
  const history = limitHistory(days, limitMs, now, used);
  const limit = formatDuration(limitMs);
  const over = history.daysKnown - history.daysUnder;
  const text =
    history.daysKnown === 0
      ? 'No record yet this week.'
      : over === 0
        ? `You stayed under ${limit} every day this week.`
        : `You stayed under ${limit} on ${history.daysUnder} of ${history.daysKnown} days. On the ${over} ${over === 1 ? 'day' : 'days'} you went over, it was by ${formatDuration(history.averageOverMs)} on average.`;
  return {
    text,
    stats: [
      { label: 'Days under', value: `${history.daysUnder}/${history.daysKnown}` },
      { label: 'In a row', value: `${history.streak} ${history.streak === 1 ? 'day' : 'days'}` },
      { label: 'Usual overrun', value: history.averageOverMs ? formatDuration(history.averageOverMs) : '—' },
    ],
  };
}

/** Goal completion on calmer days against busier ones, or what it still needs. */
function ImpactBlock({ history, limitMs }: { history: Record<string, DaySummary>; limitMs: number | null }) {
  const { colors } = useTheme();
  const state = useImpact(history, limitMs);
  if (state.status === 'loading') return null;
  if (state.status === 'error') {
    return (
      <T muted style={{ paddingHorizontal: GUTTER }}>
        Your goals could not be loaded. This comparison needs them.
      </T>
    );
  }
  const { impact: found, days } = state;
  if (!found) {
    return (
      <T muted style={{ paddingHorizontal: GUTTER }}>
        {days === 0
          ? 'Once you have daily goals and a few days of screen time kept, this shows how phone time and your goals move together.'
          : `${days} ${days === 1 ? 'day' : 'days'} so far. It needs at least 3 calmer and 3 busier days to compare fairly.`}
      </T>
    );
  }
  const split = formatDuration(found.splitMs);
  const rows = [
    { label: `Under ${split}`, side: found.calm },
    { label: `${split} or more`, side: found.busy },
  ];
  const gap = found.calm.percent - found.busy.percent;
  return (
    <View style={{ paddingHorizontal: GUTTER, gap: SPACE.lg }}>
      {rows.map((row) => (
        <View key={row.label} style={{ gap: SPACE.xs }}>
          <Row style={{ justifyContent: 'space-between' }}>
            <T variant="label" muted={false}>
              {row.label} · {row.side.days} days
            </T>
            <T variant="strong">{row.side.percent}%</T>
          </Row>
          <ProgressBar percent={row.side.percent} height={8} color={colors.primary} />
        </View>
      ))}
      <T>
        {Math.abs(gap) < 5
          ? `Your daily goals go about the same on calmer and busier phone days (${found.calm.percent}% and ${found.busy.percent}%).`
          : gap > 0
            ? `On days under ${split} you finish ${found.calm.percent}% of your daily goals. On busier days, ${found.busy.percent}%.`
            : `Busier phone days have gone slightly better for your goals so far: ${found.busy.percent}% against ${found.calm.percent}%.`}
      </T>
      <T variant="caption">
        Split {found.byLimit ? 'at your daily limit' : 'at your middle day'}. Days you used the phone together with goal check-ins; a pattern, not proof of cause.
      </T>
    </View>
  );
}

export function WeekView({
  usage,
  apps,
  now,
  limitMs,
  scope,
  history,
  onOpenApp,
}: {
  usage: Usage;
  apps: Apps;
  now: number;
  limitMs: number | null;
  scope: LimitScope;
  history: Record<string, DaySummary>;
  onOpenApp: (app: string) => void;
}) {
  const week = useMemo(() => weekStats(usage, dayRanges(new Date(now), 7), now), [usage, now]);
  const known = week.days.filter((day) => day.hasData).length;
  const mornings = week.days.filter((day) => day.hasData && day.firstPickup !== null);
  const clean = mornings.filter((day) => habits(usage, day, distracting(apps)).morning?.clean).length;
  const first = week.days[0].range.start;
  const last = week.days[week.days.length - 1].range.start;
  const label = `${longDate(formatDateKey(new Date(first)))} – ${longDate(formatDateKey(new Date(last)))}`;
  const ticks = Object.fromEntries(week.days.map((day, index) => [index, weekday(day.range.start)]));
  const used = (day: DayStats) => limitUsedMs(day, scope, distracting(apps));
  // Bars show what the limit counts, so the line and the bars measure the same thing.
  const measured = limitMs && scope === 'distracting' ? used : (day: DayStats) => day.totalMs;
  const summary = limitMs ? limitSummary(week.days, limitMs, now, used) : null;

  return (
    <>
      <View style={{ paddingHorizontal: GUTTER, paddingVertical: SPACE.md }}>
        <T variant="label">{label}</T>
      </View>
      <View style={{ paddingHorizontal: GUTTER, gap: SPACE.xs }}>
        <T variant="hero">{formatDuration(week.averageMs)}</T>
        <T variant="label">
          Daily average · {formatDuration(week.totalMs)} over {known} {known === 1 ? 'day' : 'days'}
        </T>
      </View>
      <View style={{ paddingTop: SPACE.xl }}>
        <UsageBars
          values={week.days.map((day) => toMinutes(measured(day)))}
          ticks={ticks}
          gap={10}
          height={140}
          target={limitMs ? toMinutes(limitMs) : null}
          over={(index) => limitMs !== null && used(week.days[index]) >= limitMs}
          dim={(index) => !week.days[index].hasData}
          rest={
            limitMs
              ? `${scope === 'distracting' ? 'Social, video and games · line' : 'Line'} at your ${formatDuration(limitMs)} limit`
              : 'Tap a day'
          }
          describe={(index) => {
            const day = week.days[index];
            return day.hasData ? `${dayName(day.range, now)} · ${formatDuration(measured(day))}` : `${dayName(day.range, now)} · no record`;
          }}
        />
      </View>
      <View style={{ paddingTop: SPACE.xl }}>
        <Stats
          items={[
            { label: 'Unlocks', value: String(week.unlocks) },
            { label: 'Busiest day', value: week.busiest ? weekday(week.busiest.range.start) : '—' },
            { label: 'Calmest day', value: week.calmest ? weekday(week.calmest.range.start) : '—' },
          ]}
        />
      </View>
      <View style={{ paddingTop: SPACE.xl }}>
        <Stats
          items={[
            { label: 'Clean mornings', value: `${clean}/${mornings.length}` },
            { label: 'Quick checks', value: String(week.days.reduce((total, day) => total + habits(usage, day, distracting(apps)).quickChecks, 0)) },
            { label: 'Late night', value: formatDuration(week.days.reduce((total, day) => total + day.hours.slice(0, 5).reduce((a, b) => a + b, 0) + day.hours[23], 0)) },
          ]}
        />
      </View>

      <Divider />
      <Section title="Phone time and your goals">
        {/* Kept days store the whole total, so a distracting-app limit splits at the middle day instead. */}
        <ImpactBlock history={history} limitMs={scope === 'all' ? limitMs : null} />
      </Section>

      {summary ? (
        <>
          <Divider />
          <Section title="Against your limit">
            <View style={{ gap: SPACE.lg }}>
              <Stats items={summary.stats} />
              <T style={{ paddingHorizontal: GUTTER }}>{summary.text}</T>
            </View>
          </Section>
        </>
      ) : null}

      {week.apps.length ? (
        <>
          <Divider />
          <Section title="Where it went">
            <CategoryStrip categories={categoryTotals(week.apps, (app) => apps[app]?.category)} />
          </Section>
          <Divider />
          <Section title="Top apps">
            <AppList
              stats={week.apps}
              apps={apps}
              onOpen={onOpenApp}
              detail={(ms) => `${formatDuration(ms / Math.max(1, known))} a day`}
            />
          </Section>
        </>
      ) : null}
    </>
  );
}

export function AppDetail({
  app,
  apps,
  usage,
  ranges,
  now,
}: {
  app: string;
  apps: Apps;
  usage: Usage;
  /** One day, or the seven days of the week view. */
  ranges: Range[];
  now: number;
}) {
  const [all, setAll] = useState(false);
  const label = appLabel(apps, app);
  const info = apps[app];
  const oneDay = ranges.length === 1;

  const { visits, totalMs, everyoneMs, longest, chart } = useMemo(() => {
    const span = { start: ranges[0].start, end: ranges[ranges.length - 1].end };
    const mine = clip(usage.visits.filter((visit) => visit.app === app), span);
    const length = (visit: Visit) => visit.end - visit.start;
    return {
      visits: mine,
      totalMs: mine.reduce((total, visit) => total + length(visit), 0),
      everyoneMs: clip(usage.visits, span).reduce((total, visit) => total + length(visit), 0),
      longest: mine.reduce((best, visit) => Math.max(best, length(visit)), 0),
      chart:
        ranges.length === 1
          ? byHour(mine, ranges[0])
          : ranges.map((range) => clip(mine, range).reduce((total, visit) => total + length(visit), 0)),
    };
  }, [usage, app, ranges]);

  const newest = [...visits].reverse();
  const share = everyoneMs ? Math.round((totalMs / everyoneMs) * 100) : 0;
  const knownDays = ranges.filter((range) => usage.since !== null && usage.since < range.end && range.start <= now).length;
  const ticks = oneDay ? HOUR_TICKS : Object.fromEntries(ranges.map((range, index) => [index, weekday(range.start)]));

  return (
    <>
      <Row style={{ gap: SPACE.lg, paddingHorizontal: GUTTER, paddingTop: SPACE.lg }}>
        <AppIcon info={info} label={label} size={56} />
        <View style={{ flex: 1, minWidth: 0 }}>
          <T variant="title">{formatDuration(totalMs)}</T>
          <T variant="label">
            {categoryName(info?.category)} · {oneDay ? dayName(ranges[0], now) : 'last 7 days'}
          </T>
        </View>
      </Row>
      <View style={{ paddingTop: SPACE.xl, gap: SPACE.xl }}>
        <Stats
          items={[
            { label: 'Opens', value: String(visits.length) },
            { label: 'Average visit', value: visits.length ? formatDuration(totalMs / visits.length) : '—' },
            { label: 'Longest', value: longest ? formatDuration(longest) : '—' },
          ]}
        />
        <Stats
          items={
            oneDay
              ? [
                  { label: 'First used', value: visits.length ? formatClock(visits[0].start) : '—' },
                  { label: 'Last used', value: visits.length ? formatClock(visits[visits.length - 1].end) : '—' },
                  { label: 'Of screen time', value: `${share}%` },
                ]
              : [
                  { label: 'Per day', value: formatDuration(totalMs / Math.max(1, knownDays)) },
                  { label: 'Days used', value: String(chart.filter((ms) => ms > 0).length) },
                  { label: 'Of screen time', value: `${share}%` },
                ]
          }
        />
      </View>
      <Divider />
      <Section title={oneDay ? 'By hour' : 'By day'}>
        <UsageBars
          values={chart.map(toMinutes)}
          ticks={ticks}
          gap={oneDay ? 3 : 10}
          height={96}
          rest={oneDay ? 'Tap an hour' : 'Tap a day'}
          describe={(index) =>
            `${oneDay ? hourLabel(index) : dayName(ranges[index], now)} · ${formatDuration(chart[index])}`
          }
        />
      </Section>
      <Divider />
      <Section title="Every visit" action={<T variant="label">{visits.length}</T>}>
        {(all ? newest : newest.slice(0, VISITS_SHOWN)).map((visit) => (
          <VisitRow key={visit.start} visit={visit} apps={apps} withDay={!oneDay} />
        ))}
        {all ? null : <ShowMore shown={VISITS_SHOWN} total={newest.length} onPress={() => setAll(true)} />}
      </Section>
      <View style={{ paddingHorizontal: GUTTER, paddingTop: SPACE.xl }}>
        <Button variant="secondary" label="Open app info" onPress={() => ScreenTime.openAppInfo(app)} />
      </View>
    </>
  );
}

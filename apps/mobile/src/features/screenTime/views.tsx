/** The Screen time screen's views: permission, day, week, one app, and the daily limit. */
import { formatDateKey } from '@progress-graph/core';
import { ChevronLeft, ChevronRight } from 'lucide-react-native';
import { useMemo, useState } from 'react';
import { Pressable, View } from 'react-native';

import { DetailRow } from '../../components/DetailRow';
import { Button, Divider, EmptyState, IconButton, PillRow, ProgressBar, Row, Section, Segmented, T } from '../../components/ui';
import type { NativeAppInfo } from '../../../modules/screen-time';
import { ScreenTime } from '../../../modules/screen-time';
import { longDate } from '../../lib/format';
import { errorMessage } from '../../lib/api';
import { setGoalRule, useGoalLinks } from '../../lib/goalLinks';
import { haptics, toast } from '../../lib/haptics';
import {
  DISTRACTING_CATEGORIES,
  LIMIT_PRESETS_MS,
  byHour,
  categoryName,
  categoryTotals,
  clip,
  dateKeyOf,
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
import type { DayStats, DaySummary, Impact, LimitScope, Range, Usage, Visit } from '../../lib/screenTime';
import { averageNight } from '../../lib/sleep';
import type { Nights } from '../../lib/sleep';
import { useTheme } from '../../lib/theme';
import { GUTTER, RADIUS, SPACE } from '../../lib/tokens';
import { FocusSection } from './FocusSection';
import { AppIcon, AppRow, CategoryStrip, DeltaPill, Stats, UsageBars } from './parts';
import { createLimitGoal, goalTitle } from './limitGoal';
import { useImpact } from './useImpact';
import { WINDOW_DAYS } from './phoneHistory';
import { appLabel } from './useScreenTime';

type Apps = Record<string, NativeAppInfo>;

const HOUR_TICKS = { 0: hourTick(0), 6: hourTick(6), 12: hourTick(12), 18: hourTick(18) };
const APPS_SHOWN = 3;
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
  const steps = ['Tap Allow usage access', 'Turn on Progress Graph', 'Come back'];
  return (
    <View style={{ paddingHorizontal: GUTTER, paddingTop: SPACE.lg, gap: SPACE.lg }}>
      <T variant="title">See where your time goes</T>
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
        Stays on this phone.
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
  const text =
    status.kind === 'over'
      ? `${formatDuration(status.overMs)} over`
      : `${formatDuration(status.remainingMs)} ${live ? 'left' : 'under'}`;
  const counted = `${formatDuration(usedMs)} of ${formatDuration(limitMs)}${scope === 'all' ? '' : ' distracting'}`;
  return (
    <View style={{ paddingHorizontal: GUTTER, gap: SPACE.sm }}>
      <ProgressBar percent={Math.min(100, status.percent)} color={color} height={8} />
      <Row style={{ justifyContent: 'space-between', gap: SPACE.md }}>
        <T variant="strong" color={status.kind === 'over' ? colors.miss : colors.ink}>
          {text}
        </T>
        <T variant="label">{counted}</T>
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
  { value: 'distracting', label: 'Distracting' },
] as const;

/** Makes staying under the limit a daily goal, checked in from the phone's record. */
function LimitGoalRow({ limitMs, scope }: { limitMs: number; scope: LimitScope }) {
  const { colors } = useTheme();
  const link = useGoalLinks().find((item) => item.followLimit);
  const [busy, setBusy] = useState(false);
  const track = async () => {
    setBusy(true);
    try {
      await createLimitGoal(limitMs, scope);
      haptics.success();
      toast(`Added "${goalTitle(limitMs, scope)}"`);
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
            Tracked as a daily goal
          </T>
          <Pressable
            accessibilityRole="button"
            hitSlop={8}
            onPress={() => {
              void setGoalRule(link.goalId, null).catch((error) => toast(errorMessage(error), { alert: true }));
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
          label="Track as daily goal"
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
  return (
    <View style={{ gap: SPACE.lg }}>
      <Stats
        items={[
          { label: 'Quick checks', value: String(found.quickChecks) },
          { label: 'Longest break', value: found.longestBreakMs ? formatDuration(found.longestBreakMs) : '—' },
          { label: '11 PM – 5 AM', value: formatDuration(found.nightMs) },
        ]}
      />
      <Stats
        items={[
          { label: 'Long scrolls', value: String(found.longScrolls.length) },
          { label: 'First distraction', value: morning?.distraction ? formatClock(morning.distraction.start) : '—' },
          { label: 'Morning', value: morning ? (morning.clean ? 'Clean' : 'Not clean') : '—' },
        ]}
      />
      {found.longScrolls.length ? (
        <View>
          {found.longScrolls.slice(0, 3).map((visit) => (
            <VisitRow key={visit.start} visit={visit} apps={apps} />
          ))}
        </View>
      ) : null}
    </View>
  );
}

export function DayView({
  usage,
  nights,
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
  nights: Nights;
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
      label={`${offset === 0 ? 'Today · ' : ''}${longDate(dateKeyOf(day.range.start))}`}
      back={canGoBack ? () => setOffset(offset + 1) : null}
      forward={offset > 0 ? () => setOffset(offset - 1) : null}
    />
  );
  if (!day.hasData) {
    return (
      <>
        {nav}
        <EmptyState text="No record for this day" />
        <FocusSection />
      </>
    );
  }

  const night = nights[dateKeyOf(day.range.start)];
  const peak = day.hours.indexOf(Math.max(...day.hours));
  const live = offset === 0;
  const usedMs = limitUsedMs(day, scope, distracting(apps));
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
            against={`vs ${offset === 0 ? 'yesterday' : 'day before'}${average ? ` · avg ${formatDuration(average)}` : ''}`}
          />
        ) : null}
      </View>
      <FocusSection />
      <DetailRow
        title="Daily limit"
        detail={limitMs ? `${formatDuration(usedMs)} / ${formatDuration(limitMs)} · ${scope === 'all' ? 'All apps' : 'Distracting apps'}` : 'Off'}
      >
        {limitMs ? (
          <View style={{ paddingBottom: SPACE.sm }}>
            <LimitMeter usedMs={usedMs} limitMs={limitMs} live={live} scope={scope} />
          </View>
        ) : (
          <T variant="label" style={{ paddingHorizontal: GUTTER }}>
            Alerts at 15 min left and when over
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
      </DetailRow>

      <Divider />
      <Section title="By hour">
        <UsageBars
          values={day.hours.map(toMinutes)}
          ticks={HOUR_TICKS}
          rest={day.totalMs ? `Busiest ${hourLabel(peak)} · ${formatDuration(day.hours[peak])}` : 'No screen time yet'}
          describe={(hour) => `${hourLabel(hour)} · ${formatDuration(day.hours[hour])}`}
        />
      </Section>

      {day.apps.length ? (
        <Section title="Top apps">
          <AppList key={day.range.start} stats={day.apps} apps={apps} onOpen={onOpenApp} />
        </Section>
      ) : null}
      <Divider />
      <DetailRow title="Habits" detail={`${day.unlocks} unlocks`}>
        <View style={{ paddingBottom: SPACE.lg }}>
          <Stats
            items={[
              { label: 'Unlocks', value: String(day.unlocks) },
              { label: 'First pickup', value: day.firstPickup ? formatClock(day.firstPickup) : '—' },
              { label: 'Longest visit', value: day.longest ? formatDuration(day.longest.end - day.longest.start) : '—' },
            ]}
          />
        </View>
        <HabitsBlock usage={usage} day={day} apps={apps} />
      </DetailRow>
      <DetailRow title="Night" detail={night ? `${formatDuration(night.totalMs)} · Phone estimate` : 'No estimate'}>
        {night ? (
          <View style={{ gap: SPACE.sm }}>
            <Stats items={[
              { label: 'Last use', value: formatClock(night.lastUse) },
              { label: 'First use', value: formatClock(night.firstUse) },
              { label: 'Sleep', value: formatDuration(night.totalMs) },
            ]} />
            <T variant="caption" numberOfLines={1} style={{ paddingHorizontal: GUTTER }}>
              {night.checks} night {night.checks === 1 ? 'check' : 'checks'}
              {night.lastApp ? ` · Last app · ${appLabel(apps, night.lastApp)}` : ''}
            </T>
          </View>
        ) : (
          <T variant="label" style={{ paddingHorizontal: GUTTER }}>No estimate</T>
        )}
      </DetailRow>

      {day.apps.length ? (
        <>
          <DetailRow title="Where it went">
            <CategoryStrip categories={categoryTotals(day.apps, (app) => apps[app]?.category)} />
          </DetailRow>
          <DetailRow title="Timeline" detail={`${day.visits.length} visits`} full>
            {(allVisits ? visits : visits.slice(0, VISITS_SHOWN)).map((visit) => (
              <VisitRow key={`${visit.app}-${visit.start}`} visit={visit} apps={apps} onPress={() => onOpenApp(visit.app)} />
            ))}
            {allVisits ? null : <ShowMore shown={VISITS_SHOWN} total={visits.length} onPress={() => setAllVisits(true)} />}
          </DetailRow>
        </>
      ) : null}
    </>
  );
}

/** The week against the limit, as three figures. */
function limitStats(days: DayStats[], limitMs: number, now: number, used: (day: DayStats) => number) {
  const history = limitHistory(days, limitMs, now, used);
  return [
    { label: 'Days under', value: `${history.daysUnder}/${history.daysKnown}` },
    { label: 'In a row', value: String(history.streak) },
    { label: 'Avg over', value: history.averageOverMs ? formatDuration(history.averageOverMs) : '—' },
  ];
}

function ImpactBlock({ found, sleep = false }: { found: Impact | null; sleep?: boolean }) {
  const { colors } = useTheme();
  if (!found) {
    return (
      <T variant="label" style={{ paddingHorizontal: GUTTER }}>
        {sleep ? 'Needs 3 nights each · 7h or more and under 7h' : 'Needs 3 calmer and 3 busier days'}
      </T>
    );
  }
  const split = formatDuration(found.splitMs);
  const rows = sleep ? [
    { label: '7h or more', side: found.busy },
    { label: 'Under 7h', side: found.calm },
  ] : [
    { label: `Under ${split}`, side: found.calm },
    { label: `${split} or more`, side: found.busy },
  ];
  return (
    <View style={{ paddingHorizontal: GUTTER, gap: SPACE.lg }}>
      {rows.map((row) => (
        <View key={row.label} style={{ gap: SPACE.xs }}>
          <Row style={{ justifyContent: 'space-between' }}>
            <T variant="label">
              {row.label} · {row.side.days}d
            </T>
            <T variant="strong">{row.side.percent}%</T>
          </Row>
          <ProgressBar percent={row.side.percent} height={8} color={colors.primary} />
        </View>
      ))}
      <T variant="caption">Daily goals done</T>
    </View>
  );
}

export function WeekView({
  usage,
  nights,
  apps,
  now,
  limitMs,
  scope,
  history,
  onOpenApp,
}: {
  usage: Usage;
  nights: Nights;
  apps: Apps;
  now: number;
  limitMs: number | null;
  scope: LimitScope;
  history: Record<string, DaySummary>;
  onOpenApp: (app: string) => void;
}) {
  const week = useMemo(() => weekStats(usage, dayRanges(new Date(now), 7), now), [usage, now]);
  const sleep = week.days.map((day) => nights[dateKeyOf(day.range.start)]);
  const mean = averageNight(sleep.filter(Boolean));
  // Kept totals cover all apps. With a distracting-app limit, split at the median.
  const comparisons = useImpact(history, nights, scope === 'all' ? limitMs : null, now);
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
  const summary = limitMs ? limitStats(week.days, limitMs, now, used) : null;

  return (
    <>
      <View style={{ paddingHorizontal: GUTTER, paddingVertical: SPACE.md }}>
        <T variant="label">{label}</T>
      </View>
      <View style={{ paddingHorizontal: GUTTER, gap: SPACE.xs }}>
        <T variant="hero">{formatDuration(week.totalMs)}</T>
        <T variant="label">{formatDuration(week.averageMs)} daily average</T>
      </View>
      <FocusSection />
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
      {week.apps.length ? (
        <Section title="Top apps">
          <AppList
            stats={week.apps}
            apps={apps}
            onOpen={onOpenApp}
            detail={(ms) => `${formatDuration(ms / Math.max(1, known))} a day`}
          />
        </Section>
      ) : null}
      <Divider />
      <DetailRow title="Habits" detail={`${week.unlocks} unlocks`}>
        <View>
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
      </DetailRow>
      <DetailRow title="Sleep" detail="Phone estimate">
        <View style={{ gap: SPACE.md }}>
          <Stats items={[
            { label: 'Avg sleep', value: mean ? formatDuration(mean.totalMs) : '—' },
            { label: 'Avg bedtime', value: mean ? formatClock(mean.bedtime) : '—' },
          ]} />
          <UsageBars
            values={sleep.map((night) => toMinutes(night?.totalMs ?? 0))}
            ticks={ticks}
            height={64}
            gap={SPACE.sm}
            rest="Tap a night"
            describe={(i) => `${ticks[i]} · ${sleep[i] ? formatDuration(sleep[i].totalMs) : 'No estimate'}`}
          />
        </View>
      </DetailRow>

      {comparisons ? (
        <>
          <DetailRow title="Goals vs sleep">
            <ImpactBlock found={comparisons.sleep} sleep />
          </DetailRow>
          <DetailRow title="Goals vs phone time">
            <ImpactBlock found={comparisons.phone} />
          </DetailRow>
        </>
      ) : null}

      {summary ? (
        <DetailRow title="Limit">
          <Stats items={summary} />
        </DetailRow>
      ) : null}

      {week.apps.length ? (
        <DetailRow title="Where it went">
          <CategoryStrip categories={categoryTotals(week.apps, (app) => apps[app]?.category)} />
        </DetailRow>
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

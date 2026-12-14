/**
 * Focus on the Screen time screen: start a 25, 45 or 90 minute session, the
 * countdown while one runs, the permissions the pause card needs, the paused
 * apps and the bedtime window. Android only.
 */
import * as Linking from 'expo-linking';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { FlatList, Pressable, View } from 'react-native';

import { ScreenTime } from '../../../modules/screen-time';
import type { NativeAppInfo } from '../../../modules/screen-time';
import { FocusShield } from '../../../modules/screen-time/focus';
import { TimeWheelPicker } from '../../components/TimeWheelPicker';
import { Button, Divider, ListRow, Loading, Row, Segmented, Sheet, T, Toggle } from '../../components/ui';
import {
  FOCUS_PRESETS_MS,
  countdown,
  focusTotals,
  inBedtime,
  isShielded,
  minuteLabel,
  minuteToTime,
  setShielded,
  timeToMinute,
} from '../../lib/focus';
import type { Bedtime, ShieldApps } from '../../lib/focus';
import { haptics } from '../../lib/haptics';
import { requestNotificationPermission } from '../../lib/notifications';
import { DISTRACTING_CATEGORIES, categoryName, formatClock, formatDuration } from '../../lib/screenTime';
import { useTheme } from '../../lib/theme';
import { GUTTER, SPACE } from '../../lib/tokens';
import { AppIcon } from './parts';
import { useFocus } from './useFocus';
import type { FocusView } from './useFocus';

/** Opened when the ongoing notification is tapped. */
const screenTimeUrl = () => Linking.createURL('screen-time');

/** Every launchable app with its category, read once per visit: cheap, without icons. */
function useCatalog() {
  return useState(() => {
    const apps = FocusShield.launchableApps();
    return { apps, categories: ScreenTime.categories(apps) };
  })[0];
}

/** Ticks once a second while `active`. */
function useNow(active = true): number {
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    if (!active) return undefined;
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, [active]);
  return now;
}

export function FocusSection() {
  const { view, reload } = useFocus();
  const [open, setOpen] = useState(false);
  if (!FocusShield.available || !view) return null;
  const session = view.state.session;
  return (
    <>
      {session ? <Running session={session} onEnd={reload} /> : null}
      <ListRow
        title="Focus"
        detail={!view.state.overlay || !view.usageAccess ? 'Permissions needed' : undefined}
        onPress={() => setOpen(true)}
      />
      {open ? <FocusSetup view={view} reload={reload} onClose={() => setOpen(false)} /> : null}
    </>
  );
}

function FocusSetup({ view, reload, onClose }: { view: FocusView; reload: () => void; onClose: () => void }) {
  const { state } = view;
  const catalog = useCatalog();
  const [sheet, setSheet] = useState<'apps' | 'bedtime' | null>(null);
  const list: ShieldApps = { added: state.added, removed: state.removed };
  const paused = catalog.apps.filter((app) => isShielded(app, catalog.categories[app], list)).length;

  const start = (ms: number) => {
    FocusShield.start(ms, screenTimeUrl());
    haptics.success();
    if (!view.notifications) void requestNotificationPermission();
    reload();
    onClose();
  };

  const bedtime: Bedtime = state.bedtime;
  const saveBedtime = (next: Bedtime) => {
    FocusShield.setBedtime(next, screenTimeUrl());
    reload();
  };

  return (
    <Sheet visible title="Focus" onClose={onClose}>
      <Totals view={view} />
      <View style={{ marginHorizontal: -GUTTER }}>
        {state.session ? (
          <T variant="label" style={{ paddingHorizontal: GUTTER }}>Ends {formatClock(state.session.end)}</T>
        ) : (
          <Row style={{ gap: SPACE.sm, paddingHorizontal: GUTTER, paddingVertical: SPACE.sm }}>
            {FOCUS_PRESETS_MS.map((ms) => (
              <Button
                key={ms}
                small
                variant="secondary"
                label={`${ms / 60_000} min`}
                disabled={!state.overlay || !view.usageAccess}
                onPress={() => start(ms)}
                style={{ flex: 1 }}
              />
            ))}
          </Row>
        )}
        <Checks view={view} reload={reload} />
        <ListRow title="Paused apps" detail={`${paused} ${paused === 1 ? 'app' : 'apps'}`} onPress={() => setSheet('apps')} />
        <ListRow
          title="Bedtime"
          detail={bedtimeDetail(state.bedtime, Date.now())}
          onPress={() => setSheet('bedtime')}
          right={<Toggle label="Bedtime" value={bedtime.enabled} onChange={(enabled) => saveBedtime({ ...bedtime, enabled })} />}
        />
        <PausedAppsSheet
          visible={sheet === 'apps'}
          catalog={catalog}
          list={list}
          onChange={(next) => {
            FocusShield.setApps(next);
            reload();
          }}
          onClose={() => setSheet(null)}
        />
        <BedtimeSheet visible={sheet === 'bedtime'} bedtime={bedtime} onChange={saveBedtime} onClose={() => setSheet(null)} />
      </View>
    </Sheet>
  );
}

function bedtimeDetail(bedtime: FocusView['state']['bedtime'], now: number): string {
  const window = `${minuteLabel(bedtime.startMinute)} – ${minuteLabel(bedtime.endMinute)}`;
  if (!bedtime.enabled || !inBedtime(bedtime, now)) return window;
  return `${window} · ${bedtime.skipUntil > now ? 'Ended tonight' : 'On now'}`;
}

/** Today's and this week's focus, counting a running session up to now. */
function Totals({ view }: { view: FocusView }) {
  const session = view.state.session;
  const now = useNow(session !== null);
  const sessions = session
    ? [...view.history, { start: session.start, end: Math.min(now, session.end), plannedMs: session.end - session.start }]
    : view.history;
  const { todayMs, weekMs } = focusTotals(sessions, now);
  return (
    <T variant="label" numberOfLines={1}>
      Today {formatDuration(todayMs)} · Week {formatDuration(weekMs)}
    </T>
  );
}

/** The countdown, its end time and End. Reloads at zero, which records the session. */
function Running({ session, onEnd }: { session: { start: number; end: number }; onEnd: () => void }) {
  const now = useNow();
  useEffect(() => {
    if (now >= session.end) onEnd();
  }, [now, session.end, onEnd]);
  return (
    <View style={{ paddingHorizontal: GUTTER, paddingTop: SPACE.md, gap: SPACE.xs }}>
      <T variant="label">Focus remaining</T>
      <T variant="title" accessibilityLabel={`${formatDuration(session.end - now)} of focus left`}>
        {countdown(session.end, now)}
      </T>
      <Row style={{ justifyContent: 'space-between', gap: SPACE.md }}>
        <T variant="label" numberOfLines={1} style={{ flexShrink: 1 }}>
          Ends {formatClock(session.end)}
        </T>
        <Button
          small
          variant="secondary"
          label="End"
          onPress={() => {
            FocusShield.end();
            haptics.select();
            onEnd();
          }}
        />
      </Row>
    </View>
  );
}

/** A compact row per missing permission, each with the action that grants it. */
function Checks({ view, reload }: { view: FocusView; reload: () => void }) {
  const askNotifications = useCallback(() => {
    void requestNotificationPermission().then((granted) => {
      // Android stops asking after two refusals; the app's settings page still works.
      if (!granted) void Linking.openSettings();
      reload();
    });
  }, [reload]);
  const rows: Check[] = [];
  if (!view.usageAccess) rows.push({ label: 'Usage access', action: 'Allow', onPress: ScreenTime.openAccessSettings });
  if (!view.state.overlay) rows.push({ label: 'Display over other apps', action: 'Allow', onPress: FocusShield.openOverlaySettings });
  if (!view.notifications) rows.push({ label: 'Notifications', action: 'Allow', onPress: askNotifications });
  // HyperOS stops background services unless the app's battery saver says No restrictions.
  if (view.state.xiaomi) {
    rows.push({ label: 'Battery: No restrictions', action: 'Open', onPress: FocusShield.openBatterySettings, optional: true });
  }
  if (!rows.length) return null;
  return (
    <View style={{ paddingVertical: SPACE.xs }}>
      {rows.map((row) => (
        <CheckRow key={row.label} {...row} />
      ))}
    </View>
  );
}

interface Check {
  label: string;
  action: string;
  onPress: () => void;
  optional?: boolean;
}

function CheckRow({ label, action, onPress, optional }: Check) {
  const { colors } = useTheme();
  return (
    <Row style={{ gap: SPACE.md, paddingHorizontal: GUTTER, paddingVertical: SPACE.sm }}>
      <T numberOfLines={1} style={{ flex: 1 }} muted={optional}>
        {label}
      </T>
      {optional ? <T variant="caption">Optional</T> : null}
      <Pressable accessibilityRole="button" accessibilityLabel={`${action} ${label}`} hitSlop={8} onPress={onPress}>
        <T variant="label" color={colors.primary} style={{ fontWeight: '600' }}>
          {action}
        </T>
      </Pressable>
    </Row>
  );
}

/** Every launchable app with a switch; distracting categories first, as they start paused. */
function PausedAppsSheet({
  visible,
  catalog,
  list,
  onChange,
  onClose,
}: {
  visible: boolean;
  catalog: { apps: string[]; categories: Record<string, number> };
  list: ShieldApps;
  onChange: (list: ShieldApps) => void;
  onClose: () => void;
}) {
  const [info, setInfo] = useState<Record<string, NativeAppInfo> | null>(null);
  useEffect(() => {
    if (!visible || info) return undefined;
    let live = true;
    void ScreenTime.apps(catalog.apps).then((found) => {
      if (live) setInfo(found);
    });
    return () => {
      live = false;
    };
  }, [visible, info, catalog.apps]);

  const rows = useMemo(() => {
    if (!info) return [];
    const label = (app: string) => info[app]?.label ?? app;
    const first = (app: string) => (DISTRACTING_CATEGORIES.has(catalog.categories[app] ?? -1) ? 0 : 1);
    return [...catalog.apps].sort((a, b) => first(a) - first(b) || label(a).localeCompare(label(b)));
  }, [info, catalog]);

  return (
    <Sheet visible={visible} title="Paused apps" onClose={onClose} full scroll={false}>
      {info ? (
        <FlatList
          data={rows}
          extraData={list}
          keyExtractor={(app) => app}
          ItemSeparatorComponent={() => <Divider inset={GUTTER} />}
          renderItem={({ item: app }) => {
            const category = catalog.categories[app];
            const label = info[app]?.label ?? app;
            const on = isShielded(app, category, list);
            return (
              <Row style={{ gap: SPACE.md, paddingHorizontal: GUTTER, paddingVertical: SPACE.md }}>
                <AppIcon info={info[app]} label={label} size={32} />
                <View style={{ flex: 1, minWidth: 0 }}>
                  <T numberOfLines={1}>{label}</T>
                  <T variant="caption">{categoryName(category)}</T>
                </View>
                <Toggle label={label} value={on} onChange={(next) => onChange(setShielded(list, app, category, next))} />
              </Row>
            );
          }}
        />
      ) : (
        <Loading />
      )}
    </Sheet>
  );
}

type Edge = 'start' | 'end';

function BedtimeSheet({
  visible,
  bedtime,
  onChange,
  onClose,
}: {
  visible: boolean;
  bedtime: Bedtime;
  onChange: (bedtime: Bedtime) => void;
  onClose: () => void;
}) {
  const [edge, setEdge] = useState<Edge>('start');
  const options: Array<{ value: Edge; label: string }> = [
    { value: 'start', label: `Starts ${minuteLabel(bedtime.startMinute)}` },
    { value: 'end', label: `Ends ${minuteLabel(bedtime.endMinute)}` },
  ];
  const minute = edge === 'start' ? bedtime.startMinute : bedtime.endMinute;
  return (
    <Sheet visible={visible} title="Bedtime" onClose={onClose}>
      <Row style={{ justifyContent: 'space-between', gap: SPACE.md }}>
        <T variant="strong">Pause apps nightly</T>
        <Toggle label="Bedtime" value={bedtime.enabled} onChange={(enabled) => onChange({ ...bedtime, enabled })} />
      </Row>
      <Segmented options={options} value={edge} onChange={setEdge} />
      <TimeWheelPicker
        key={edge}
        value={minuteToTime(minute)}
        onChange={(time) =>
          onChange(edge === 'start' ? { ...bedtime, startMinute: timeToMinute(time) } : { ...bedtime, endMinute: timeToMinute(time) })
        }
      />
    </Sheet>
  );
}

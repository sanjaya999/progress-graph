/**
 * Profile → Screen time: today and the last week from Android's usage record,
 * each app's visits, and a daily limit that notifies from the background.
 * Everything stays on the phone.
 */
import { useFocusEffect } from 'expo-router';
import * as Linking from 'expo-linking';
import { ArrowLeft } from 'lucide-react-native';
import { useCallback, useMemo, useState } from 'react';
import { BackHandler, View } from 'react-native';

import { ModalScreen } from '../src/components/ModalScreen';
import { EmptyState, ErrorBanner, IconButton, Loading, Segmented } from '../src/components/ui';
import { ScreenTime } from '../modules/screen-time';
import { AppDetail, DayView, PermissionView, WeekView } from '../src/features/screenTime/views';
import { renameLimitGoal } from '../src/features/screenTime/limitGoal';
import { appLabel, useScreenTime } from '../src/features/screenTime/useScreenTime';
import { requestNotificationPermission } from '../src/lib/notifications';
import { dayRange, dayRanges } from '../src/lib/screenTime';
import { GUTTER, SPACE } from '../src/lib/tokens';

type Mode = 'day' | 'week';

const MODES = [
  { value: 'day', label: 'Day' },
  { value: 'week', label: 'Week' },
] as const;

export default function ScreenTimeScreen() {
  const { state, reload } = useScreenTime();
  const [mode, setMode] = useState<Mode>('day');
  const [offset, setOffset] = useState(0);
  const [app, setApp] = useState<string | null>(null);
  const [limitMs, setLimitMs] = useState<number | null>(() => ScreenTime.getDailyLimit());

  const now = state.status === 'ready' ? state.now : 0;
  const ranges = useMemo(() => {
    if (mode === 'week') return dayRanges(new Date(now), 7);
    const day = new Date(now);
    day.setDate(day.getDate() - offset);
    return [dayRange(day)];
  }, [mode, now, offset]);

  // Android back leaves an app's page before it leaves the screen.
  useFocusEffect(
    useCallback(() => {
      if (!app) return undefined;
      const subscription = BackHandler.addEventListener('hardwareBackPress', () => {
        setApp(null);
        return true;
      });
      return () => subscription.remove();
    }, [app]),
  );

  const setLimit = (next: number | null) => {
    setLimitMs(next);
    ScreenTime.setDailyLimit(next, Linking.createURL('screen-time'));
    if (next !== null) {
      void requestNotificationPermission();
      void renameLimitGoal(next);
    }
  };

  const title = app && state.status === 'ready' ? appLabel(state.apps, app) : 'Screen time';
  return (
    <ModalScreen
      title={title}
      action={app ? <IconButton icon={ArrowLeft} label="All apps" size={36} onPress={() => setApp(null)} /> : undefined}
    >
      {state.status === 'unavailable' ? (
        <EmptyState text="Screen time works on Android for now. On iPhone, Apple keeps this data inside its own Screen Time app." />
      ) : state.status === 'noAccess' ? (
        <PermissionView />
      ) : state.status === 'loading' ? (
        <Loading />
      ) : state.status === 'error' ? (
        <View style={{ paddingTop: GUTTER }}>
          <ErrorBanner message={state.message} onRetry={reload} />
        </View>
      ) : app ? (
        <AppDetail app={app} apps={state.apps} usage={state.usage} ranges={ranges} now={now} />
      ) : (
        <>
          <View style={{ paddingHorizontal: GUTTER, paddingTop: SPACE.lg }}>
            <Segmented options={MODES} value={mode} onChange={setMode} />
          </View>
          {mode === 'day' ? (
            <DayView
              usage={state.usage}
              apps={state.apps}
              now={now}
              offset={offset}
              setOffset={setOffset}
              limitMs={limitMs}
              setLimit={setLimit}
              onOpenApp={setApp}
            />
          ) : (
            <WeekView usage={state.usage} apps={state.apps} now={now} limitMs={limitMs} history={state.history} onOpenApp={setApp} />
          )}
        </>
      )}
    </ModalScreen>
  );
}

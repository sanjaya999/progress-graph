/**
 * Everything under the Screen time title: the permission step, Focus, Day and
 * Week, one app's page, and the daily limit. Shared by the Screen time tab and the
 * Profile → Screen Time sheet, which each own the frame and the data hook.
 */
import { useFocusEffect } from 'expo-router';
import * as Linking from 'expo-linking';
import { ArrowLeft } from 'lucide-react-native';
import { useCallback, useMemo, useState } from 'react';
import { BackHandler, View } from 'react-native';

import { ScreenTime } from '../../../modules/screen-time';
import { EmptyState, ErrorBanner, IconButton, Loading, Row, Segmented, T } from '../../components/ui';
import { isPlayStoreBuild } from '../../lib/distribution';
import { requestNotificationPermission } from '../../lib/notifications';
import { dayRange, dayRanges } from '../../lib/screenTime';
import type { LimitScope } from '../../lib/screenTime';
import { GUTTER, SPACE } from '../../lib/tokens';
import { FocusSection } from './FocusSection';
import { renameLimitGoal } from './limitGoal';
import { appLabel } from './useScreenTime';
import type { ScreenTimeState } from './useScreenTime';
import { AppDetail, DayView, PermissionView, WeekView } from './views';

type Mode = 'day' | 'week';

const MODES = [
  { value: 'day', label: 'Day' },
  { value: 'week', label: 'Week' },
] as const;

export function ScreenTimeContent({ state, reload }: { state: ScreenTimeState; reload: () => void }) {
  const [mode, setMode] = useState<Mode>('day');
  const [offset, setOffset] = useState(0);
  const [app, setApp] = useState<string | null>(null);
  const [limitMs, setLimitMs] = useState<number | null>(() => ScreenTime.getDailyLimit());
  const [scope, setScopeState] = useState<LimitScope>(() => ScreenTime.getLimitScope());

  const now = state.status === 'ready' ? state.now : 0;
  const ranges = useMemo(() => {
    if (mode === 'week') return dayRanges(new Date(now), 7);
    const day = new Date(now);
    day.setDate(day.getDate() - offset);
    return [dayRange(day)];
  }, [mode, now, offset]);

  // Android back leaves an app's page before it leaves Screen time.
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

  const saveLimit = (next: number | null, nextScope: LimitScope) => {
    setLimitMs(next);
    setScopeState(nextScope);
    ScreenTime.setDailyLimit(next, Linking.createURL('screen-time'), nextScope);
    if (next !== null) {
      void requestNotificationPermission();
      void renameLimitGoal(next, nextScope);
    }
  };

  if (state.status === 'unavailable') {
    return (
      <EmptyState
        text={isPlayStoreBuild ? 'Screen time is not included in the Play Store build' : 'Android only for now'}
      />
    );
  }
  if (state.status === 'noAccess') return <PermissionView />;
  if (state.status === 'loading') return <Loading />;
  if (state.status === 'error') {
    return (
      <View style={{ paddingTop: GUTTER }}>
        <ErrorBanner message={state.message} onRetry={reload} />
      </View>
    );
  }

  if (app) {
    return (
      <>
        <Row style={{ gap: SPACE.md, paddingHorizontal: GUTTER, paddingTop: SPACE.md }}>
          <IconButton icon={ArrowLeft} label="All apps" size={36} onPress={() => setApp(null)} />
          <T variant="heading" numberOfLines={1} style={{ flex: 1 }}>
            {appLabel(state.apps, app)}
          </T>
        </Row>
        <AppDetail app={app} apps={state.apps} usage={state.usage} ranges={ranges} now={now} />
      </>
    );
  }

  return (
    <>
      <FocusSection />
      <View style={{ paddingHorizontal: GUTTER, paddingTop: SPACE.lg }}>
        <Segmented options={MODES} value={mode} onChange={setMode} />
      </View>
      {mode === 'day' ? (
        <DayView
          usage={state.usage}
          nights={state.nights}
          apps={state.apps}
          now={now}
          offset={offset}
          setOffset={setOffset}
          limitMs={limitMs}
          setLimit={(next) => saveLimit(next, scope)}
          scope={scope}
          setScope={(next) => saveLimit(limitMs, next)}
          onOpenApp={setApp}
        />
      ) : (
        <WeekView
          usage={state.usage}
          nights={state.nights}
          apps={state.apps}
          now={now}
          limitMs={limitMs}
          scope={scope}
          history={state.history}
          onOpenApp={setApp}
        />
      )}
    </>
  );
}

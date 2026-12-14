/**
 * Focus Shield's state for the Screen time screen, read from the phone on open and
 * each time the app comes back, as it does after granting a permission in Settings.
 */
import { useCallback, useEffect, useState } from 'react';
import { AppState } from 'react-native';

import { ScreenTime } from '../../../modules/screen-time';
import { FocusShield } from '../../../modules/screen-time/focus';
import type { FocusState } from '../../../modules/screen-time/focus';
import type { FocusSession } from '../../lib/focus';
import { hasNotificationPermission } from '../../lib/notifications';

export interface FocusView {
  state: FocusState;
  history: FocusSession[];
  usageAccess: boolean;
  notifications: boolean;
}

export function useFocus(): { view: FocusView | null; reload: () => void } {
  const [view, setView] = useState<FocusView | null>(null);

  const reload = useCallback(() => {
    // Reads first: getState records a session that ran out while the app was closed.
    const state = FocusShield.getState();
    if (!state) return;
    const history = FocusShield.history();
    const usageAccess = ScreenTime.hasAccess();
    void hasNotificationPermission()
      .catch(() => false)
      .then((notifications) => setView({ state, history, usageAccess, notifications }));
  }, []);

  useEffect(() => {
    reload();
    const subscription = AppState.addEventListener('change', (status) => {
      if (status === 'active') reload();
    });
    return () => subscription.remove();
  }, [reload]);

  return { view, reload };
}

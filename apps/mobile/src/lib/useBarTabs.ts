/** The bottom bar's tabs for this account and phone, and whether a screen is drawn as a tab. */
import { createContext, useContext, useMemo } from 'react';
import { Platform } from 'react-native';

import { ScreenTime } from '../../modules/screen-time';
import { useAuth } from './auth';
import { isPlayStoreBuild } from './distribution';
import { barTabs } from './navTabs';
import type { TabName } from './navTabs';
import { usePreferences } from './preferences';

export function useBarTabs(): TabName[] {
  const { status } = useAuth();
  const { preferences, deviceModules } = usePreferences();
  // Documents and the assistant live on the server; offline mode has neither.
  const online = status === 'signedIn';
  const gym = preferences.gymEnabled;
  const nutrition = preferences.nutritionEnabled;
  const walk = Platform.OS === 'android' && deviceModules.walkEnabled;
  const screenTime = Platform.OS === 'android' && ScreenTime.available && !isPlayStoreBuild && deviceModules.screenTimeEnabled;
  const vault = deviceModules.vaultEnabled;
  const documents = online && preferences.documentsEnabled === true;
  const assistant = online && deviceModules.assistantEnabled;
  return useMemo(
    () => barTabs({ gym, nutrition, walk, screenTime, vault, documents, assistant }),
    [gym, nutrition, walk, screenTime, vault, documents, assistant],
  );
}

/** True inside a bottom-bar tab: no Back arrow, and the bar already covers the bottom inset. */
export const TabModeContext = createContext(false);

export const useInTab = () => useContext(TabModeContext);

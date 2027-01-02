/** What this account and phone can show as a page of its own, whether it is switched on, and the one switch for it. */
import { router } from 'expo-router';
import { useCallback, useMemo } from 'react';
import { Platform } from 'react-native';

import { useAuth } from './auth';
import type { Choice } from './navTabs';
import { usePreferences } from './preferences';
import { useSocialStatus } from './social';

/** `missing`: this phone or account does not have it, so nothing offers it. */
export type ModuleState = 'on' | 'off' | 'missing';
export type Modules = Record<Choice, ModuleState>;

const isAndroid = Platform.OS === 'android';
const switched = (on: boolean | undefined): ModuleState => (on ? 'on' : 'off');

export function useModules(): Modules {
  const { status } = useAuth();
  const { preferences, deviceModules } = usePreferences();
  const { state: social } = useSocialStatus();
  // Documents and messages live on the server. The assistant does too, but on Android it can also run on the phone.
  const online = status === 'signedIn';
  const { gymEnabled, nutritionEnabled, documentsEnabled } = preferences;
  const { walkEnabled, screenTimeEnabled, vaultEnabled, assistantEnabled } = deviceModules;
  // While messages are still opening they count as on, so that a chosen tab does not come in late.
  const messages: ModuleState = !online ? 'missing' : switched(social !== 'setup' && social !== 'locked');
  return useMemo(
    () => ({
      gym: switched(gymEnabled),
      nutrition: switched(nutritionEnabled),
      walk: isAndroid ? switched(walkEnabled) : 'missing',
      analytics: 'on',
      phone: isAndroid ? switched(screenTimeEnabled) : 'missing',
      vault: switched(vaultEnabled),
      files: online ? switched(documentsEnabled) : 'missing',
      chat: online || isAndroid ? switched(assistantEnabled) : 'missing',
      messages,
    }),
    [gymEnabled, nutritionEnabled, walkEnabled, screenTimeEnabled, vaultEnabled, documentsEnabled, assistantEnabled, online, messages],
  );
}

/** The same switches as in Profile. Messages have none: they start with a name. */
export function useTurnOn(): (tab: Choice) => void {
  const { updatePreferences, updateDeviceModules } = usePreferences();
  return useCallback(
    (tab) => {
      switch (tab) {
        case 'gym':
          return updatePreferences({ gymEnabled: true });
        case 'nutrition':
          return updatePreferences({ nutritionEnabled: true });
        case 'files':
          return updatePreferences({ documentsEnabled: true });
        case 'walk':
          return updateDeviceModules({ walkEnabled: true });
        case 'phone':
          return updateDeviceModules({ screenTimeEnabled: true });
        case 'vault':
          return updateDeviceModules({ vaultEnabled: true });
        case 'chat':
          return updateDeviceModules({ assistantEnabled: true });
        case 'messages':
          return router.push('/social-setup');
        case 'analytics':
      }
    },
    [updatePreferences, updateDeviceModules],
  );
}

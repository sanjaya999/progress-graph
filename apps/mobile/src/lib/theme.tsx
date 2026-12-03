import AsyncStorage from '@react-native-async-storage/async-storage';
import * as SystemUI from 'expo-system-ui';
import { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import type { ReactNode } from 'react';
import { Appearance } from 'react-native';
import type { ViewStyle } from 'react-native';

import { refreshWidgets } from '../widgets/refreshWidgets';
import { PALETTES } from './palette';
import type { Palette, ThemeMode } from './palette';
import { STORAGE_KEYS } from './storage';

interface ThemeValue {
  mode: ThemeMode;
  colors: Palette;
  /** The soft real shadow used by tactile pills and hero containers. */
  shadow: ViewStyle;
  setMode: (mode: ThemeMode) => void;
}

const ThemeContext = createContext<ThemeValue | null>(null);

function applyNativeAppearance(mode: ThemeMode) {
  Appearance.setColorScheme(mode);
  SystemUI.setBackgroundColorAsync(PALETTES[mode].canvas).catch(() => {});
}

export function ThemeProvider({ children }: { children: ReactNode }) {
  const [mode, setModeState] = useState<ThemeMode | null>(null);

  useEffect(() => {
    AsyncStorage.getItem(STORAGE_KEYS.theme)
      .catch(() => null)
      .then((stored) => {
        const initial: ThemeMode = stored === 'dark' ? 'dark' : 'light';
        applyNativeAppearance(initial);
        setModeState(initial);
      });
  }, []);

  const setMode = useCallback((next: ThemeMode) => {
    applyNativeAppearance(next);
    setModeState(next);
    AsyncStorage.setItem(STORAGE_KEYS.theme, next)
      .then(() => refreshWidgets())
      .catch(() => {});
  }, []);

  const value = useMemo<ThemeValue | null>(
    () =>
      mode && {
        mode,
        setMode,
        colors: PALETTES[mode],
        shadow: {
          elevation: 4,
          shadowColor: '#000000',
          shadowOpacity: mode === 'light' ? 0.08 : 0.4,
          shadowRadius: 12,
          shadowOffset: { width: 0, height: 4 },
        },
      },
    [mode, setMode],
  );

  // Hold the first frame until the stored preference is known, to avoid a flash.
  if (!value) return null;
  return <ThemeContext.Provider value={value}>{children}</ThemeContext.Provider>;
}

export function useTheme(): ThemeValue {
  const value = useContext(ThemeContext);
  if (!value) throw new Error('useTheme must be used inside ThemeProvider');
  return value;
}

import AsyncStorage from '@react-native-async-storage/async-storage';
import * as SystemUI from 'expo-system-ui';
import { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import type { ReactNode } from 'react';
import { Appearance, Platform, PlatformColor } from 'react-native';
import type { ColorValue, ViewStyle } from 'react-native';

import { refreshWidgets } from '../widgets/refreshWidgets';
import { colorSource, themeTokens } from './palette';
import type { Palette, Paint, SurfaceRole, ThemeMode } from './palette';
import { STORAGE_KEYS } from './storage';

interface ThemeValue {
  mode: ThemeMode;
  /** Literal colors, safe everywhere: SVG charts, Lucide icons and string math. */
  colors: Palette;
  /**
   * Backgrounds for plain React Native views. With Material You on Android 12+
   * they are live wallpaper colors, which SVG cannot paint, so never pass them
   * to an icon or chart.
   */
  surfaces: Record<SurfaceRole, ColorValue>;
  /** A soft shadow. Only app/profile.tsx still uses it; ESLint blocks new elevation elsewhere. */
  shadow: ViewStyle;
  setMode: (mode: ThemeMode) => void;
  /** The stored experimental setting. */
  materialYou: boolean;
  setMaterialYou: (on: boolean) => void;
  /** Material You is in effect: the setting is on and this is Android. */
  isMaterialYou: boolean;
}

const ThemeContext = createContext<ThemeValue | null>(null);

const SOURCE_PLATFORM = { os: Platform.OS, apiLevel: Number(Platform.Version) };

function paint(value: Paint): ColorValue {
  return value.startsWith('@android:') ? PlatformColor(value) : value;
}

export function ThemeProvider({ children }: { children: ReactNode }) {
  const [mode, setModeState] = useState<ThemeMode | null>(null);
  const [materialYou, setMaterialYouState] = useState(false);

  useEffect(() => {
    AsyncStorage.multiGet([STORAGE_KEYS.theme, STORAGE_KEYS.materialYou])
      .catch(() => [])
      .then((entries) => {
        const stored = new Map(entries);
        const initial: ThemeMode = stored.get(STORAGE_KEYS.theme) === 'dark' ? 'dark' : 'light';
        Appearance.setColorScheme(initial);
        setMaterialYouState(stored.get(STORAGE_KEYS.materialYou) === 'true');
        setModeState(initial);
      });
  }, []);

  const setMode = useCallback((next: ThemeMode) => {
    Appearance.setColorScheme(next);
    setModeState(next);
    AsyncStorage.setItem(STORAGE_KEYS.theme, next)
      .then(() => refreshWidgets())
      .catch(() => {});
  }, []);

  const setMaterialYou = useCallback((on: boolean) => {
    setMaterialYouState(on);
    AsyncStorage.setItem(STORAGE_KEYS.materialYou, String(on)).catch(() => {});
  }, []);

  const value = useMemo<ThemeValue | null>(() => {
    if (!mode) return null;
    const source = colorSource(materialYou, SOURCE_PLATFORM.os, SOURCE_PLATFORM.apiLevel);
    const { colors, surfaces } = themeTokens(mode, source);
    return {
      mode,
      setMode,
      materialYou,
      setMaterialYou,
      isMaterialYou: source !== 'mono',
      colors,
      surfaces: Object.fromEntries(
        Object.entries(surfaces).map(([role, value]) => [role, paint(value)]),
      ) as Record<SurfaceRole, ColorValue>,
      shadow: {
        elevation: 4,
        shadowColor: '#000000',
        shadowOpacity: mode === 'light' ? 0.08 : 0.4,
        shadowRadius: 12,
        shadowOffset: { width: 0, height: 4 },
      },
    };
  }, [mode, setMode, materialYou, setMaterialYou]);

  const canvas = value?.colors.canvas;
  useEffect(() => {
    if (canvas) SystemUI.setBackgroundColorAsync(canvas).catch(() => {});
  }, [canvas]);

  // Hold the first frame until the stored preference is known, to avoid a flash.
  if (!value) return null;
  return <ThemeContext.Provider value={value}>{children}</ThemeContext.Provider>;
}

export function useTheme(): ThemeValue {
  const value = useContext(ThemeContext);
  if (!value) throw new Error('useTheme must be used inside ThemeProvider');
  return value;
}

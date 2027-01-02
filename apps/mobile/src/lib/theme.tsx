import AsyncStorage from '@react-native-async-storage/async-storage';
import * as FileSystem from 'expo-file-system';
import * as SystemUI from 'expo-system-ui';
import { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import type { ReactNode } from 'react';
import { AppState, Appearance, Platform, PlatformColor } from 'react-native';
import type { ColorValue } from 'react-native';

import { WallpaperColors } from '../../modules/wallpaper-colors';
import { startsWithWallpaper } from './firstLook';
import { colorSource, seedFrom, themeTokens } from './palette';
import type { HexColor, Palette, Paint, SurfaceRole, ThemeMode } from './palette';
import { STORAGE_KEYS } from './storage';
import { tintOf } from './tint';
import type { Tint } from './tint';

interface ThemeValue {
  mode: ThemeMode;
  /** Literal colors, safe everywhere: SVG charts, Lucide icons and string math. */
  colors: Palette;
  /**
   * Backgrounds for plain React Native views. With Material You on Android 12+
   * and no wallpaper seed they are system colors, which SVG cannot paint, so
   * never pass them to an icon or chart.
   */
  surfaces: Record<SurfaceRole, ColorValue>;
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

function readSeed(): HexColor | null {
  const swatches = WallpaperColors.getColors();
  return swatches ? seedFrom([swatches.primary, swatches.secondary, swatches.tertiary]) : null;
}

/** What the app left on this phone before this start: keys it stored, and the folders of messages and of offline mode. */
async function traces(): Promise<string[] | null> {
  try {
    const folders = await Promise.all(
      ['SQLite', 'offline'].map(async (name) => ((await FileSystem.getInfoAsync(`${FileSystem.documentDirectory}${name}`)).exists ? [name] : [])),
    );
    const keys = await AsyncStorage.getAllKeys();
    return [...keys.filter((key) => key.startsWith('pg.')), ...folders.flat()];
  } catch {
    return null;
  }
}

/** The switch as stored. The first start without one decides, and writes it down, so later starts only read it. */
async function wallpaperOn(stored: string | null): Promise<boolean> {
  const phone = { os: SOURCE_PLATFORM.os, apiLevel: SOURCE_PLATFORM.apiLevel, stored };
  if (stored !== null || phone.os !== 'android') return startsWithWallpaper({ ...phone, traces: null });
  const left = await traces();
  const on = startsWithWallpaper({ ...phone, traces: left });
  if (left) AsyncStorage.setItem(STORAGE_KEYS.materialYou, String(on)).catch(() => {});
  return on;
}

export function ThemeProvider({ children }: { children: ReactNode }) {
  const [mode, setModeState] = useState<ThemeMode | null>(null);
  const [materialYou, setMaterialYouState] = useState(false);
  const [seed, setSeed] = useState<HexColor | null>(null);

  useEffect(() => {
    AsyncStorage.multiGet([STORAGE_KEYS.theme, STORAGE_KEYS.materialYou])
      .catch(() => [])
      .then(async (entries) => {
        const stored = new Map(entries);
        const initial: ThemeMode = stored.get(STORAGE_KEYS.theme) === 'dark' ? 'dark' : 'light';
        Appearance.setColorScheme(initial);
        // Unreadable storage is no new phone.
        const materialYouOn = entries.length > 0 && (await wallpaperOn(stored.get(STORAGE_KEYS.materialYou) ?? null));
        // Seeded in the same render as the first frame, so it never flashes the fallback palette.
        if (materialYouOn && Platform.OS === 'android') setSeed(readSeed());
        setMaterialYouState(materialYouOn);
        setModeState(initial);
      });
  }, []);

  // The wallpaper may change while the app is in the background, so read it again on return.
  useEffect(() => {
    if (!materialYou || Platform.OS !== 'android') return;
    setSeed(readSeed());
    const subscription = AppState.addEventListener('change', (state) => {
      if (state === 'active') setSeed(readSeed());
    });
    return () => subscription.remove();
  }, [materialYou]);

  const setMode = useCallback((next: ThemeMode) => {
    Appearance.setColorScheme(next);
    setModeState(next);
    // Widgets take their theme from their own settings, not the app's.
    AsyncStorage.setItem(STORAGE_KEYS.theme, next).catch(() => {});
  }, []);

  const setMaterialYou = useCallback((on: boolean) => {
    setMaterialYouState(on);
    AsyncStorage.setItem(STORAGE_KEYS.materialYou, String(on)).catch(() => {});
  }, []);

  const value = useMemo<ThemeValue | null>(() => {
    if (!mode) return null;
    const source = colorSource(materialYou, SOURCE_PLATFORM.os, SOURCE_PLATFORM.apiLevel);
    const { colors, surfaces } = themeTokens(mode, source, seed);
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
    };
  }, [mode, setMode, materialYou, setMaterialYou, seed]);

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

/** The colors of a collection, split or food from its hex; null for the theme's own. */
export function useTint(hex?: string | null): Tint {
  const { mode, colors } = useTheme();
  return tintOf(mode, hex, colors);
}

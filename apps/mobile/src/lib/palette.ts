/**
 * Airbnb × Uber palette. Kept free of React so the home screen widgets, which
 * render in a headless task, use exactly the same colors as the app.
 */
export type ThemeMode = 'light' | 'dark';

export type HexColor = `#${string}`;

export interface Palette {
  canvas: HexColor;
  /** Bottom sheets and modal screens. */
  sheet: HexColor;
  /** Hero containers and tactile pills. */
  raised: HexColor;
  /** Tracks, inputs and icon buttons. */
  sunken: HexColor;
  ink: HexColor;
  ink2: HexColor;
  ink3: HexColor;
  hairline: HexColor;
  strong: HexColor;
  primary: HexColor;
  onPrimary: HexColor;
  done: HexColor;
  semi: HexColor;
  miss: HexColor;
  doneSoft: HexColor;
  semiSoft: HexColor;
  missSoft: HexColor;
}

export const PALETTES: Record<ThemeMode, Palette> = {
  light: {
    canvas: '#FFFFFF',
    sheet: '#FFFFFF',
    raised: '#FFFFFF',
    sunken: '#F2F2F2',
    ink: '#222222',
    ink2: '#717171',
    ink3: '#8A8A8A',
    hairline: '#EBEBEB',
    strong: '#DDDDDD',
    primary: '#000000',
    onPrimary: '#FFFFFF',
    done: '#008A05',
    semi: '#D97706',
    miss: '#C13515',
    doneSoft: '#E8F5E9',
    semiSoft: '#FEF3E2',
    missSoft: '#FCEBE8',
  },
  dark: {
    canvas: '#000000',
    sheet: '#121212',
    raised: '#121212',
    sunken: '#1C1C1C',
    ink: '#FFFFFF',
    ink2: '#A1A1AA',
    ink3: '#8B8B93',
    hairline: '#262626',
    strong: '#3A3A3A',
    primary: '#FFFFFF',
    onPrimary: '#000000',
    done: '#22C55E',
    semi: '#F59E0B',
    miss: '#EF4444',
    doneSoft: '#0C2A17',
    semiSoft: '#2E2008',
    missSoft: '#30100F',
  },
};

/**
 * Experimental Material You. A static Material 3 tonal palette (blue seed) that
 * stands in for the wallpaper colors wherever a real string is required:
 * react-native-svg and Lucide icons cannot paint a PlatformColor.
 */
export const MATERIAL_PALETTES: Record<ThemeMode, Palette> = {
  light: {
    ...PALETTES.light,
    canvas: '#FEFBFF',
    sheet: '#F1F0F7',
    raised: '#F1F0F7',
    sunken: '#E1E2EC',
    ink: '#1A1B20',
    ink2: '#44474F',
    ink3: '#757780',
    hairline: '#E3E2E9',
    strong: '#C5C6D0',
    primary: '#3B5BA9',
    onPrimary: '#FFFFFF',
  },
  dark: {
    ...PALETTES.dark,
    canvas: '#1A1B20',
    sheet: '#2F3036',
    raised: '#2F3036',
    sunken: '#44474F',
    ink: '#E3E2E9',
    ink2: '#C5C6D0',
    ink3: '#8F909A',
    hairline: '#303137',
    strong: '#5D5F68',
    primary: '#ADC6FF',
    onPrimary: '#111111',
  },
};

/**
 * Where the colors come from: the monochrome default, the static Material 3
 * palette, or the live Android 12+ wallpaper palette.
 */
export type ColorSource = 'mono' | 'material' | 'wallpaper';

/** Android 12 (API 31) added the system_accent and system_neutral color resources. */
export const DYNAMIC_COLOR_MIN_API = 31;

export function colorSource(materialYou: boolean, os: string, apiLevel: number): ColorSource {
  if (!materialYou || os !== 'android') return 'mono';
  return apiLevel >= DYNAMIC_COLOR_MIN_API ? 'wallpaper' : 'material';
}

/** Large filled areas of plain React Native views; they may follow the wallpaper. */
export type SurfaceRole = 'canvas' | 'sheet' | 'raised' | 'sunken' | 'primary' | 'bar' | 'indicator';

type Tone = 10 | 50 | 100 | 200 | 600 | 700 | 800 | 900;
/** An AOSP `android.R.color.system_*` resource, resolved by PlatformColor. */
export type SystemColor = `@android:color/system_${'accent1' | 'accent2' | 'neutral1' | 'neutral2'}_${Tone}`;

/** A surface paint: a literal color, or a wallpaper color that only native views can resolve. */
export type Paint = HexColor | SystemColor;

const WALLPAPER: Record<ThemeMode, Record<SurfaceRole, SystemColor>> = {
  light: {
    canvas: '@android:color/system_neutral1_10',
    sheet: '@android:color/system_neutral1_50',
    raised: '@android:color/system_neutral1_50',
    sunken: '@android:color/system_neutral2_100',
    primary: '@android:color/system_accent1_600',
    bar: '@android:color/system_neutral1_50',
    indicator: '@android:color/system_accent2_100',
  },
  dark: {
    canvas: '@android:color/system_neutral1_900',
    sheet: '@android:color/system_neutral1_800',
    raised: '@android:color/system_neutral1_800',
    sunken: '@android:color/system_neutral2_700',
    primary: '@android:color/system_accent1_200',
    bar: '@android:color/system_neutral1_800',
    indicator: '@android:color/system_accent2_700',
  },
};

/** The secondary container behind the active tab, for the static Material 3 palette. */
const MATERIAL_INDICATOR: Record<ThemeMode, HexColor> = { light: '#DBE2F9', dark: '#3F4759' };

export interface ThemeTokens {
  /** Literal colors, safe everywhere: SVG charts, Lucide icons, widgets, string math. */
  colors: Palette;
  /** Background paints for plain React Native views only. */
  surfaces: Record<SurfaceRole, Paint>;
}

export function themeTokens(mode: ThemeMode, source: ColorSource): ThemeTokens {
  const colors = source === 'mono' ? PALETTES[mode] : MATERIAL_PALETTES[mode];
  if (source === 'wallpaper') return { colors, surfaces: WALLPAPER[mode] };
  return {
    colors,
    surfaces: {
      canvas: colors.canvas,
      sheet: colors.sheet,
      raised: colors.raised,
      sunken: colors.sunken,
      primary: colors.primary,
      bar: source === 'mono' ? colors.canvas : colors.sheet,
      indicator: source === 'mono' ? colors.sunken : MATERIAL_INDICATOR[mode],
    },
  };
}

/** Score thresholds shared by every chart: ≥80 done, 50–79 semi, below that miss. */
export function scoreColor(palette: Palette, score: number): HexColor {
  if (score >= 80) return palette.done;
  return score >= 50 ? palette.semi : palette.miss;
}

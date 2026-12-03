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

/** Score thresholds shared by every chart: ≥80 done, 50–79 semi, below that miss. */
export function scoreColor(palette: Palette, score: number): HexColor {
  if (score >= 80) return palette.done;
  return score >= 50 ? palette.semi : palette.miss;
}

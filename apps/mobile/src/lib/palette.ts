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
  /** The ribbon behind Today's graph, and its color while you are behind. */
  stage: HexColor;
  missStage: HexColor;
  /** Status colors: done or climbing, semi or steady, missed or declining. Text-safe on every surface. */
  done: HexColor;
  semi: HexColor;
  miss: HexColor;
  /** The wash behind an error message. */
  missSoft: HexColor;
}

// Status colors are tones of fixed hues, like the rest of the palette. Under Material You each
// hue is harmonized toward the wallpaper's, so green, amber and red sit with an olive or a blue
// theme instead of fighting it. Chroma stays low: these mark data, they are not decoration.

type Status = 'done' | 'semi' | 'miss';

const DEGREE = Math.PI / 180;

/** OKLCH hue and chroma of each status before harmonizing. */
const STATUS: Record<Status, { hue: number; chroma: number }> = {
  done: { hue: 145 * DEGREE, chroma: 0.1 },
  semi: { hue: 75 * DEGREE, chroma: 0.1 },
  miss: { hue: 27 * DEGREE, chroma: 0.12 },
};

/**
 * CIE L* of the status ink, the error wash and the ribbon while behind. Ink 40 on light surfaces
 * (tone 90 and up) and 80 on dark ones (tone 30 and below) keeps at least 4.5:1, whatever the hue.
 */
const STATUS_TONES: Record<ThemeMode, { ink: number; wash: number; stage: number }> = {
  light: { ink: 40, wash: 94, stage: 90 },
  dark: { ink: 80, wash: 25, stage: 25 },
};

/** Material 3 turns a status hue toward the theme's by half the gap, never more than this. */
const MAX_HARMONY = 15 * DEGREE;

/** Material 3's harmonize step: `hue` turned toward `source` by half the gap, at most 15°. */
export function harmonize(hue: number, source: number): number {
  const gap = Math.atan2(Math.sin(source - hue), Math.cos(source - hue));
  return hue + Math.sign(gap) * Math.min(Math.abs(gap) / 2, MAX_HARMONY);
}

/** The status tokens for a mode; `sourceHue` is the theme's primary OKLCH hue under Material You. */
export function statusColors(mode: ThemeMode, sourceHue: number | null): Pick<Palette, Status | 'missSoft' | 'missStage'> {
  const { ink, wash, stage } = STATUS_TONES[mode];
  const pick = (status: Status, lstar: number, scale = 1) => {
    const { hue, chroma } = STATUS[status];
    return tone(sourceHue === null ? hue : harmonize(hue, sourceHue), chroma * scale, lstar);
  };
  return {
    done: pick('done', ink),
    semi: pick('semi', ink),
    miss: pick('miss', ink),
    missSoft: pick('miss', wash, 0.4),
    missStage: pick('miss', stage, 0.6),
  };
}

export const PALETTES: Record<ThemeMode, Palette> = {
  light: {
    canvas: '#FFFFFF',
    sheet: '#FFFFFF',
    raised: '#FFFFFF',
    sunken: '#F2F2F2',
    ink: '#222222',
    ink2: '#717171',
    ink3: '#757575',
    hairline: '#EBEBEB',
    strong: '#DDDDDD',
    primary: '#000000',
    onPrimary: '#FFFFFF',
    stage: '#F7F7F7',
    ...statusColors('light', null),
    // The gray secondary ink needs a paler and a darker ribbon than the tonal palettes do.
    missStage: '#FFF5F3',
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
    stage: '#1C1C1C',
    ...statusColors('dark', null),
    missStage: '#47211D',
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
    stage: '#DAE2FF',
    ...statusColors('light', hueOf('#3B5BA9')),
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
    stage: '#16305F',
    ...statusColors('dark', hueOf('#ADC6FF')),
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
export type SurfaceRole = 'canvas' | 'sheet' | 'raised' | 'card' | 'sunken' | 'primary' | 'bar';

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
    card: '@android:color/system_neutral1_50',
    sunken: '@android:color/system_neutral2_100',
    primary: '@android:color/system_accent1_600',
    bar: '@android:color/system_neutral2_100',
  },
  dark: {
    canvas: '@android:color/system_neutral1_900',
    sheet: '@android:color/system_neutral1_800',
    raised: '@android:color/system_neutral1_800',
    card: '@android:color/system_neutral1_800',
    sunken: '@android:color/system_neutral2_700',
    primary: '@android:color/system_accent1_200',
    bar: '@android:color/system_neutral1_800',
  },
};

export interface ThemeTokens {
  /** Literal colors, safe everywhere: SVG charts, Lucide icons, widgets, string math. */
  colors: Palette;
  /** Background paints for plain React Native views only. */
  surfaces: Record<SurfaceRole, Paint>;
}

/**
 * `seed` is the wallpaper's main color, when Android reports one. It wins over the
 * system_accent resources, which some skins (HyperOS, MIUI) leave on the AOSP blue.
 */
export function themeTokens(mode: ThemeMode, source: ColorSource, seed: HexColor | null = null): ThemeTokens {
  if (source !== 'mono' && seed) {
    const colors = paletteFromSeed(mode, seed);
    return { colors, surfaces: literalSurfaces(mode, colors) };
  }
  const colors = source === 'mono' ? PALETTES[mode] : MATERIAL_PALETTES[mode];
  return { colors, surfaces: source === 'wallpaper' ? WALLPAPER[mode] : literalSurfaces(mode, colors) };
}

/** The floating bar must stand out from the canvas: darker than it in light mode, lighter in dark. */
function literalSurfaces(mode: ThemeMode, colors: Palette): Record<SurfaceRole, HexColor> {
  const { canvas, sheet, raised, sunken, primary } = colors;
  // Plain light is white on white, so a card without an outline takes the pale gray there.
  const card = raised === canvas ? colors.stage : raised;
  return { canvas, sheet, raised, card, sunken, primary, bar: mode === 'light' ? sunken : raised };
}

// Material 3 tonal palettes from one seed color. Hue and chroma come from OKLCH; each
// tone is a CIE L* (0 black … 100 white), as in Material's HCT, solved to an exact
// relative luminance. WCAG contrast depends on luminance alone, so a pair of tones
// has the same contrast for every seed: tone 40 on 100 is 6.5:1, 80 on 20 is 7.7:1.

type Rgb = [number, number, number];

/** Which tonal palette and tone each token takes, per mode. */
type Tonal = 'p' | 'c' | 'n' | 'nv';
type ToneSpec = readonly [Tonal, number];
type SeededRole = 'canvas' | 'sheet' | 'raised' | 'sunken' | 'ink' | 'ink2' | 'ink3' | 'hairline' | 'strong' | 'primary' | 'onPrimary' | 'stage';

const SEED_TONES: Record<ThemeMode, Record<SeededRole, ToneSpec>> = {
  light: {
    canvas: ['n', 99],
    sheet: ['n', 95],
    raised: ['n', 95],
    sunken: ['nv', 90],
    ink: ['n', 10],
    ink2: ['nv', 30],
    ink3: ['nv', 50],
    hairline: ['n', 90],
    strong: ['nv', 80],
    primary: ['p', 40],
    onPrimary: ['p', 100],
    stage: ['c', 90],
  },
  dark: {
    canvas: ['n', 10],
    sheet: ['n', 20],
    raised: ['n', 20],
    sunken: ['nv', 30],
    ink: ['n', 90],
    ink2: ['nv', 80],
    ink3: ['nv', 60],
    hairline: ['n', 25],
    strong: ['nv', 40],
    primary: ['p', 80],
    onPrimary: ['p', 20],
    stage: ['c', 20],
  },
};

/** The strongest primary chroma; more turns tone 40 garish. A muted seed is doubled up to it. */
const MAX_CHROMA = 0.14;
/** A large area in full color shouts, most of all in green and yellow, which sRGB shows at their strongest. */
const CONTAINER_CHROMA = 0.08;
/** Below this OKLCH chroma a wallpaper swatch reads as gray. */
const COLORFUL_CHROMA = 0.04;
const HEX = /^#[0-9A-F]{6}$/i;

/** The full Material You palette for a `#RRGGBB` seed. */
export function paletteFromSeed(mode: ThemeMode, seed: HexColor): Palette {
  const [, a, b] = oklab(seed);
  const hue = Math.atan2(b, a);
  const primary = Math.min(MAX_CHROMA, 2 * Math.hypot(a, b));
  const chroma: Record<Tonal, number> = { p: primary, c: Math.min(CONTAINER_CHROMA, primary), n: primary / 13, nv: primary / 9 };
  const tones = SEED_TONES[mode];
  const pick = (role: SeededRole) => {
    const [palette, t] = tones[role];
    return tone(hue, chroma[palette], t);
  };
  const roles = Object.fromEntries(
    (Object.keys(tones) as SeededRole[]).map((role) => [role, pick(role)]),
  ) as Record<SeededRole, HexColor>;
  // A gray wallpaper has no hue to harmonize toward.
  const status = statusColors(mode, primary >= COLORFUL_CHROMA ? hue : null);
  return { ...PALETTES[mode], ...roles, ...status };
}

/** The first colorful wallpaper swatch, else the main one; null without a valid `#RRGGBB`. */
export function seedFrom(swatches: readonly (string | null | undefined)[]): HexColor | null {
  const valid = swatches.filter((value): value is HexColor => !!value && HEX.test(value));
  return valid.find((value) => chromaOf(value) >= COLORFUL_CHROMA) ?? valid[0] ?? null;
}

/** OKLCH hue in radians. */
export function hueOf(hex: HexColor): number {
  const [, a, b] = oklab(hex);
  return Math.atan2(b, a);
}

function chromaOf(hex: HexColor): number {
  const [, a, b] = oklab(hex);
  return Math.hypot(a, b);
}

function toLinear(channel: number): number {
  const c = channel / 255;
  return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
}

function fromLinear(c: number): number {
  const v = c <= 0.0031308 ? 12.92 * c : 1.055 * c ** (1 / 2.4) - 0.055;
  return Math.round(Math.min(1, Math.max(0, v)) * 255);
}

function oklab(hex: HexColor): Rgb {
  const [r, g, b] = [1, 3, 5].map((i) => toLinear(parseInt(hex.slice(i, i + 2), 16)));
  const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b);
  const m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b);
  const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);
  return [
    0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s,
    1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s,
    0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s,
  ];
}

/** Linear sRGB of an OKLCH color; channels outside 0…1 are out of gamut. */
function linearRgb(lightness: number, chroma: number, hue: number): Rgb {
  const a = chroma * Math.cos(hue);
  const b = chroma * Math.sin(hue);
  const l = (lightness + 0.3963377774 * a + 0.2158037573 * b) ** 3;
  const m = (lightness - 0.1055613458 * a - 0.0638541728 * b) ** 3;
  const s = (lightness - 0.0894841775 * a - 1.291485548 * b) ** 3;
  return [
    4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s,
    -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s,
    -0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s,
  ];
}

function inGamut(rgb: Rgb): boolean {
  return rgb.every((c) => c >= -1e-4 && c <= 1 + 1e-4);
}

/** The most chroma, up to `chroma`, that sRGB can show at this lightness and hue. */
function gamutChroma(lightness: number, chroma: number, hue: number): number {
  if (inGamut(linearRgb(lightness, chroma, hue))) return chroma;
  let [lo, hi] = [0, chroma];
  for (let i = 0; i < 20; i++) {
    const mid = (lo + hi) / 2;
    if (inGamut(linearRgb(lightness, mid, hue))) lo = mid;
    else hi = mid;
  }
  return lo;
}

/** The sRGB color of this hue and chroma (reduced to fit) whose CIE L* is `lstar`. */
function tone(hue: number, chroma: number, lstar: number): HexColor {
  const target = lstar > 8 ? ((lstar + 16) / 116) ** 3 : lstar / 903.2963;
  let [lo, hi] = [0, 1];
  let rgb: Rgb = [0, 0, 0];
  for (let i = 0; i < 32; i++) {
    const mid = (lo + hi) / 2;
    rgb = linearRgb(mid, gamutChroma(mid, chroma, hue), hue);
    const y = 0.2126 * rgb[0] + 0.7152 * rgb[1] + 0.0722 * rgb[2];
    if (y < target) lo = mid;
    else hi = mid;
  }
  return `#${rgb.map((c) => fromLinear(c).toString(16).padStart(2, '0')).join('').toUpperCase()}`;
}

/** Score thresholds shared by every chart: ≥80 done, 50–79 semi, below that miss. */
export function scoreColor(palette: Palette, score: number): HexColor {
  if (score >= 80) return palette.done;
  return score >= 50 ? palette.semi : palette.miss;
}

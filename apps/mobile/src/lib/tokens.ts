/**
 * Every size the app draws with. Colors live in palette.ts; spacing, corner
 * radii, control heights and hairlines live here, so each screen uses the same
 * scale. ESLint rejects a literal `borderRadius` anywhere else in apps/mobile.
 */

/** 4-point spacing scale for gaps and padding. */
export const SPACE = { xs: 4, sm: 8, md: 12, lg: 16, xl: 20, xxl: 24 } as const;

/** Horizontal page inset shared by screens, rows and sheets. */
export const GUTTER = SPACE.xl;

export const RADIUS = {
  /** Chart legend swatches. */
  mark: 2,
  /** Small tiles such as set numbers and weight chips. */
  sm: 8,
  /** Buttons, inputs and cards. */
  md: 12,
  /** Grouped panels. */
  lg: 16,
  /** Bottom sheets, dialogs and the cards on Today. */
  sheet: 28,
  /** The bottom of Today's ribbon, covers and the outer corners of a graph's card. */
  ribbon: 32,
  /** The outer corners of a group of rows, and the corners where two rows meet. */
  group: 24,
  joint: 6,
  /** The floating bottom bar. */
  bar: 30,
  /** The floating add button, and the answers of an open goal. */
  add: 22,
  answer: 18,
  /** Fully round: pills, segmented tracks, circular buttons and dots. */
  pill: 999,
} as const;

/** Heights of interactive controls. */
export const CONTROL = {
  button: 48,
  /** Sign-in and sign-up buttons, at the height of Google's sign-in button. */
  buttonTall: 52,
  buttonSmall: 36,
  /** One segment of a segmented track; the track adds `trackInset` on each side. */
  segmented: 36,
  input: 50,
  iconButton: 40,
  /** Gap between a segmented track and its selected fill. */
  trackInset: 3,
} as const;

/** Between the rows of a group, and between a graph's card and the tiles under it. */
export const JOINT = 3;

/** Width of dividers and outlines. */
export const HAIRLINE = 1;

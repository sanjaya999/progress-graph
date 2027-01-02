/** The colors of the walkthrough, from the theme's own. Free of React Native, so it runs under `node --test`. */
import type { HexColor, Palette, ThemeMode } from '../palette.ts';
import { FOOD } from '../nutritionView.ts';
import { mix, tintOf } from '../tint.ts';

export interface WelcomeLook {
  stage: HexColor;
  ink: HexColor;
  tone: HexColor;
  onTone: HexColor;
  /** Secondary words on the stage and on its tiles. */
  quiet: HexColor;
  /** Lines of paper. */
  grid: HexColor;
  /** The card at the foot, and what on it or on a tile is not done yet. */
  slot: HexColor;
  open: HexColor;
  tile: HexColor;
  face: HexColor;
  limb: HexColor;
  muscle: HexColor;
  water: HexColor;
  waterBehind: HexColor;
  /** Below the line of what leaves the phone. */
  ground: HexColor;
  street: HexColor;
  lane: HexColor;
  park: HexColor;
  river: HexColor;
  /** A day, from none of its goals done to all. */
  levels: readonly HexColor[];
  food: { stage: HexColor; tone: HexColor; onTone: HexColor; soft: HexColor };
  /** The goals to pick, which lie on the app's canvas. */
  canvas: HexColor;
  card: HexColor;
  badge: HexColor;
  picked: HexColor;
  hint: HexColor;
}

/** How much of a day's green each level holds, as on the map in Analytics. */
const LEVELS = [0.28, 0.5, 0.74, 1];

export function welcomeLook(mode: ThemeMode, colors: Palette): WelcomeLook {
  const { stage, ink, ink2, primary: tone, onPrimary: onTone, canvas, raised, done } = colors;
  const isDark = mode === 'dark';
  // Black on white needs paler grays than a color does.
  const isPlainLight = !isDark && tone === '#000000';
  const toned = (share: number, plain = share) => mix(stage, tone, isPlainLight ? plain : share);
  const card = raised === canvas ? stage : raised;
  const food = tintOf(mode, FOOD, colors);
  return {
    stage, ink, tone, onTone, canvas, card,
    quiet: mix(ink2, ink, isDark ? 0.25 : isPlainLight ? 0.85 : 0.45),
    grid: mix(stage, ink, isDark ? 0.13 : 0.11),
    slot: toned(0.17, 0.09),
    open: toned(0.3, 0.19),
    tile: isDark ? mix(stage, '#000000', 0.3) : isPlainLight ? mix(stage, '#000000', 0.055) : mix(stage, '#FFFFFF', 0.62),
    face: toned(0.22),
    limb: toned(0.2, 0.13),
    muscle: toned(0.32, 0.24),
    water: toned(isDark ? 0.8 : 0.62),
    waterBehind: toned(isDark ? 0.5 : 0.4),
    ground: isPlainLight ? '#FFFFFF' : toned(isDark ? 0.08 : 0.05),
    street: toned(0.17, 0.09),
    lane: toned(0.11, 0.05),
    park: toned(0.07, 0.03),
    river: toned(0.27, 0.15),
    levels: [mix(stage, ink, 0.14), ...LEVELS.map((share) => mix(stage, done, share))],
    food: { stage: food.stage, tone: food.tone, onTone: food.onTone, soft: food.soft },
    badge: mix(card, tone, 0.24),
    picked: mix(card, tone, 0.2),
    hint: ink2,
  };
}

/**
 * The colors one widget draws with, from its config and the device: whether
 * the system is dark, and the wallpaper's seed color when Android reports one.
 */
import { MATERIAL_PALETTES, PALETTES, paletteFromSeed } from '../lib/palette.ts';
import type { HexColor, Palette, ThemeMode } from '../lib/palette.ts';
import type { WidgetConfig } from './config.ts';

export type RgbaColor = `rgba(${number}, ${number}, ${number}, ${number})`;
export type WidgetColor = HexColor | RgbaColor;

export interface DeviceLook {
  systemDark: boolean;
  /** The wallpaper's seed color; null without one. */
  seed: HexColor | null;
}

export interface Look {
  mode: ThemeMode;
  colors: Palette;
  /** The card behind everything. */
  card: WidgetColor;
  /** The card's outline; none on a translucent card, where it reads as a frame. */
  edge: HexColor | null;
}

/** How much of the card a translucent background keeps. */
export const TRANSLUCENT_ALPHA = 0.72;

export function withAlpha(hex: HexColor, alpha: number): RgbaColor {
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
  return `rgba(${r}, ${g}, ${b}, ${alpha})`;
}

function paletteFor(config: WidgetConfig, mode: ThemeMode, seed: HexColor | null): Palette {
  if (config.theme !== 'materialYou') return PALETTES[mode];
  // Without a wallpaper color, the app's static Material 3 palette stands in.
  return seed ? paletteFromSeed(mode, seed).colors : MATERIAL_PALETTES[mode];
}

export function resolveLook(config: WidgetConfig, device: DeviceLook): Look {
  const mode: ThemeMode =
    config.theme === 'light' || config.theme === 'dark' ? config.theme : device.systemDark ? 'dark' : 'light';
  const colors = paletteFor(config, mode, device.seed);
  const solid = config.background === 'solid';
  return {
    mode,
    colors,
    card: solid ? colors.raised : withAlpha(colors.raised, TRANSLUCENT_ALPHA),
    edge: solid ? colors.hairline : null,
  };
}

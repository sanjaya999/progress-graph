/**
 * One color family from one hex: a collection, a gym split, or food. Free of React, so it runs under
 * `node --test`; screens read it through `useTint` in theme.tsx.
 */
import { paletteFromSeed } from './palette.ts';
import type { HexColor, Palette, ThemeMode } from './palette.ts';

export interface Tint {
  /** The strong color: a main button, a filled badge, and text or lines on `stage`. */
  tone: HexColor;
  /** Text and icons on `tone`. */
  onTone: HexColor;
  /** The large quiet area: a cover, a graph's card, an open badge. */
  stage: HexColor;
  /** The empty part of a badge or tank on `stage`. */
  soft: HexColor;
  /** Text and icons on `soft`. */
  onSoft: HexColor;
}

const HEX = /^#[0-9A-F]{6}$/i;
/** How much of `tone` the empty part of a badge holds, as on the covers. */
const SOFT = 0.22;
/** On light paper `tone` alone is too pale for small words on `soft`. */
const DEEPER = 0.3;

const channels = (hex: HexColor) => [1, 3, 5].map((at) => parseInt(hex.slice(at, at + 2), 16));

/** `share` of `over` laid on `under`. */
export function mix(under: HexColor, over: HexColor, share: number): HexColor {
  const [a, b] = [channels(under), channels(over)];
  return `#${a.map((value, index) => Math.round(value + (b[index] - value) * share).toString(16).padStart(2, '0')).join('').toUpperCase()}`;
}

function family(mode: ThemeMode, { primary: tone, onPrimary: onTone, stage }: Palette): Tint {
  return { tone, onTone, stage, soft: mix(stage, tone, SOFT), onSoft: mode === 'dark' ? tone : mix(tone, '#000000', DEEPER) };
}

const byHex = new Map<string, Tint>();
const byTheme = new WeakMap<Palette, Tint>();

/** The family of `hex` in this mode; without a valid `#RRGGBB`, the theme's own. Near-black gives grays that follow the mode. */
export function tintOf(mode: ThemeMode, hex: string | null | undefined, theme: Palette): Tint {
  if (!hex || !HEX.test(hex)) {
    let own = byTheme.get(theme);
    if (!own) byTheme.set(theme, (own = family(mode, theme)));
    return own;
  }
  const key = `${mode}${hex.toUpperCase()}`;
  let found = byHex.get(key);
  if (!found) byHex.set(key, (found = family(mode, paletteFromSeed(mode, hex as HexColor))));
  return found;
}

/** A badge's color and that of what is on it. */
export interface Look {
  fill: HexColor;
  ink: HexColor;
}

/** What a card is painted with; plain light is white on white, so a card takes the pale gray there. */
const cardOf = (theme: Palette) => (theme.raised === theme.canvas ? theme.stage : theme.raised);
/** Two colors this close, in their furthest channel, look like one. */
const ALIKE = 12;
const alike = (a: HexColor, b: HexColor) => channels(a).every((value, index) => Math.abs(value - channels(b)[index]) < ALIKE);

/** The gray of badges and round buttons on a card, which stands out from it in every theme. */
export const quietLook = (theme: Palette): Look => ({ fill: alike(theme.sunken, cardOf(theme)) ? theme.strong : theme.sunken, ink: theme.ink });

/** A badge on a card that is not filled: the family's quiet color under its strong one. */
export const openLook = (tint: Tint, theme: Palette): Look =>
  alike(tint.stage, cardOf(theme)) ? { fill: tint.soft, ink: tint.onSoft } : { fill: tint.stage, ink: tint.tone };

/** The empty part of a badge that lies on a card, and the badge of a day there: a hint of the family's color. */
export function paleLook(tint: Tint, theme: Palette): Look {
  const fill = mix(cardOf(theme), tint.tone, 0.24);
  return { fill, ink: readable(tint.tone, theme.ink, fill) };
}

function luminance(hex: HexColor): number {
  const [r, g, b] = channels(hex).map((value) => (value <= 10 ? value / 255 / 12.92 : ((value / 255 + 0.055) / 1.055) ** 2.4));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}
const contrast = (a: HexColor, b: HexColor) => {
  const [high, low] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (high + 0.05) / (low + 0.05);
};

/** `color` where it can be read on `under`, or the nearest to it on the way to `ink` that can. */
function readable(color: HexColor, ink: HexColor, under: HexColor): HexColor {
  for (let share = 0; share < 1; share += 0.2) {
    const mixed = mix(color, ink, share);
    if (contrast(mixed, under) >= 4.5) return mixed;
  }
  return ink;
}

/** Secondary words on a large colored area: the theme's gray where it can be read, or the nearest to it that can. */
export const quietOn = (stage: HexColor, theme: Palette): HexColor => readable(theme.ink2, theme.ink, stage);

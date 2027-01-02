/** What a phone starts with that has never held an account. Free of React Native, so it runs under `node --test`. */
import { DYNAMIC_COLOR_MIN_API } from './palette.ts';

export interface Phone {
  os: string;
  apiLevel: number;
  /** The stored switch: 'true', 'false', or null when it was never touched. */
  stored: string | null;
  /** Anything the app left here before: storage keys, or folders of its data. Null when that cannot be told. */
  traces: readonly string[] | null;
}

/** Written by the app itself before anybody signs in, so it says nothing about who was here. */
const SAYS_NOTHING: ReadonlySet<string> = new Set(['pg.materialYou']);

/**
 * Whether the app takes the wallpaper's colors. A new install does; a phone on which the app was used before
 * keeps what it had, also if nobody ever touched the switch. Without wallpaper colors nothing changes.
 */
export function startsWithWallpaper({ os, apiLevel, stored, traces }: Phone): boolean {
  if (stored !== null) return stored === 'true';
  if (os !== 'android' || apiLevel < DYNAMIC_COLOR_MIN_API) return false;
  return traces !== null && traces.every((trace) => SAYS_NOTHING.has(trace));
}

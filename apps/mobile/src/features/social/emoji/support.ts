import type { Emoji } from '@progress-graph/core';
import { Platform } from 'react-native';

/** The newest Emoji version each system's own font draws: [system version, Emoji version], newest first. */
const ANDROID: ReadonlyArray<readonly [number, number]> = [
  [38, 18], [37, 17], [36, 16], [35, 15.1], [34, 15], [32, 14], [31, 13.1], [30, 13], [29, 12],
];
const IOS: ReadonlyArray<readonly [number, number]> = [
  [27.4, 18], [26.4, 17], [18.4, 16], [17.4, 15.1], [16.4, 15], [15.4, 14], [14.5, 13.1], [14.2, 13], [13.2, 12.1],
];

const system = Number.parseFloat(String(Platform.Version));
const newest = (Platform.OS === 'ios' ? IOS : ANDROID).find(([version]) => system >= version)?.[1] ?? 0;

/** False when this phone would draw an empty box or two emoji side by side. */
export const isDrawable = (emoji: Emoji) => emoji.version <= newest;

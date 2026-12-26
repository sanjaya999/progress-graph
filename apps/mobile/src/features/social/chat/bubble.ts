import type { ColorValue } from 'react-native';

import { useTheme } from '../../../lib/theme';
import { RADIUS } from '../../../lib/tokens';

export interface BubbleColors {
  /** For plain views. */
  fill: ColorValue;
  /** Literal, for SVG and icons. */
  ink: string;
  ink2: string;
}

/** Mine is the primary color; in plain dark mode a white bubble glares, so there it is a raised gray. */
export function useBubble(mine: boolean): BubbleColors {
  const { colors, surfaces, mode, isMaterialYou } = useTheme();
  if (!mine) return { fill: surfaces.sunken, ink: colors.ink, ink2: colors.ink2 };
  if (mode === 'dark' && !isMaterialYou) return { fill: colors.strong, ink: colors.ink, ink2: `${colors.ink}B3` };
  return { fill: surfaces.primary, ink: colors.onPrimary, ink2: `${colors.onPrimary}C2` };
}

const ROUND = RADIUS.lg + 2;
/** Where a bubble meets the next one of its run. */
const JOINED = RADIUS.sm - 2;

export function bubbleCorners(mine: boolean, first: boolean, last: boolean) {
  const top = first ? ROUND : JOINED;
  const bottom = last ? ROUND : JOINED;
  return mine
    ? { borderTopLeftRadius: ROUND, borderBottomLeftRadius: ROUND, borderTopRightRadius: top, borderBottomRightRadius: bottom }
    : { borderTopRightRadius: ROUND, borderBottomRightRadius: ROUND, borderTopLeftRadius: top, borderBottomLeftRadius: bottom };
}

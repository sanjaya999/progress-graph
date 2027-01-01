/** Corners of a row in a tonal group: wide at the ends of the group, small where two rows meet. Free of React Native, so it runs under `node --test`. */
import { RADIUS } from './tokens.ts';

export function rowCorners(index: number, count: number) {
  const top = index === 0 ? RADIUS.group : RADIUS.joint;
  const bottom = index === count - 1 ? RADIUS.group : RADIUS.joint;
  return { borderTopLeftRadius: top, borderTopRightRadius: top, borderBottomLeftRadius: bottom, borderBottomRightRadius: bottom };
}

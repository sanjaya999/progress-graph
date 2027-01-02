/** Corners of a tile in a group: wide at the four corners of the group, small where tiles meet. */
import { RADIUS } from '../../lib/tokens';

export interface Corners {
  borderTopLeftRadius: number;
  borderTopRightRadius: number;
  borderBottomLeftRadius: number;
  borderBottomRightRadius: number;
}

export function corners({ top, bottom, left, right }: { top: boolean; bottom: boolean; left: boolean; right: boolean }): Corners {
  const wide = (on: boolean) => (on ? RADIUS.sheet : RADIUS.sm);
  return {
    borderTopLeftRadius: wide(top && left),
    borderTopRightRadius: wide(top && right),
    borderBottomLeftRadius: wide(bottom && left),
    borderBottomRightRadius: wide(bottom && right),
  };
}

/** Where a picture sits while it is pinched. Pure, relative to the middle of the screen. */
export interface Zoom {
  scale: number;
  x: number;
  y: number;
}

export const REST: Zoom = { scale: 1, x: 0, y: 0 };
export const MAX_SCALE = 5;

/** Scales around the point between two fingers, which stays under them as they move. */
export function pinch(from: Zoom, ratio: number, start: { x: number; y: number }, now: { x: number; y: number }): Zoom {
  const scale = Math.min(MAX_SCALE, Math.max(0.6, from.scale * ratio));
  const grown = scale / from.scale;
  return { scale, x: now.x - (start.x - from.x) * grown, y: now.y - (start.y - from.y) * grown };
}

/** The nearest place without a gap at the edges. */
export function settle({ scale, x, y }: Zoom, picture: { width: number; height: number }, screen: { width: number; height: number }): Zoom {
  if (scale <= 1) return REST;
  const roomX = Math.max(0, (picture.width * scale - screen.width) / 2);
  const roomY = Math.max(0, (picture.height * scale - screen.height) / 2);
  const within = (value: number, room: number) => Math.min(room, Math.max(-room, value)) + 0;
  return { scale, x: within(x, roomX), y: within(y, roomY) };
}

/** The size a picture is drawn at to fit the screen. */
export function fitted(aspect: number, screen: { width: number; height: number }): { width: number; height: number } {
  const wide = screen.width / screen.height < aspect;
  return wide ? { width: screen.width, height: screen.width / aspect } : { width: screen.height * aspect, height: screen.height };
}

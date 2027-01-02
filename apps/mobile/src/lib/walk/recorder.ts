/**
 * What the recording page decides by itself, free of React Native so it runs under `node --test`:
 * how points that arrive join the walk on the screen, and the word for what the recorder does now.
 */
import type { RawTrackPoint } from './types.ts';

export type RecorderStatus = 'recording' | 'paused' | 'auto_paused' | 'permission_lost';

interface Arrived {
  id: string;
  pointsFromIndex: number;
  newPoints: readonly RawTrackPoint[];
  totalPoints: number;
}

/**
 * The points of the walk on the screen after something arrived from the recorder. `points` is null
 * when only the whole walk will do, `isOther` when what arrived is of another walk.
 */
export function joinPoints(heldId: string | null, held: RawTrackPoint[], arrived: Arrived): { points: RawTrackPoint[] | null; isOther: boolean } {
  if (heldId !== null && heldId !== arrived.id) return { points: null, isOther: true };
  if (arrived.newPoints.length > 0 && arrived.pointsFromIndex === held.length) return { points: [...held, ...arrived.newPoints], isOther: false };
  return { points: arrived.totalPoints === held.length ? held : null, isOther: false };
}

/** After the app was away: what was asked for, or null when the whole walk has to be read again. */
export function catchUp(heldId: string | null, held: RawTrackPoint[], arrived: Arrived | null): RawTrackPoint[] | null {
  if (!arrived || arrived.id !== heldId || arrived.pointsFromIndex !== held.length) return null;
  return arrived.newPoints.length > 0 ? [...held, ...arrived.newPoints] : held;
}

export const isStopped = (status: RecorderStatus | undefined) => status === 'paused' || status === 'auto_paused';

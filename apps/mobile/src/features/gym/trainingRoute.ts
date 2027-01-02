/**
 * Training is a page of its own over the tabs, but the Gym tab under it owns the workout, its typing and
 * its notification. The tab puts what training shows here, and the page reads it.
 */
import { useSyncExternalStore } from 'react';

import type { StageProps } from './Training';

let shown: StageProps | null = null;
const listeners = new Set<() => void>();

/** Null when the Gym tab goes away. */
export function showTraining(next: StageProps | null) {
  shown = next;
  listeners.forEach((listener) => listener());
}

const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => void listeners.delete(listener);
};

export const useTraining = () => useSyncExternalStore(subscribe, () => shown);

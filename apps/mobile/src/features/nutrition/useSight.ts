/** Whether the water card is on the screen and the page stands still, from where the card is and how far the page is scrolled. */
import { useState } from 'react';
import type { LayoutChangeEvent, LayoutRectangle, NativeScrollEvent, NativeSyntheticEvent } from 'react-native';

/** Without a scroll event for this long the page stands still. */
const STILL_MS = 300;

/** Told to who listens, and never to the page: a scroll that starts or ends must not draw the page again. */
export interface Sight {
  get: () => boolean;
  subscribe: (listener: () => void) => () => void;
}

/** Spread `onScroll` and `onLayout` on the page. `place` takes the card's own layout, and that of the view around it, which the card's is measured from. */
function createSight() {
  const at = { scroll: 0, page: 0, around: 0, top: 0, height: 0 };
  const listeners = new Set<() => void>();
  let seen = false;
  let still: ReturnType<typeof setTimeout> | undefined;
  const tell = (next: boolean) => {
    if (next === seen) return;
    seen = next;
    listeners.forEach((listener) => listener());
  };
  const look = () => {
    const begins = at.around + at.top - at.scroll;
    tell(at.height > 0 && begins < at.page && begins + at.height > 0);
  };
  return {
    sight: {
      get: () => seen,
      subscribe: (listener: () => void) => {
        listeners.add(listener);
        return () => void listeners.delete(listener);
      },
    } satisfies Sight,
    place: (what: 'around' | 'water', { y, height }: LayoutRectangle) => {
      Object.assign(at, what === 'around' ? { around: y } : { top: y, height });
      look();
    },
    onScroll: ({ nativeEvent }: NativeSyntheticEvent<NativeScrollEvent>) => {
      at.scroll = nativeEvent.contentOffset.y;
      tell(false);
      clearTimeout(still);
      still = setTimeout(look, STILL_MS);
    },
    onLayout: ({ nativeEvent }: LayoutChangeEvent) => {
      at.page = nativeEvent.layout.height;
      look();
    },
  };
}

export const useSight = () => useState(createSight)[0];

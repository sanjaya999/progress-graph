/** All ground walked, worked out once per list of walks and only after the page is on the screen. */
import { useFocusEffect } from 'expo-router';
import { useCallback, useState } from 'react';

import { buildGround } from '../../../lib/walk/ground';
import type { GroundPlace } from '../../../lib/walk/ground';
import type { WalkRecord } from '../../../lib/walk/types';

/** Long enough for the page to be drawn first: hundreds of walks take a moment on a slow phone. */
const AFTER_MS = 120;

let last: { feed: readonly WalkRecord[]; places: GroundPlace[] } | null = null;

/** Undefined until it is known. */
export function useGround(feed: readonly WalkRecord[]): GroundPlace[] | undefined {
  const [known, setKnown] = useState(() => (last?.feed === feed ? last : null));
  useFocusEffect(
    useCallback(() => {
      if (last?.feed === feed) {
        setKnown(last);
        return;
      }
      const timer = setTimeout(() => {
        last = { feed, places: buildGround(feed) };
        setKnown(last);
      }, AFTER_MS);
      return () => clearTimeout(timer);
    }, [feed]),
  );
  // The last ones stay while new ones are worked out.
  return known?.places;
}

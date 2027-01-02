/** What every card with a graph needs around it. */
import { addDays } from '@progress-graph/core';
import { useCallback, useState } from 'react';

import { shortDate } from '../../lib/format';
import { haptics } from '../../lib/haptics';
import { yearOf } from '../../lib/nutritionView';

/** The entry under the finger, forgotten as soon as other entries are drawn. */
export function useSelection(entries: unknown) {
  const [selection, setSelection] = useState<{ entries: unknown; index: number | null }>({ entries, index: null });
  const selected = selection.entries === entries ? selection.index : null;
  const onSelect = useCallback(
    (index: number | null) => {
      if (index !== null && selected === null) haptics.tap();
      setSelection({ entries, index });
    },
    [entries, selected],
  );
  return { selected, onSelect };
}

/** A day on the axis, short enough for its line. */
export function axisDate(dateKey: string, today: string): string {
  if (dateKey === today) return 'Today';
  if (dateKey === addDays(today, -1)) return 'Yesterday';
  return yearOf(dateKey, today) ? `${shortDate(dateKey).split(' ')[0]} ${dateKey.slice(0, 4)}` : shortDate(dateKey);
}

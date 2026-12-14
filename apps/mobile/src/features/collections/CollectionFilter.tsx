import type { Collection } from '@progress-graph/core';
import { useEffect } from 'react';

import { PillRow } from '../../components/ui';
import { useTheme } from '../../lib/theme';
import { collectionColor } from './shared';

const ALL = 'all';

/** `All` · each active collection. `value` is undefined for All. */
export function CollectionFilter({
  collections,
  value,
  onChange,
}: {
  /** Undefined while loading. */
  collections: readonly Collection[] | undefined;
  value: string | undefined;
  onChange: (collectionId: string | undefined) => void;
}) {
  const { colors } = useTheme();
  const gone = Boolean(value && collections && !collections.some((c) => c.id === value));

  // The selected collection was deleted or archived elsewhere.
  useEffect(() => {
    if (gone) onChange(undefined);
  }, [gone, onChange]);

  if (!collections?.length) return null;

  return (
    <PillRow
      options={[
        { value: ALL, label: 'All' },
        ...collections.map((c) => ({ value: c.id, label: c.name, dot: collectionColor(c.color, colors) })),
      ]}
      value={value ?? ALL}
      onChange={(next) => onChange(next === ALL ? undefined : next)}
    />
  );
}

import type { Collection } from '@progress-graph/core';
import { useEffect } from 'react';

import { PillRow } from '../../components/ui';
import { useTheme } from '../../lib/theme';
import { collectionColor } from './shared';

const ALL = 'all';
const NEW = '+new';

/** `All` · each active collection · `+ New`. `value` is undefined for All. */
export function CollectionFilter({
  collections,
  value,
  onChange,
  onNew,
}: {
  /** Undefined while loading. */
  collections: readonly Collection[] | undefined;
  value: string | undefined;
  onChange: (collectionId: string | undefined) => void;
  onNew?: () => void;
}) {
  const { colors } = useTheme();
  const gone = Boolean(value && collections && !collections.some((c) => c.id === value));

  // The selected collection was deleted or archived elsewhere.
  useEffect(() => {
    if (gone) onChange(undefined);
  }, [gone, onChange]);

  return (
    <PillRow
      options={[
        { value: ALL, label: 'All' },
        ...(collections ?? []).map((c) => ({ value: c.id, label: c.name, dot: collectionColor(c.color, colors) })),
        ...(onNew ? [{ value: NEW, label: '+ New' }] : []),
      ]}
      value={value ?? ALL}
      onChange={(next) => {
        if (next === NEW) onNew?.();
        else onChange(next === ALL ? undefined : next);
      }}
    />
  );
}

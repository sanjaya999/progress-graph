'use client';

import type { WeightUnit } from '@progress-graph/core';
import { usePreferences } from '@/components/providers/preferences-provider';
import { Segmented } from '@/components/ui/controls';

/** kg / lb switch persisted to preferences; every gym number re-renders in the new unit. */
export function UnitToggle({ className }: { className?: string }) {
  const { preferences, updatePreferences } = usePreferences();
  return (
    <Segmented<WeightUnit>
      className={className}
      label="Weight unit"
      value={preferences.weightUnit}
      onChange={(weightUnit) => {
        if (weightUnit !== preferences.weightUnit) void updatePreferences({ weightUnit });
      }}
      options={[{ value: 'kg', label: 'kg' }, { value: 'lb', label: 'lb' }]}
    />
  );
}

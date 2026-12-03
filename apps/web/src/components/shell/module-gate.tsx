'use client';

import type { UserPreferences } from '@progress-graph/core';
import type { ReactNode } from 'react';
import { usePreferences } from '@/components/providers/preferences-provider';
import { Button } from '@/components/ui/button';
import { Skeleton } from '@/components/ui/controls';

type ModuleKey = 'gymEnabled' | 'nutritionEnabled';

/** Renders children only when the module is on; otherwise a calm one-line prompt to enable it. */
export function ModuleGate({
  module, name, children,
}: {
  module: ModuleKey & keyof UserPreferences;
  name: string;
  children: ReactNode;
}) {
  const { preferences, isLoading, updatePreferences } = usePreferences();
  if (isLoading) return <Skeleton className="h-24 w-full rounded-2xl" />;
  if (preferences[module]) return <>{children}</>;
  return (
    <div className="mx-auto flex max-w-[560px] flex-col items-center gap-4 py-24 text-center">
      <p className="text-[15px] text-ink-2">{name} is turned off. Your data is kept.</p>
      <Button onClick={() => void updatePreferences({ [module]: true })}>Enable {name}</Button>
    </div>
  );
}

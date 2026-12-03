'use client';

import type { UserPreferences } from '@progress-graph/core';
import { createContext, useCallback, useContext, useMemo } from 'react';
import type { ReactNode } from 'react';
import { useAuth } from '@/components/providers/auth-provider';
import { useToast } from '@/components/providers/toast-provider';
import { api, errorMessage } from '@/lib/api-client';
import { useApi } from '@/lib/use-api';

/** Mirrors the server defaults so the shell can render before preferences load. */
export const DEFAULT_PREFERENCES: UserPreferences = { gymEnabled: true, nutritionEnabled: true, weightUnit: 'kg' };

interface PreferencesContextValue {
  preferences: UserPreferences;
  /** True until the first server response arrives. */
  isLoading: boolean;
  updatePreferences: (input: Partial<UserPreferences>) => Promise<boolean>;
}

const PreferencesContext = createContext<PreferencesContextValue | null>(null);

export function PreferencesProvider({ children }: { children: ReactNode }) {
  const { status } = useAuth();
  const toast = useToast();
  const { data, isLoading, mutate } = useApi(status === 'authenticated' ? 'preferences' : null, api.preferences.get);
  const preferences = data?.preferences ?? DEFAULT_PREFERENCES;

  /** Optimistic update; rolls back and toasts if the server rejects it. */
  const updatePreferences = useCallback(async (input: Partial<UserPreferences>) => {
    const rollback = mutate((current) => ({ preferences: { ...(current?.preferences ?? DEFAULT_PREFERENCES), ...input } }));
    try {
      const saved = await api.preferences.update(input);
      mutate(() => saved);
      return true;
    } catch (error) {
      rollback();
      toast(errorMessage(error, 'Could not save preferences'), { tone: 'error' });
      return false;
    }
  }, [mutate, toast]);

  const value = useMemo(
    () => ({ preferences, isLoading: status === 'authenticated' && isLoading, updatePreferences }),
    [preferences, status, isLoading, updatePreferences],
  );
  return <PreferencesContext.Provider value={value}>{children}</PreferencesContext.Provider>;
}

export function usePreferences() {
  const context = useContext(PreferencesContext);
  if (!context) throw new Error('usePreferences must be used within PreferencesProvider');
  return context;
}

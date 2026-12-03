'use client';

import type { UserPreferences } from '@progress-graph/core';
import { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import type { ReactNode } from 'react';
import { useAuth } from '@/components/providers/auth-provider';
import { useToast } from '@/components/providers/toast-provider';
import { api, errorMessage } from '@/lib/api-client';
import { useApi } from '@/lib/use-api';

/** Mirrors the server defaults so the shell can render before preferences load. */
export const DEFAULT_PREFERENCES: UserPreferences = { gymEnabled: true, nutritionEnabled: true, weightUnit: 'kg' };
const STORAGE_KEY = 'pg_preferences_v1';

function readCachedPreferences(): UserPreferences {
  if (typeof window === 'undefined') return DEFAULT_PREFERENCES;
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return DEFAULT_PREFERENCES;
    const parsed = JSON.parse(raw) as Partial<UserPreferences>;
    return {
      gymEnabled: typeof parsed.gymEnabled === 'boolean' ? parsed.gymEnabled : DEFAULT_PREFERENCES.gymEnabled,
      nutritionEnabled: typeof parsed.nutritionEnabled === 'boolean' ? parsed.nutritionEnabled : DEFAULT_PREFERENCES.nutritionEnabled,
      weightUnit: parsed.weightUnit === 'lb' ? 'lb' : 'kg',
    };
  } catch {
    return DEFAULT_PREFERENCES;
  }
}

function writeCachedPreferences(prefs: UserPreferences) {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(prefs));
  } catch {
    // Ignore storage quota or private-mode errors.
  }
}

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
  const [cached, setCached] = useState<UserPreferences>(DEFAULT_PREFERENCES);
  const { data, isLoading, mutate } = useApi(status === 'authenticated' ? 'preferences' : null, api.preferences.get);

  useEffect(() => {
    setCached(readCachedPreferences());
  }, []);

  useEffect(() => {
    if (data?.preferences) {
      setCached(data.preferences);
      writeCachedPreferences(data.preferences);
    }
  }, [data?.preferences]);

  const preferences = data?.preferences ?? cached;

  /** Optimistic update; rolls back and toasts if the server rejects it. */
  const updatePreferences = useCallback(async (input: Partial<UserPreferences>) => {
    const nextPrefs = { ...preferences, ...input };
    setCached(nextPrefs);
    writeCachedPreferences(nextPrefs);
    const rollback = mutate((current) => ({ preferences: { ...(current?.preferences ?? preferences), ...input } }));
    try {
      const saved = await api.preferences.update(input);
      mutate(() => saved);
      setCached(saved.preferences);
      writeCachedPreferences(saved.preferences);
      return true;
    } catch (error) {
      rollback();
      setCached(preferences);
      writeCachedPreferences(preferences);
      toast(errorMessage(error, 'Could not save preferences'), { tone: 'error' });
      return false;
    }
  }, [mutate, preferences, toast]);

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

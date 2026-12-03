'use client';

import { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import type { ReactNode } from 'react';
import { api, ApiError } from '@/lib/api-client';
import type { User } from '@/lib/api-client';
import { clearCache } from '@/lib/use-api';

type AuthStatus = 'loading' | 'authenticated' | 'unauthenticated';

interface AuthContextValue {
  status: AuthStatus;
  user: User | null;
  login: (email: string, password: string) => Promise<User>;
  register: (input: { email: string; password: string; name?: string }) => Promise<User>;
  logout: () => Promise<void>;
  refresh: () => Promise<void>;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<User | null>(null);
  const [status, setStatus] = useState<AuthStatus>('loading');

  const refresh = useCallback(async () => {
    try {
      const { user: current } = await api.auth.me();
      setUser(current);
      setStatus('authenticated');
    } catch (error) {
      if (error instanceof ApiError && error.status !== 401 && error.status !== 0) {
        console.error('Session check failed', error.status);
      }
      setUser(null);
      setStatus('unauthenticated');
    }
  }, []);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  useEffect(() => {
    const onUnauthorized = () => {
      clearCache();
      setUser(null);
      setStatus('unauthenticated');
    };
    window.addEventListener('pg:unauthorized', onUnauthorized);
    return () => window.removeEventListener('pg:unauthorized', onUnauthorized);
  }, []);

  const login = useCallback(async (email: string, password: string) => {
    const { user: next } = await api.auth.login({ email, password });
    clearCache();
    setUser(next);
    setStatus('authenticated');
    return next;
  }, []);

  const register = useCallback(async (input: { email: string; password: string; name?: string }) => {
    const { user: next } = await api.auth.register(input);
    clearCache();
    setUser(next);
    setStatus('authenticated');
    return next;
  }, []);

  const logout = useCallback(async () => {
    try {
      await api.auth.logout();
    } finally {
      clearCache();
      setUser(null);
      setStatus('unauthenticated');
    }
  }, []);

  const value = useMemo(
    () => ({ status, user, login, register, logout, refresh }),
    [status, user, login, register, logout, refresh],
  );
  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth() {
  const context = useContext(AuthContext);
  if (!context) throw new Error('useAuth must be used inside AuthProvider');
  return context;
}

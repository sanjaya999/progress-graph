import * as Linking from 'expo-linking';
import * as WebBrowser from 'expo-web-browser';
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import type { ReactNode } from 'react';

import { WorkoutLive } from '../../modules/workout-live';
import { refreshWidgets } from '../widgets/refreshWidgets';
import {
  ApiError,
  api,
  clearToken,
  getApiUrl,
  getToken,
  normalizeApiUrl,
  onUnauthorized,
  setApiUrl,
  setToken,
} from './api';
import type { Session, User } from './api';
import { cancelAllReminders, syncReminders } from './notifications';
import { APP_SCHEME } from './scheme';
import { STORAGE_KEYS, readJson, removeKeys, writeJson } from './storage';
import { attachSession, detachSession } from './sync';

export const OAUTH_REDIRECT_URI = `${APP_SCHEME}://auth/callback`;
const OAUTH_WINDOW_MS = 10 * 60 * 1000;

type Status = 'loading' | 'signedOut' | 'signedIn';

interface AuthValue {
  status: Status;
  user: User | null;
  login: (email: string, password: string) => Promise<void>;
  register: (email: string, password: string, name?: string) => Promise<void>;
  /** Resolves false when the user closes the browser without signing in. */
  loginWithGoogle: () => Promise<boolean>;
  logout: () => Promise<void>;
  /** Points the app at another server. A token never follows to a different server. */
  changeServer: (input: string) => Promise<string>;
}

const AuthContext = createContext<AuthValue | null>(null);

function tokenFromCallback(url: string): string | null {
  if (!url.startsWith(OAUTH_REDIRECT_URI)) return null;
  const match = /[#&]token=([^&]+)/.exec(url);
  return match ? decodeURIComponent(match[1]) : null;
}

export function AuthProvider({ children }: { children: ReactNode }) {
  const [status, setStatus] = useState<Status>('loading');
  const [user, setUser] = useState<User | null>(null);
  const exchange = useRef<{ token: string; result: Promise<boolean> } | null>(null);

  const signOutLocally = useCallback(async () => {
    await clearToken();
    await detachSession();
    await removeKeys(
      STORAGE_KEYS.user,
      STORAGE_KEYS.widgetCache,
      STORAGE_KEYS.oauthPending,
      STORAGE_KEYS.preferences,
    );
    setUser(null);
    setStatus('signedOut');
    await cancelAllReminders().catch(() => {});
    // The workout draft belongs to the account that just left.
    WorkoutLive.stop();
    await refreshWidgets();
  }, []);

  const afterSignIn = useCallback(() => {
    syncReminders({ prompt: true }).catch(() => {});
    refreshWidgets();
  }, []);

  const adopt = useCallback(
    async (session: Session) => {
      await removeKeys(STORAGE_KEYS.widgetCache);
      await setToken(session.token);
      await writeJson(STORAGE_KEYS.user, session.user);
      await attachSession(session.user.id);
      setUser(session.user);
      setStatus('signedIn');
      afterSignIn();
    },
    [afterSignIn],
  );

  /**
   * Accepts the token from the OAuth redirect only while a sign-in started on
   * this device is pending, so a crafted deep link can't swap the account.
   */
  const completeGoogle = useCallback(
    (url: string): Promise<boolean> => {
      const token = tokenFromCallback(url);
      if (!token) return Promise.resolve(false);
      // The redirect reaches both the browser session and the link listener;
      // both wait on the same attempt, so each sees its real outcome.
      if (exchange.current?.token === token) return exchange.current.result;

      const attempt = async () => {
        const startedAt = await readJson<number>(STORAGE_KEYS.oauthPending);
        if (!startedAt || Date.now() - startedAt > OAUTH_WINDOW_MS) return false;
        try {
          await setToken(token);
          const { user: profile } = await api.auth.me();
          await removeKeys(STORAGE_KEYS.oauthPending);
          await adopt({ token, user: profile });
          return true;
        } catch (error) {
          exchange.current = null;
          await clearToken();
          throw error;
        }
      };
      const result = attempt();
      exchange.current = { token, result };
      return result;
    },
    [adopt],
  );

  useEffect(() => {
    onUnauthorized(() => {
      signOutLocally();
    });
    return () => onUnauthorized(null);
  }, [signOutLocally]);

  useEffect(() => {
    let active = true;
    (async () => {
      const token = await getToken();
      if (!token) {
        // The app may have been restarted by the OAuth redirect itself.
        const url = await Linking.getInitialURL();
        const signedIn = url ? await completeGoogle(url).catch(() => false) : false;
        if (!signedIn && active) setStatus('signedOut');
        return;
      }
      const cached = await readJson<User>(STORAGE_KEYS.user);
      if (cached) await attachSession(cached.id);
      if (!active) return;
      // Trust the stored session straight away so the app opens offline.
      setUser(cached);
      setStatus('signedIn');
      try {
        const { user: fresh } = await api.auth.me();
        if (!active) return;
        await attachSession(fresh.id);
        setUser(fresh);
        await writeJson(STORAGE_KEYS.user, fresh);
        afterSignIn();
      } catch (error) {
        // A 401 is handled by the listener above; anything else keeps the session.
        if (!(error instanceof ApiError)) throw error;
      }
    })().catch(() => {
      if (active) setStatus('signedOut');
    });
    return () => {
      active = false;
    };
  }, [afterSignIn, completeGoogle]);

  useEffect(() => {
    const subscription = Linking.addEventListener('url', ({ url }) => {
      completeGoogle(url).catch(() => {});
    });
    return () => subscription.remove();
  }, [completeGoogle]);

  const login = useCallback(
    async (email: string, password: string) => {
      await adopt(await api.auth.login({ email: email.trim(), password }));
    },
    [adopt],
  );

  const register = useCallback(
    async (email: string, password: string, name?: string) => {
      await adopt(await api.auth.register({ email: email.trim(), password, name: name?.trim() || undefined }));
    },
    [adopt],
  );

  const loginWithGoogle = useCallback(async () => {
    const { googleEnabled } = await api.auth.providers();
    if (!googleEnabled) throw new Error('Google sign-in isn’t enabled on this server.');
    exchange.current = null;
    await writeJson(STORAGE_KEYS.oauthPending, Date.now());
    const base = await getApiUrl();
    const result = await WebBrowser.openAuthSessionAsync(
      `${base}/api/auth/google?platform=mobile&redirectUri=${encodeURIComponent(OAUTH_REDIRECT_URI)}`,
      OAUTH_REDIRECT_URI,
    );
    if (result.type !== 'success') return false;
    if (!(await completeGoogle(result.url))) throw new Error('Google sign-in didn’t complete. Try again.');
    return true;
  }, [completeGoogle]);

  const logout = useCallback(async () => {
    await api.auth.logout().catch(() => {});
    await signOutLocally();
  }, [signOutLocally]);

  const changeServer = useCallback(
    async (input: string) => {
      const next = normalizeApiUrl(input);
      if (next !== (await getApiUrl())) {
        const hadSession = Boolean(await getToken());
        if (hadSession) await signOutLocally();
        await setApiUrl(next);
        await removeKeys(STORAGE_KEYS.widgetCache);
        await refreshWidgets();
      }
      return next;
    },
    [signOutLocally],
  );

  const value = useMemo(
    () => ({ status, user, login, register, loginWithGoogle, logout, changeServer }),
    [status, user, login, register, loginWithGoogle, logout, changeServer],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthValue {
  const value = useContext(AuthContext);
  if (!value) throw new Error('useAuth must be used inside AuthProvider');
  return value;
}

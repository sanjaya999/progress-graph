import * as Linking from 'expo-linking';
import * as WebBrowser from 'expo-web-browser';
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import type { ReactNode } from 'react';

import { WalkTracker } from '../../modules/walk-tracker';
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
import type { OfflineProfile } from './local';
import { clearOfflineProfile, readOfflineProfile, writeOfflineProfile } from './local/profile';
import { leaveCall } from './callExit';
import { cancelAllReminders, syncReminders } from './notifications';
import { loadAppMode, setAppMode } from './offline';
import { APP_SCHEME } from './scheme';
import { endSocial, releasePush } from './social/background';
import { STORAGE_KEYS, readJson, removeKeys, writeJson } from './storage';
import { attachSession, detachSession, outbox } from './sync';
import { generateUuid } from './uuid';
import { wasJustMade } from './welcome/record';
import { beginWelcome, closeWelcome, isWelcomeOpen, resumeWelcome } from './welcome/session';

export const OAUTH_REDIRECT_URI = `${APP_SCHEME}://auth/callback`;
const OAUTH_WINDOW_MS = 10 * 60 * 1000;

/** Offline mode keeps every record on this phone under a local profile and never signs in. */
export type AuthState =
  | { status: 'loading' }
  | { status: 'signedOut' }
  /** `user` is null only until the first profile read after an upgrade. */
  | { status: 'signedIn'; user: User | null }
  | { status: 'offline'; profile: OfflineProfile };

export type AuthStatus = AuthState['status'];

/** Whose data the app shows: the signed-in user or the offline profile. Keys per-account storage by `id`. */
export interface Account {
  id: string;
  name: string;
  avatarUrl: string | null;
}

/** Signed in or offline: the app's screens have data to show. */
export function inSession(status: AuthStatus): boolean {
  return status === 'signedIn' || status === 'offline';
}

function accountOf(state: AuthState): Account | null {
  if (state.status === 'offline') return { id: state.profile.id, name: state.profile.name, avatarUrl: null };
  if (state.status === 'signedIn' && state.user) return state.user;
  return null;
}

function deviceTimeZone(): string {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC';
  } catch {
    return 'UTC';
  }
}

type AuthValue = AuthState & {
  account: Account | null;
  login: (email: string, password: string) => Promise<void>;
  register: (email: string, password: string, name?: string) => Promise<void>;
  /** Resolves false when the user closes the browser without signing in. */
  loginWithGoogle: () => Promise<boolean>;
  logout: () => Promise<void>;
  /** Points the app at another server. A token never follows to a different server. */
  changeServer: (input: string) => Promise<string>;
  /** Enters offline mode without any request, reusing the profile already on this phone if there is one. */
  startOffline: (name: string) => Promise<void>;
  /** Back to the sign-in screen. Local data stays for next time unless `wipe`. */
  leaveOffline: (options: { wipe: boolean }) => Promise<void>;
  renameOffline: (name: string) => Promise<void>;
};

const AuthContext = createContext<AuthValue | null>(null);

function tokenFromCallback(url: string): string | null {
  if (!url.startsWith(OAUTH_REDIRECT_URI)) return null;
  const match = /[#&]token=([^&]+)/.exec(url);
  return match ? decodeURIComponent(match[1]) : null;
}

export function AuthProvider({ children }: { children: ReactNode }) {
  const [state, setState] = useState<AuthState>({ status: 'loading' });
  const exchange = useRef<{ token: string; result: Promise<boolean> } | null>(null);

  /**
   * `wipeSocial` deletes this phone's messages and their key. A session that only ran out keeps
   * them sealed, so the same account signs back in without its recovery code; another account's
   * sign-in deletes them.
   */
  const signOutLocally = useCallback(async ({ wipeSocial }: { wipeSocial: boolean }) => {
    await leaveCall();
    await clearToken();
    await detachSession();
    await endSocial({ wipe: wipeSocial }).catch(() => {});
    await removeKeys(
      STORAGE_KEYS.user,
      STORAGE_KEYS.widgetCache,
      STORAGE_KEYS.oauthPending,
      STORAGE_KEYS.preferences,
      STORAGE_KEYS.emojiRecents,
    );
    setState({ status: 'signedOut' });
    closeWelcome();
    await cancelAllReminders().catch(() => {});
    // The workout draft and any live walk belong to the account that just left.
    WorkoutLive.stop();
    WalkTracker.stopRecording(false);
    await refreshWidgets();
  }, []);

  const afterSignIn = useCallback(() => {
    // The walkthrough asks for nothing; it does this again once it is over.
    syncReminders({ prompt: !isWelcomeOpen() }).catch(() => {});
    refreshWidgets();
  }, []);

  const adopt = useCallback(
    async (session: Session, isNew = false) => {
      await removeKeys(STORAGE_KEYS.widgetCache);
      await setToken(session.token);
      await writeJson(STORAGE_KEYS.user, session.user);
      await attachSession(session.user.id);
      // Somebody who brings their offline data along knows the app.
      const knowsApp = (await readJson(STORAGE_KEYS.offlineTransfer)) !== null;
      await (isNew && !knowsApp ? beginWelcome : resumeWelcome)(session.user.id);
      setState({ status: 'signedIn', user: session.user });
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
          await adopt({ token, user: profile }, wasJustMade(profile.createdAt, startedAt, Date.now()));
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
      signOutLocally({ wipeSocial: false });
    });
    return () => onUnauthorized(null);
  }, [signOutLocally]);

  useEffect(() => {
    let active = true;
    (async () => {
      if ((await loadAppMode()) === 'offline') {
        const profile = await readOfflineProfile().catch(() => null);
        if (profile) {
          await Promise.all([attachSession(profile.id), resumeWelcome(profile.id)]);
          if (!active) return;
          setState({ status: 'offline', profile });
          afterSignIn();
          return;
        }
        // Offline mode can't stand without its profile; start again from sign-in.
        await setAppMode('online');
      }
      const token = await getToken();
      if (!token) {
        // The app may have been restarted by the OAuth redirect itself.
        const url = await Linking.getInitialURL();
        const signedIn = url ? await completeGoogle(url).catch(() => false) : false;
        if (!signedIn && active) setState({ status: 'signedOut' });
        return;
      }
      const cached = await readJson<User>(STORAGE_KEYS.user);
      if (cached) await Promise.all([attachSession(cached.id), resumeWelcome(cached.id)]);
      if (!active) return;
      // Trust the stored session straight away so the app opens without a connection.
      setState({ status: 'signedIn', user: cached });
      try {
        const { user: fresh } = await api.auth.me();
        if (!active) return;
        await attachSession(fresh.id);
        setState({ status: 'signedIn', user: fresh });
        await writeJson(STORAGE_KEYS.user, fresh);
        afterSignIn();
      } catch (error) {
        // A 401 is handled by the listener above; anything else keeps the session.
        if (!(error instanceof ApiError)) throw error;
      }
    })().catch(() => {
      if (active) setState({ status: 'signedOut' });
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
      await adopt(await api.auth.register({ email: email.trim(), password, name: name?.trim() || undefined }), true);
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
    // First, while the server still knows this session.
    await leaveCall();
    await releasePush().catch(() => {});
    await api.auth.logout().catch(() => {});
    await signOutLocally({ wipeSocial: true });
  }, [signOutLocally]);

  const changeServer = useCallback(
    async (input: string) => {
      const next = normalizeApiUrl(input);
      if (next !== (await getApiUrl())) {
        const hadSession = Boolean(await getToken());
        if (hadSession) {
          await releasePush().catch(() => {});
          await signOutLocally({ wipeSocial: true });
        } else {
          // Left by a session on the old server that ran out.
          await endSocial({ wipe: true }).catch(() => {});
        }
        await setApiUrl(next);
        await removeKeys(STORAGE_KEYS.widgetCache);
        await refreshWidgets();
      }
      return next;
    },
    [signOutLocally],
  );

  const startOffline = useCallback(
    async (name: string) => {
      // A profile left from an earlier offline session owns the data still on this phone.
      const existing = await readOfflineProfile().catch(() => null);
      const chosen = name.trim();
      const profile: OfflineProfile = existing
        ? { ...existing, name: chosen || existing.name }
        : { id: generateUuid(), name: chosen || 'Me', createdAt: new Date().toISOString(), timeZone: deviceTimeZone() };
      await writeOfflineProfile(profile);
      await setAppMode('offline');
      await attachSession(profile.id);
      await (existing ? resumeWelcome : beginWelcome)(profile.id);
      setState({ status: 'offline', profile });
      afterSignIn();
    },
    [afterSignIn],
  );

  const leaveOffline = useCallback(
    async ({ wipe }: { wipe: boolean }) => {
      // Offline writes settle on this phone at once; let any still queued land before the queue detaches.
      await outbox.drain().catch(() => {});
      if (wipe) {
        const { wipeLocalData } = await import('./local');
        await wipeLocalData();
        await clearOfflineProfile();
      }
      await setAppMode('online');
      await signOutLocally({ wipeSocial: false });
    },
    [signOutLocally],
  );

  const renameOffline = useCallback(async (name: string) => {
    const chosen = name.trim();
    if (!chosen) throw new Error('Enter a name.');
    const existing = await readOfflineProfile();
    if (!existing) throw new Error('Offline mode has no profile on this phone.');
    const profile = { ...existing, name: chosen };
    await writeOfflineProfile(profile);
    setState((current) => (current.status === 'offline' ? { status: 'offline', profile } : current));
  }, []);

  const value = useMemo<AuthValue>(
    () => ({
      ...state,
      account: accountOf(state),
      login,
      register,
      loginWithGoogle,
      logout,
      changeServer,
      startOffline,
      leaveOffline,
      renameOffline,
    }),
    [state, login, register, loginWithGoogle, logout, changeServer, startOffline, leaveOffline, renameOffline],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthValue {
  const value = useContext(AuthContext);
  if (!value) throw new Error('useAuth must be used inside AuthProvider');
  return value;
}

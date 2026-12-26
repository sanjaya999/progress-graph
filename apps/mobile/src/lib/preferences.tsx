/**
 * Feature toggles and the weight unit. The cached copy renders first so tabs
 * never flicker; the server copy replaces it, and edits apply optimistically.
 * The rest timer length and its chime stay on the device: the server doesn't store them.
 */
import type { UserPreferences } from '@progress-graph/core';
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import { AppState } from 'react-native';

import { DEFAULT_REST_SECONDS, parseRestSeconds } from '../features/gym/workoutClock';
import { scheduleWidgetRefresh } from '../widgets/refreshWidgets';
import { api, errorMessage } from './api';
import { inSession, useAuth } from './auth';
import { haptics, toast } from './haptics';
import { STORAGE_KEYS, readJson, writeJson } from './storage';

export const DEFAULT_PREFERENCES: UserPreferences = {
  gymEnabled: true,
  nutritionEnabled: true,
  weightUnit: 'kg',
  documentsEnabled: false,
};

/** Modules kept on this phone, not the account: Screen time and Walk read this phone, the Vault never leaves it, and the server stores none of them. */
export interface DeviceModules {
  screenTimeEnabled: boolean;
  walkEnabled: boolean;
  assistantEnabled: boolean;
  vaultEnabled: boolean;
}

export const DEFAULT_DEVICE_MODULES: DeviceModules = {
  screenTimeEnabled: false,
  walkEnabled: false,
  assistantEnabled: true,
  vaultEnabled: false,
};

interface PreferencesValue {
  preferences: UserPreferences;
  /** False until the cached copy has been read, so nothing flashes on launch. */
  ready: boolean;
  /** True once the server has answered this session, so `preferences` is live rather than cached. */
  synced: boolean;
  updatePreferences: (patch: Partial<UserPreferences>) => void;
  /** Rest between sets, in seconds: one of REST_PRESETS. */
  restSeconds: number;
  setRestSeconds: (seconds: number) => void;
  /** Whether a chime plays when a rest ends (Android). On unless turned off. */
  restSound: boolean;
  setRestSound: (on: boolean) => void;
  deviceModules: DeviceModules;
  updateDeviceModules: (patch: Partial<DeviceModules>) => void;
}

const PreferencesContext = createContext<PreferencesValue | null>(null);

/** The device's IANA zone, such as Asia/Kathmandu, or undefined where Intl cannot say. */
function deviceTimeZone(): string | undefined {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone || undefined;
  } catch {
    return undefined;
  }
}

export function PreferencesProvider({ children }: { children: ReactNode }) {
  const { status } = useAuth();
  const [preferences, setPreferences] = useState<UserPreferences>(DEFAULT_PREFERENCES);
  const [ready, setReady] = useState(false);
  const [synced, setSynced] = useState(false);
  const [restSeconds, setRestState] = useState(DEFAULT_REST_SECONDS);
  const [restSound, setRestSoundState] = useState(true);
  const [deviceModules, setDeviceModules] = useState(DEFAULT_DEVICE_MODULES);
  const [deviceReady, setDeviceReady] = useState(false);

  /** The last value the server (or its cache) confirmed. */
  const confirmed = useRef<UserPreferences>(DEFAULT_PREFERENCES);
  /** Edits not yet acknowledged, oldest first. */
  const pending = useRef<Array<Partial<UserPreferences>>>([]);
  const queue = useRef<Promise<void>>(Promise.resolve());
  /** Bumped on every edit and account change so stale replies are dropped. */
  const generation = useRef(0);
  const session = useRef(0);

  /** The preferences the widgets were last drawn with: the modules, the weight unit and the week's plan. */
  const widgetPreferences = useRef<string | null>(null);

  const publish = useCallback(() => {
    const next = pending.current.reduce<UserPreferences>((all, patch) => ({ ...all, ...patch }), confirmed.current);
    setPreferences(next);
    const drawn = JSON.stringify([next.nutritionEnabled, next.gymEnabled, next.weightUnit, next.workoutSchedule ?? null]);
    const redraw = widgetPreferences.current !== drawn;
    widgetPreferences.current = drawn;
    writeJson(STORAGE_KEYS.preferences, next).then(() => {
      if (redraw) scheduleWidgetRefresh();
    });
  }, []);

  const fetchLatest = useCallback(async () => {
    const started = generation.current;
    try {
      const { preferences: server } = await api.preferences.get();
      if (started !== generation.current || pending.current.length > 0) return;
      confirmed.current = server;
      setSynced(true);
      publish();
      // Email reminders run in this zone. Servers before them leave the field out and would refuse it.
      const zone = deviceTimeZone();
      if ('timeZone' in server && zone && server.timeZone !== zone) {
        const reported = await api.preferences.update({ timeZone: zone });
        if (started !== generation.current || pending.current.length > 0) return;
        confirmed.current = reported.preferences;
        publish();
      }
    } catch {
      // Offline, or a server without this endpoint: the cached copy stands.
    }
  }, [publish]);

  useEffect(() => {
    session.current++;
    generation.current++;
    pending.current = [];
    confirmed.current = DEFAULT_PREFERENCES;
    setSynced(false);
    if (!inSession(status)) {
      setPreferences(DEFAULT_PREFERENCES);
      setReady(false);
      return;
    }
    let active = true;
    const started = generation.current;
    (async () => {
      const cached = await readJson<UserPreferences>(STORAGE_KEYS.preferences);
      if (!active) return;
      if (cached && started === generation.current) {
        confirmed.current = { ...DEFAULT_PREFERENCES, ...cached };
        setPreferences(confirmed.current);
      }
      setReady(true);
      await fetchLatest();
    })();
    const subscription = AppState.addEventListener('change', (state) => {
      if (state === 'active') fetchLatest();
    });
    return () => {
      active = false;
      subscription.remove();
    };
  }, [status, fetchLatest]);

  useEffect(() => {
    readJson<unknown>(STORAGE_KEYS.restSeconds).then((raw) => setRestState(parseRestSeconds(raw)));
    readJson<unknown>(STORAGE_KEYS.restSound).then((raw) => setRestSoundState(raw !== false));
    readJson<Partial<DeviceModules>>(STORAGE_KEYS.deviceModules).then((raw) => {
      setDeviceModules({ ...DEFAULT_DEVICE_MODULES, ...raw });
      setDeviceReady(true);
    });
  }, []);

  const updateDeviceModules = useCallback((patch: Partial<DeviceModules>) => {
    setDeviceModules((current) => {
      const next = { ...current, ...patch };
      writeJson(STORAGE_KEYS.deviceModules, next);
      return next;
    });
  }, []);

  const setRestSeconds = useCallback((seconds: number) => {
    setRestState(seconds);
    writeJson(STORAGE_KEYS.restSeconds, seconds);
  }, []);

  const setRestSound = useCallback((on: boolean) => {
    setRestSoundState(on);
    writeJson(STORAGE_KEYS.restSound, on);
  }, []);

  const updatePreferences = useCallback(
    (patch: Partial<UserPreferences>) => {
      generation.current++;
      pending.current.push(patch);
      publish();
      const owner = session.current;
      // Writes run in order so quick toggles can't land out of order.
      queue.current = queue.current.then(async () => {
        if (owner !== session.current) return;
        try {
          const { preferences: server } = await api.preferences.update(patch);
          if (owner !== session.current) return;
          confirmed.current = server;
          setSynced(true);
        } catch (error) {
          if (owner !== session.current) return;
          haptics.error();
          toast(errorMessage(error), { alert: true });
        }
        pending.current.shift();
        publish();
      });
    },
    [publish],
  );

  const value = useMemo(
    () => ({
      preferences,
      // The tab bar is drawn from both, so neither may flash in late.
      ready: ready && deviceReady,
      synced,
      updatePreferences,
      restSeconds,
      setRestSeconds,
      restSound,
      setRestSound,
      deviceModules,
      updateDeviceModules,
    }),
    [preferences, ready, deviceReady, synced, updatePreferences, restSeconds, setRestSeconds, restSound, setRestSound, deviceModules, updateDeviceModules],
  );

  return <PreferencesContext.Provider value={value}>{children}</PreferencesContext.Provider>;
}

export function usePreferences(): PreferencesValue {
  const value = useContext(PreferencesContext);
  if (!value) throw new Error('usePreferences must be used inside PreferencesProvider');
  return value;
}

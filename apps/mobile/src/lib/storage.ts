import AsyncStorage from '@react-native-async-storage/async-storage';

export const STORAGE_KEYS = {
  apiUrl: 'pg.apiUrl',
  theme: 'pg.theme',
  materialYou: 'pg.materialYou',
  user: 'pg.user',
  widgetCache: 'pg.widgetCache',
  oauthPending: 'pg.oauthPending',
  starterFavorites: 'pg.starterFavorites',
  preferences: 'pg.preferences',
  workoutDraft: 'pg.workoutDraft',
  /** Today's typing and rest clock on the Gym tab; the sets themselves are saved as they are ticked. */
  gymToday: 'pg.gymToday',
  /** Which body the muscle map and the water tank draw. This phone only. */
  body: 'pg.body',
  outbox: 'pg.outbox',
  /** Suffixed with the account id; see useAccountValue. */
  workoutSchedule: 'pg.workoutSchedule',
  weightGoal: 'pg.weightGoal',
  /** Whether a collection’s chart draws the previous window as a ghost. */
  chartGhost: 'pg.chartGhost',
  /** Default rest between sets, in seconds. Kept on this device only. */
  restSeconds: 'pg.restSeconds',
  /** Whether the phone chimes when a rest ends. Kept on this device only; absent means on. */
  restSound: 'pg.restSound',
  /** `offline` while the app keeps everything on this phone; absent means it talks to the server. */
  appMode: 'pg.appMode',
  /** The offline data waiting to move into the account signed in next; see onlineImport. */
  offlineTransfer: 'pg.offlineTransfer',
  /** Progress of an offline backup being replayed into the account, so a retry skips finished work. */
  onlineImport: 'pg.onlineImport',
  /** Screen time per finished day, kept after Android's week-long record forgets it. This phone only. */
  screenTimeDays: 'pg.screenTimeDays',
  screenTimeNights: 'pg.screenTimeNights',
  autoGoals: 'pg.autoGoals',
  /** Legacy daily limit link. Migrated when the owning account opens. */
  screenTimeGoal: 'pg.screenTimeGoal',
  /** Modules switched on for this phone only: Screen time, the Vault and the assistant. See DeviceModules. */
  deviceModules: 'pg.deviceModules',
  /** Suffixed with the account id: the two tabs chosen for the bottom bar. */
  barTabs: 'pg.barTabs',
  /** The account whose messages this phone holds, so another account's sign-in can delete them. */
  socialOwner: 'pg.socialOwner',
  emojiRecents: 'pg.emojiRecents',
  /** Account-scoped local walks and walk settings. */
  walkData: 'pg.walkData',
  /** Account-scoped local queue of finished app walks pending backup. */
  walkQueue: 'pg.walkQueue',
  /** The last walk begun, and whether the phone could count steps then. */
  walkCounting: 'pg.walkCounting',
  /** Account-scoped: whether this account shares its weekly steps with friends. */
  stepBoard: 'pg.stepBoard',
  /** Account-scoped: how far a new account's walkthrough is. Gone once it is over. */
  welcome: 'pg.welcome',
} as const;

export async function readJson<T>(key: string): Promise<T | null> {
  try {
    const raw = await AsyncStorage.getItem(key);
    return raw ? (JSON.parse(raw) as T) : null;
  } catch {
    return null;
  }
}

export async function writeJson(key: string, value: unknown): Promise<void> {
  try {
    await AsyncStorage.setItem(key, JSON.stringify(value));
  } catch {
    // Caches are conveniences; a full disk must not break the action that filled them.
  }
}

export async function removeKeys(...keys: string[]): Promise<void> {
  try {
    await AsyncStorage.multiRemove(keys);
  } catch {
    // See writeJson.
  }
}

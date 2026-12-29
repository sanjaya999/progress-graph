/** Typed client for every endpoint in `src/app/api` of sanjaya999/progress-graph-web. */
import AsyncStorage from '@react-native-async-storage/async-storage';
import { clientContext, NdjsonParser } from '@progress-graph/core';
import { fetch as streamingFetch } from 'expo/fetch';
import * as SecureStore from 'expo-secure-store';
import type { ImageURISource } from 'react-native';

import type {
  AnalyticsRange,
  AssistantConnectionTest,
  AssistantConversation,
  AssistantConversationDetail,
  AssistantDecision,
  AssistantImageInput,
  AssistantSettings,
  AssistantSettingsInput,
  AssistantStreamEvent,
  Cadence,
  CalorieLog,
  CheckIn,
  Collection,
  CollectionSummary,
  DailyNote,
  DailyNutritionSummary,
  DocFolder,
  DocumentAskInput,
  DocumentListing,
  DocumentRecord,
  DocumentUpload,
  DocumentViewTicket,
  EquipmentType,
  ExerciseDefinition,
  ExerciseProgress,
  FoodItem,
  GhostComparison,
  Goal,
  GymSummary,
  HeatmapCell,
  LoggedExerciseSummary,
  MealType,
  MomentumPoint,
  MuscleDistributionPoint,
  MuscleGroup,
  NoteField,
  NutritionTarget,
  Nutrients,
  OutcomeDistribution,
  PreviousExerciseSets,
  RecordedCheckInStatus,
  Reminder,
  ReminderChannel,
  Task,
  TrendStatus,
  TrendSummary,
  CheckInStatus,
  UserPreferences,
  VariationComparison,
  VariationExercise,
  WaterLog,
  WeekdayPatternPoint,
  WeeklyVolumePoint,
  WeightLog,
  WeightPoint,
  WidgetSummary,
  WorkoutSessionWithSets,
  WorkoutSet,
  WorkoutVariation,
} from '@progress-graph/core';

import type { LocalRequest } from './local';
import { appMode, loadAppMode } from './offline';
import { STORAGE_KEYS } from './storage';

export const DEFAULT_API_URL = (
  process.env.EXPO_PUBLIC_API_URL || 'https://progress-graph.vercel.app'
).replace(/\/+$/, '');

const TOKEN_KEY = 'pg.token';

// ---------------------------------------------------------------------------
// Response shapes (as serialised by the web app)
// ---------------------------------------------------------------------------

export interface User {
  id: string;
  email: string;
  name: string;
  avatarUrl: string | null;
  createdAt: string;
}

export interface Session {
  user: User;
  token: string;
}

export type ServerGoal = Goal & { id: string; sortOrder: number };
export type ServerCheckIn = CheckIn & { id: string };
export type ServerCalorieLog = CalorieLog & { id: string };
export type ServerWaterLog = WaterLog & { id: string };
export type ServerWeightLog = WeightLog & { id: string };
export type ServerReminder = Reminder & { id: string };

export type ServerFood = FoodItem & { isCustom: boolean; isFavorite: boolean };

/** A saved meal stores per-serving snapshots, so it survives food edits. */
export interface MealSnapshot extends Nutrients {
  foodItemId?: string;
  name: string;
  servingLabel?: string;
  quantity: number;
}

export interface ServerMeal {
  id: string;
  name: string;
  items: MealSnapshot[];
  createdAt: string;
}

export interface NutritionDay {
  target: NutritionTarget;
  logs: ServerCalorieLog[];
  waterLogs: ServerWaterLog[];
  summary: DailyNutritionSummary;
  weightLog: ServerWeightLog | null;
}

export interface NutritionTrendPoint {
  dateKey: string;
  calories: number;
  protein: number;
  calorieTarget: number;
  proteinTarget: number;
}

export interface Analytics {
  points: MomentumPoint[];
  summary: TrendSummary;
  nutritionTrend: NutritionTrendPoint[];
  weightSeries: WeightPoint[];
  dailyNotes: DailyNote[];
  // Added in 1.1. Optional so the app keeps working against an older self-hosted server.
  heatmap?: HeatmapCell[];
  weekdayPattern?: WeekdayPatternPoint[];
  outcomeDistribution?: OutcomeDistribution;
  collectionSummaries?: CollectionSummary[];
  // Added in 1.2. Optional for cached responses and older servers.
  ghost?: GhostComparison;
}

/** A collection together with its scores over the requested range. */
export type ServerCollection = Collection & CollectionSummary;

export interface CollectionDetail {
  collection: Collection;
  /** Includes archived goals. */
  goals: ServerGoal[];
  /** Full history up to the requested date. */
  checkIns: ServerCheckIn[];
  points: MomentumPoint[];
  summary: TrendSummary;
}

export interface CollectionInput {
  name: string;
  description?: string | null;
  color?: string;
  startDate?: string | null;
  targetDate?: string | null;
}

export type ServerExercise = ExerciseDefinition;
export type ServerWorkoutSet = WorkoutSet & { id: string; sessionId: string };
export type ServerWorkout = Omit<WorkoutSessionWithSets, 'sets'> & {
  sets: ServerWorkoutSet[];
  totalVolumeKg: number;
  workingSetsCount: number;
};

export interface WorkoutSetInput {
  /** Client UUID, so a replayed save keeps one copy. */
  id?: string;
  exerciseId: string;
  exerciseName?: string;
  muscleGroup?: MuscleGroup;
  equipment?: EquipmentType;
  setNumber?: number;
  weightKg: number;
  reps: number;
  rpe?: number | null;
  isWarmup?: boolean;
}

export type WorkoutSetPatch = Partial<Pick<WorkoutSetInput, 'setNumber' | 'weightKg' | 'reps' | 'rpe' | 'isWarmup'>>;

export interface WorkoutInput {
  /** Client UUID, so a replayed save keeps one copy. */
  id?: string;
  title?: string;
  dateKey: string;
  durationMin?: number | null;
  notes?: string | null;
  variationId?: string | null;
  sets?: WorkoutSetInput[];
}

export interface VariationInput {
  split: string;
  name: string;
  exercises?: VariationExercise[];
  isDefault?: boolean;
}

export type VariationPatch = Partial<Pick<VariationInput, 'name' | 'exercises' | 'isDefault'>>;

export interface CustomExerciseInput {
  name: string;
  muscleGroup: MuscleGroup;
  equipment: EquipmentType;
  notes?: string | null;
}

export type GymRange = '30d' | '90d' | 'all';

export interface GymAnalytics {
  summary: GymSummary;
  weeklyVolume: WeeklyVolumePoint[];
  muscleDistribution: MuscleDistributionPoint[];
  previousByExercise: Record<string, PreviousExerciseSets>;
  exerciseProgress: (ExerciseProgress & { exerciseId: string }) | null;
  loggedExercises: LoggedExerciseSummary[];
}

export interface WidgetSummaryResponse {
  dateKey: string;
  momentumIndex: number;
  delta7d: number;
  trendStatus: TrendStatus;
  streakDays: number;
  /** Absent in snapshots cached by, or served by, versions before 1.1. */
  bestStreakDays?: number;
  todayCompletionRate: number | null;
  todayDoneCount: number;
  todaySemiDoneCount: number;
  todayTotalCount: number;
  sparkline7d: Array<{
    dateKey: string;
    label: string;
    index: number;
    delta: number;
    completionRate: number | null;
  }>;
  calorieTarget: number;
  /** Absent from older servers and the snapshots they left in the cache. */
  waterTargetMl?: number;
  nutrition: DailyNutritionSummary | null;
  latestWeight: WeightPoint | null;
  topGoals: Array<{ id: string; title: string; weight: number; status: CheckInStatus }>;
  /** The three collections climbing fastest. Absent from older servers. */
  topCollections?: WidgetSummary['topCollections'];
}

export interface GoalInput {
  cadence: Cadence;
  category: string;
  title: string;
  description?: string;
  weight: number;
  collectionId?: string | null;
}

export type GoalPatch = Partial<Omit<GoalInput, 'description'>> & {
  description?: string | null;
  archivedAt?: string | null;
};

export interface CalorieLogInput extends Nutrients {
  /** Client UUID, so a replayed save keeps one copy. */
  id?: string;
  dateKey: string;
  mealType: MealType;
  name: string;
  foodItemId?: string;
  servingLabel?: string;
}

export interface FoodInput extends Nutrients {
  name: string;
  servingLabel: string;
  category: string;
  isFavorite?: boolean;
}

export interface TaskInput {
  title: string;
  dateKey: string;
  doneAt?: string | null;
  /** Its one reminder, at this time on `dateKey`; null removes it. Ticking the task removes it too. */
  remindAt?: string | null;
}

export interface ReminderInput {
  goalId?: string | null;
  title: string;
  message?: string | null;
  channel: ReminderChannel;
  timeOfDay: string;
  daysOfWeek: number[];
  enabled: boolean;
  /** Also email it. Leave out for servers before email reminders. */
  email?: boolean;
  /** A one-off reminder's date; `null` repeats on `daysOfWeek`. */
  dateKey?: string | null;
}

// ---------------------------------------------------------------------------
// Configuration: server URL and token
// ---------------------------------------------------------------------------

// Every request needs the server URL and token. Both are read from storage once,
// then kept in memory and updated by the setters below.
let apiUrl: Promise<string> | null = null;
let token: Promise<string | null> | null = null;

export function getApiUrl(): Promise<string> {
  apiUrl ??= AsyncStorage.getItem(STORAGE_KEYS.apiUrl).then(
    (stored) => stored || DEFAULT_API_URL,
    () => DEFAULT_API_URL,
  );
  return apiUrl;
}

/** Throws with a message suitable for display when the input is not usable. */
export function normalizeApiUrl(input: string): string {
  const trimmed = input.trim().replace(/\/+$/, '');
  if (!trimmed) return DEFAULT_API_URL;
  const withScheme = /^[a-z][a-z\d+.-]*:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`;
  const match = /^(https?):\/\/([^/\s?#@]+)(\/[^\s?#]*)?$/i.exec(withScheme);
  if (!match) throw new Error('Enter a server address such as https://example.com');
  // Release builds refuse cleartext traffic, and the token must not travel unencrypted.
  if (match[1].toLowerCase() === 'http' && !__DEV__) {
    throw new Error('The server address must use https://');
  }
  return withScheme;
}

/** Keeps the in-memory copy equal to storage: `value` once written, re-read if writing failed. */
function remember<T>(write: Promise<void>, value: T, assign: (next: Promise<T> | null) => void): Promise<void> {
  return write.then(
    () => assign(Promise.resolve(value)),
    (error: unknown) => {
      assign(null);
      throw error;
    },
  );
}

export function setApiUrl(url: string): Promise<void> {
  const write =
    url === DEFAULT_API_URL ? AsyncStorage.removeItem(STORAGE_KEYS.apiUrl) : AsyncStorage.setItem(STORAGE_KEYS.apiUrl, url);
  return remember(write, url, (next) => (apiUrl = next));
}

export function getToken(): Promise<string | null> {
  // A restored backup can leave a value the device key cannot decrypt.
  token ??= SecureStore.getItemAsync(TOKEN_KEY).catch(() => null);
  return token;
}

/** Where to load a chat photo from: a local URI as it is, a server path with the session's token. */
export async function photoSource(url: string): Promise<ImageURISource> {
  if (!url.startsWith('/')) return { uri: url };
  if (await isOffline()) throw notAvailableOffline();
  const [baseUrl, bearer] = await Promise.all([getApiUrl(), getToken()]);
  return { uri: `${baseUrl}${url}`, ...(bearer ? { headers: { Authorization: `Bearer ${bearer}` } } : {}) };
}

export function setToken(value: string): Promise<void> {
  return remember(SecureStore.setItemAsync(TOKEN_KEY, value), value, (next) => (token = next));
}

export function clearToken(): Promise<void> {
  return remember(SecureStore.deleteItemAsync(TOKEN_KEY), null, (next) => (token = next));
}

/**
 * Whose data requests reach: the session token online, `offline` for the
 * store on this phone, null when signed out. Changes when the account does.
 */
export async function getSessionKey(): Promise<string | null> {
  return (await isOffline()) ? 'offline' : getToken();
}

// ---------------------------------------------------------------------------
// Transport
// ---------------------------------------------------------------------------

export class ApiError extends Error {
  constructor(
    /** HTTP status, or 0 when the server could not be reached. */
    readonly status: number,
    message: string,
    /** Machine-readable reason, when the endpoint gives one. */
    readonly code?: string,
  ) {
    super(message);
    this.name = 'ApiError';
  }
}

const notAvailableOffline = () => new ApiError(403, 'Not available offline');

async function isOffline(): Promise<boolean> {
  return (appMode() ?? (await loadAppMode())) === 'offline';
}

/** Endpoints only the server can answer. Offline mode refuses them without a request. */
const SERVER_ONLY_PATHS = ['/api/auth/', '/api/assistant/', '/api/docs', '/api/reminders/test-email', '/api/social', '/api/walks'];

// Loaded on first offline use, so online sessions never open the database.
let localBackend: Promise<typeof import('./local')> | null = null;

/** Answers from the on-device store. Never touches the network. */
async function requestOffline<T>(request: LocalRequest): Promise<T> {
  if (SERVER_ONLY_PATHS.some((prefix) => request.path.startsWith(prefix))) throw notAvailableOffline();
  // The device is its own server, so the sync strip and outbox see it as reachable.
  reachabilityListener?.(true);
  const { localRequest } = await (localBackend ??= import('./local'));
  // The server sees JSON: undefined keys dropped, dates as strings. Give the store the same.
  const body = request.body === undefined ? undefined : (JSON.parse(JSON.stringify(request.body)) as unknown);
  return localRequest<T>({ ...request, body });
}

export function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : 'Something went wrong';
}

let unauthorizedListener: (() => void) | null = null;
let reachabilityListener: ((reachable: boolean) => void) | null = null;

/** Called when the server rejects the stored session token. */
export function onUnauthorized(listener: (() => void) | null): void {
  unauthorizedListener = listener;
}

/** Called after every request with whether the server answered at all. */
export function onReachability(listener: ((reachable: boolean) => void) | null): void {
  reachabilityListener = listener;
}

type Query = Record<string, string | undefined>;

export interface RequestOptions {
  method?: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';
  query?: Query;
  body?: unknown;
  /** Sends no Authorization header (sign-in and public endpoints). */
  anonymous?: boolean;
  expectedSession?: string;
  timeoutMs?: number;
}

function queryString(query?: Query): string {
  const pairs = Object.entries(query ?? {})
    .filter((entry): entry is [string, string] => entry[1] !== undefined)
    .map(([key, value]) => `${encodeURIComponent(key)}=${encodeURIComponent(value)}`);
  return pairs.length ? `?${pairs.join('&')}` : '';
}

function failureMessage(status: number, payload: unknown): string {
  const failure = payload as { error?: string; details?: Array<{ path: string; message: string }> } | undefined;
  const detail = failure?.details?.[0];
  return detail
    ? `${detail.path ? `${detail.path}: ` : ''}${detail.message}`
    : failure?.error ?? `Request failed (${status})`;
}

/** One JSON request to the server, or to the store on this phone in offline mode. */
export async function request<T>(path: string, options: RequestOptions = {}): Promise<T> {
  const { method = 'GET', query, body, anonymous = false, timeoutMs = 15_000 } = options;
  if (await isOffline()) return requestOffline<T>({ method, path, query, body });
  const [baseUrl, bearer] = await Promise.all([getApiUrl(), anonymous ? null : getToken()]);
  if (options.expectedSession !== undefined && bearer !== options.expectedSession) throw new ApiError(401, "Sign in again.");
  const headers: Record<string, string> = { Accept: 'application/json' };
  if (bearer) headers.Authorization = `Bearer ${bearer}`;
  if (body !== undefined) headers['Content-Type'] = 'application/json';

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  let response: Response;
  let payload: unknown;
  try {
    response = await fetch(`${baseUrl}${path}${queryString(query)}`, {
      method,
      headers,
      body: body === undefined ? undefined : JSON.stringify(body),
      // The bearer token is the only credential; never keep the web session cookie.
      credentials: 'omit',
      signal: controller.signal,
    });
    payload = await response.json().catch(() => undefined);
  } catch {
    reachabilityListener?.(false);
    throw new ApiError(0, 'Can’t reach the server. Check your connection and server URL.');
  } finally {
    clearTimeout(timer);
  }
  reachabilityListener?.(true);

  if (!response.ok) {
    if (response.status === 401 && bearer) {
      // Ignore a stale rejection that arrives after a newer sign-in.
      if ((await getToken()) === bearer) unauthorizedListener?.();
    }
    const code = (payload as { code?: unknown } | undefined)?.code;
    throw new ApiError(response.status, failureMessage(response.status, payload), typeof code === 'string' ? code : undefined);
  }
  if (payload === undefined) {
    throw new ApiError(response.status, 'The server sent an unexpected response. Check your server URL.');
  }
  return payload as T;
}

const id = (value: string) => encodeURIComponent(value);

/**
 * POSTs to a streaming assistant endpoint and reports each NDJSON event as it
 * arrives. `expo/fetch` exposes the response body as a stream; React Native's
 * built-in fetch buffers it.
 */
async function streamEvents(
  path: string,
  body: unknown,
  onEvent: (event: AssistantStreamEvent) => void,
  signal?: AbortSignal,
): Promise<void> {
  if (await isOffline()) throw notAvailableOffline();
  const [baseUrl, bearer] = await Promise.all([getApiUrl(), getToken()]);
  let response: Awaited<ReturnType<typeof streamingFetch>>;
  try {
    response = await streamingFetch(`${baseUrl}${path}`, {
      method: 'POST',
      headers: {
        Accept: 'application/x-ndjson',
        'Content-Type': 'application/json',
        ...(bearer ? { Authorization: `Bearer ${bearer}` } : {}),
      },
      body: JSON.stringify(body),
      credentials: 'omit',
      signal,
    });
  } catch (error) {
    if (signal?.aborted) throw error;
    reachabilityListener?.(false);
    throw new ApiError(0, 'Can’t reach the server. Check your connection and server URL.');
  }
  reachabilityListener?.(true);
  if (!response.ok) {
    if (response.status === 401 && bearer && (await getToken()) === bearer) unauthorizedListener?.();
    throw new ApiError(response.status, failureMessage(response.status, await response.json().catch(() => undefined)));
  }

  const reader = response.body?.getReader();
  if (!reader) throw new ApiError(response.status, 'The server sent an unexpected response.');
  const decoder = new TextDecoder();
  const parser = new NdjsonParser();
  for (;;) {
    const { done, value } = await reader.read();
    const events = done ? parser.end() : parser.push(decoder.decode(value, { stream: true }));
    events.forEach(onEvent);
    if (done) return;
  }
}

// ---------------------------------------------------------------------------
// Endpoints
// ---------------------------------------------------------------------------

export const api = {
  health: () => request<{ ok: boolean; timestamp: string }>('/api/health', { anonymous: true }),

  auth: {
    providers: () => request<{ googleEnabled: boolean }>('/api/auth/providers', { anonymous: true }),
    login: (body: { email: string; password: string }) =>
      request<Session>('/api/auth/login', { method: 'POST', body, anonymous: true }),
    register: (body: { email: string; password: string; name?: string }) =>
      request<Session>('/api/auth/register', { method: 'POST', body, anonymous: true }),
    logout: () => request<{ ok: true }>('/api/auth/logout', { method: 'POST', timeoutMs: 4_000 }),
    /** `hasPassword` is missing from a server older than account deletion. */
    me: () => request<{ user: User; hasPassword?: boolean }>('/api/auth/me'),
    /** A long one: the server deletes every file first. */
    deleteAccount: (password?: string) =>
      request<{ ok: true }>('/api/auth/delete-account', { method: 'POST', body: { confirm: 'DELETE', password }, timeoutMs: 60_000 }),
  },

  goals: {
    list: (options: { dateKey?: string; includeArchived?: boolean; collectionId?: string } = {}) =>
      request<{ goals: ServerGoal[]; checkIns?: ServerCheckIn[] }>('/api/goals', {
        query: {
          dateKey: options.dateKey,
          includeArchived: options.includeArchived ? 'true' : undefined,
          collectionId: options.collectionId,
        },
      }),
    create: (body: GoalInput) => request<{ goal: ServerGoal }>('/api/goals', { method: 'POST', body }),
    update: (goalId: string, body: GoalPatch) =>
      request<{ goal: ServerGoal }>(`/api/goals/${id(goalId)}`, { method: 'PATCH', body }),
    remove: (goalId: string) => request<{ ok: true }>(`/api/goals/${id(goalId)}`, { method: 'DELETE' }),
  },

  checkIns: {
    list: (from?: string, to?: string) =>
      request<{ checkIns: ServerCheckIn[] }>('/api/checkins', { query: { from, to } }),
    upsert: (body: { goalId: string; periodKey: string; status: RecordedCheckInStatus; note?: string }) =>
      request<{ checkIn: ServerCheckIn }>('/api/checkins', { method: 'POST', body }),
    remove: (goalId: string, periodKey: string) =>
      request<{ ok: true }>('/api/checkins', { method: 'DELETE', query: { goalId, periodKey } }),
  },

  notes: {
    get: (dateKey: string) => request<{ note: DailyNote | null }>('/api/notes', { query: { dateKey } }),
    save: (dateKey: string, text: string, field: NoteField = 'content') =>
      request<{ note: DailyNote }>('/api/notes', { method: 'POST', body: { dateKey, [field]: text } }),
  },

  analytics: (options: {
    range: AnalyticsRange;
    cadence?: Cadence | 'all';
    dateKey: string;
    collectionId?: string;
  }) =>
    request<Analytics>('/api/analytics', {
      query: {
        range: options.range,
        cadence: options.cadence ?? 'all',
        dateKey: options.dateKey,
        collectionId: options.collectionId,
      },
    }),

  preferences: {
    get: () => request<{ preferences: UserPreferences }>('/api/preferences'),
    update: (body: Partial<UserPreferences>) =>
      request<{ preferences: UserPreferences }>('/api/preferences', { method: 'PUT', body }),
  },

  collections: {
    list: (options: { dateKey: string; range?: AnalyticsRange; includeArchived?: boolean }) =>
      request<{ collections: ServerCollection[] }>('/api/collections', {
        query: {
          dateKey: options.dateKey,
          range: options.range ?? 'all',
          includeArchived: options.includeArchived ? 'true' : undefined,
        },
      }),
    get: (collectionId: string, options: { dateKey: string; range?: AnalyticsRange; cadence?: Cadence | 'all' }) =>
      request<CollectionDetail>(`/api/collections/${id(collectionId)}`, {
        query: { dateKey: options.dateKey, range: options.range ?? 'all', cadence: options.cadence ?? 'all' },
      }),
    create: (body: CollectionInput) =>
      request<{ collection: Collection }>('/api/collections', { method: 'POST', body }),
    update: (collectionId: string, body: Partial<CollectionInput> & { archivedAt?: string | null }) =>
      request<{ collection: Collection }>(`/api/collections/${id(collectionId)}`, { method: 'PATCH', body }),
    remove: (collectionId: string) =>
      request<{ ok: true }>(`/api/collections/${id(collectionId)}`, { method: 'DELETE' }),
  },

  gym: {
    exercises: (options: { q?: string; muscleGroup?: MuscleGroup; equipment?: EquipmentType } = {}) =>
      request<{ exercises: ServerExercise[] }>('/api/gym/exercises', {
        query: { q: options.q || undefined, muscleGroup: options.muscleGroup, equipment: options.equipment },
      }),
    createExercise: (body: CustomExerciseInput) =>
      request<{ exercise: ServerExercise }>('/api/gym/exercises', { method: 'POST', body }),
    removeExercise: (exerciseId: string) =>
      request<{ ok: true }>(`/api/gym/exercises/${id(exerciseId)}`, { method: 'DELETE' }),

    workouts: (options: { limit?: number; dateKey?: string } = {}) =>
      request<{ workouts: ServerWorkout[] }>('/api/gym/workouts', {
        query: { limit: options.limit === undefined ? undefined : String(options.limit), dateKey: options.dateKey },
      }),
    workout: (workoutId: string) => request<{ workout: ServerWorkout }>(`/api/gym/workouts/${id(workoutId)}`),
    createWorkout: (body: WorkoutInput) =>
      request<{ workout: ServerWorkout }>('/api/gym/workouts', { method: 'POST', body, timeoutMs: 30_000 }),
    /** With `sets`, every set of the workout is replaced. */
    updateWorkout: (workoutId: string, body: Partial<Omit<WorkoutInput, 'id'>>) =>
      request<{ workout: ServerWorkout }>(`/api/gym/workouts/${id(workoutId)}`, { method: 'PATCH', body }),
    removeWorkout: (workoutId: string) =>
      request<{ ok: true }>(`/api/gym/workouts/${id(workoutId)}`, { method: 'DELETE' }),

    addSet: (workoutId: string, body: WorkoutSetInput) =>
      request<{ set: ServerWorkoutSet }>(`/api/gym/workouts/${id(workoutId)}/sets`, { method: 'POST', body }),
    updateSet: (setId: string, body: WorkoutSetPatch) =>
      request<{ set: ServerWorkoutSet }>(`/api/gym/sets/${id(setId)}`, { method: 'PATCH', body }),
    removeSet: (setId: string) => request<{ ok: true }>(`/api/gym/sets/${id(setId)}`, { method: 'DELETE' }),

    variations: () => request<{ variations: WorkoutVariation[] }>('/api/gym/variations'),
    createVariation: (body: VariationInput) =>
      request<{ variation: WorkoutVariation }>('/api/gym/variations', { method: 'POST', body }),
    updateVariation: (variationId: string, body: VariationPatch) =>
      request<{ variation: WorkoutVariation }>(`/api/gym/variations/${id(variationId)}`, { method: 'PATCH', body }),
    removeVariation: (variationId: string) =>
      request<{ ok: true }>(`/api/gym/variations/${id(variationId)}`, { method: 'DELETE' }),
    reorderVariations: (ids: string[]) =>
      request<{ variations: WorkoutVariation[] }>('/api/gym/variations/order', { method: 'PUT', body: { ids } }),
    compareVariations: (split: string) =>
      request<{ comparison: VariationComparison }>('/api/gym/variations/compare', { query: { split } }),

    analytics: (options: { dateKey: string; range?: GymRange; exerciseId?: string }) =>
      request<GymAnalytics>('/api/gym/analytics', {
        query: { dateKey: options.dateKey, range: options.range ?? '90d', exerciseId: options.exerciseId },
      }),
  },

  nutrition: {
    day: (dateKey: string) => request<NutritionDay>('/api/nutrition/logs', { query: { dateKey } }),
    log: (body: CalorieLogInput) =>
      request<{ log: ServerCalorieLog }>('/api/nutrition/logs', { method: 'POST', body }),
    removeLog: (logId: string) =>
      request<{ ok: true }>(`/api/nutrition/logs/${id(logId)}`, { method: 'DELETE' }),
    copyYesterday: (dateKey: string) =>
      request<{ logs: ServerCalorieLog[]; copiedCount: number }>('/api/nutrition/logs/copy-yesterday', {
        method: 'POST',
        body: { dateKey },
      }),

    target: () => request<{ target: NutritionTarget }>('/api/nutrition/targets'),
    saveTarget: ({ calories, protein, carbs, fat, waterMl }: NutritionTarget) =>
      request<{ target: NutritionTarget }>('/api/nutrition/targets', {
        method: 'PUT',
        // The endpoint rejects unknown keys such as the `updatedAt` it returns.
        body: { calories, protein, carbs, fat, waterMl },
      }),

    foods: (q?: string) =>
      request<{ foods: ServerFood[] }>('/api/nutrition/foods', { query: { q: q || undefined } }),
    createFood: (body: FoodInput) =>
      request<{ food: ServerFood }>('/api/nutrition/foods', { method: 'POST', body }),
    updateFood: (foodId: string, body: Partial<FoodInput>) =>
      request<{ food: ServerFood }>(`/api/nutrition/foods/${id(foodId)}`, { method: 'PATCH', body }),
    removeFood: (foodId: string) =>
      request<{ ok: true }>(`/api/nutrition/foods/${id(foodId)}`, { method: 'DELETE' }),

    meals: () => request<{ meals: ServerMeal[] }>('/api/nutrition/meals'),
    createMeal: (body: { name: string; items: Array<{ foodItemId: string; quantity: number }> }) =>
      request<{ meal: ServerMeal }>('/api/nutrition/meals', { method: 'POST', body }),
    removeMeal: (mealId: string) =>
      request<{ ok: true }>(`/api/nutrition/meals/${id(mealId)}`, { method: 'DELETE' }),
    logMeal: (mealId: string, body: { dateKey: string; mealType: MealType }) =>
      request<{ logs: ServerCalorieLog[] }>(`/api/nutrition/meals/${id(mealId)}/log`, {
        method: 'POST',
        body,
      }),

    water: (dateKey: string) =>
      request<{ waterLogs: ServerWaterLog[] }>('/api/nutrition/water', { query: { dateKey } }),
    logWater: (body: { id?: string; dateKey: string; amountMl: number }) =>
      request<{ waterLog: ServerWaterLog }>('/api/nutrition/water', { method: 'POST', body }),
    removeWater: (logId: string) =>
      request<{ ok: true }>(`/api/nutrition/water/${id(logId)}`, { method: 'DELETE' }),
  },

  weight: {
    history: (range: '30d' | '90d' | 'all' = '30d') =>
      request<{ weightLogs: ServerWeightLog[]; series: WeightPoint[] }>('/api/body/weight', {
        query: { range },
      }),
    save: (dateKey: string, weightKg: number) =>
      request<{ weightLog: ServerWeightLog }>('/api/body/weight', {
        method: 'POST',
        body: { dateKey, weightKg },
      }),
    remove: (logId: string) => request<{ ok: true }>(`/api/body/weight/${id(logId)}`, { method: 'DELETE' }),
  },

  reminders: {
    list: () => request<{ reminders: ServerReminder[] }>('/api/reminders'),
    create: (body: ReminderInput) =>
      request<{ reminder: ServerReminder }>('/api/reminders', { method: 'POST', body }),
    update: (reminderId: string, body: Partial<ReminderInput> & { lastDismissedDate?: string | null }) =>
      request<{ reminder: ServerReminder }>(`/api/reminders/${id(reminderId)}`, { method: 'PATCH', body }),
    remove: (reminderId: string) =>
      request<{ ok: true }>(`/api/reminders/${id(reminderId)}`, { method: 'DELETE' }),
    /** Emails the signed-in user from the server's Gmail account, to check the setup. */
    testEmail: () =>
      request<{ ok: true; to: string; timeZone: string | null }>('/api/reminders/test-email', {
        method: 'POST',
        timeoutMs: 30_000,
      }),
  },

  tasks: {
    list: () => request<{ tasks: Task[] }>('/api/tasks'),
    /** `id` makes a retry safe: the server keeps one task. */
    create: (body: TaskInput & { id: string }) => request<{ task: Task }>('/api/tasks', { method: 'POST', body }),
    update: (taskId: string, body: Partial<TaskInput>) =>
      request<{ task: Task }>(`/api/tasks/${id(taskId)}`, { method: 'PATCH', body }),
    remove: (taskId: string) => request<{ ok: true }>(`/api/tasks/${id(taskId)}`, { method: 'DELETE' }),
  },

  assistant: {
    settings: () => request<{ settings: AssistantSettings }>('/api/assistant/settings'),
    saveSettings: (body: AssistantSettingsInput) =>
      request<{ settings: AssistantSettings }>('/api/assistant/settings', { method: 'PUT', body }),
    removeSettings: () => request<{ ok: true }>('/api/assistant/settings', { method: 'DELETE' }),
    test: (body: { baseUrl: string; apiKey?: string }) =>
      request<AssistantConnectionTest>('/api/assistant/settings/test', { method: 'POST', body, timeoutMs: 30_000 }),
    conversations: () => request<{ conversations: AssistantConversation[] }>('/api/assistant/conversations'),
    createConversation: () =>
      request<{ conversation: AssistantConversation }>('/api/assistant/conversations', { method: 'POST', body: {} }),
    conversation: (conversationId: string) =>
      request<AssistantConversationDetail>(`/api/assistant/conversations/${id(conversationId)}`),
    removeConversation: (conversationId: string) =>
      request<{ ok: true }>(`/api/assistant/conversations/${id(conversationId)}`, { method: 'DELETE' }),
    send: (
      conversationId: string,
      { text, images }: { text: string; images: AssistantImageInput[] },
      onEvent: (event: AssistantStreamEvent) => void,
      signal?: AbortSignal,
    ) =>
      streamEvents(
        `/api/assistant/conversations/${id(conversationId)}/messages`,
        { text, context: clientContext(), ...(images.length ? { images } : {}) },
        onEvent,
        signal,
      ),
    resolve: (
      conversationId: string,
      decisions: AssistantDecision[],
      onEvent: (event: AssistantStreamEvent) => void,
      signal?: AbortSignal,
    ) => streamEvents(`/api/assistant/conversations/${id(conversationId)}/actions`, { decisions }, onEvent, signal),
  },

  /** Every route answers 403 while Documents is off in preferences. */
  docs: {
    list: (query: { folderId?: string; q?: string }) => request<DocumentListing>('/api/docs', { query }),
    createFolder: (body: { name: string; parentId?: string | null }) =>
      request<{ folder: DocFolder }>('/api/docs/folders', { method: 'POST', body }),
    updateFolder: (folderId: string, body: { name?: string; parentId?: string | null }) =>
      request<{ folder: DocFolder }>(`/api/docs/folders/${id(folderId)}`, { method: 'PATCH', body }),
    removeFolder: (folderId: string, recursive = false) =>
      request<{ ok: true }>(`/api/docs/folders/${id(folderId)}`, {
        method: 'DELETE',
        query: { recursive: recursive ? '1' : undefined },
        timeoutMs: 60_000,
      }),
    startUpload: (body: { name: string; mime: string; sizeBytes: number; folderId?: string | null }) =>
      request<DocumentUpload>('/api/docs/uploads', { method: 'POST', body }),
    completeUpload: (documentId: string) =>
      request<{ document: DocumentRecord }>(`/api/docs/${id(documentId)}/complete`, {
        method: 'POST',
        body: {},
        timeoutMs: 30_000,
      }),
    update: (documentId: string, body: { name?: string; folderId?: string | null }) =>
      request<{ document: DocumentRecord }>(`/api/docs/${id(documentId)}`, { method: 'PATCH', body }),
    remove: (documentId: string) =>
      request<{ ok: true }>(`/api/docs/${id(documentId)}`, { method: 'DELETE', timeoutMs: 30_000 }),
    url: (documentId: string, disp: 'inline' | 'attachment') =>
      request<{ url: string; expiresAt: string }>(`/api/docs/${id(documentId)}/url`, { query: { disp } }),
    ticket: (documentId: string) =>
      request<DocumentViewTicket>(`/api/docs/${id(documentId)}/ticket`, { method: 'POST', body: {} }),
    /** Streams an answer about the text being read. Servers before follow-ups refuse `history`, so send it only when there is some. */
    ask: (documentId: string, body: DocumentAskInput, onEvent: (event: AssistantStreamEvent) => void, signal?: AbortSignal) =>
      streamEvents(`/api/docs/${id(documentId)}/ask`, body, onEvent, signal),
  },

  widgetSummary: (dateKey: string, timeoutMs?: number) =>
    request<WidgetSummaryResponse>('/api/widget/summary', { query: { dateKey }, timeoutMs }),
};

export type ApiClient = typeof api;

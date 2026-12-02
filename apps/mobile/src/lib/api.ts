/** Typed client for every endpoint in apps/web/src/app/api. */
import AsyncStorage from '@react-native-async-storage/async-storage';
import * as SecureStore from 'expo-secure-store';

import type {
  AnalyticsRange,
  Cadence,
  CalorieLog,
  CheckIn,
  DailyNote,
  DailyNutritionSummary,
  FoodItem,
  Goal,
  MealType,
  MomentumPoint,
  NutritionTarget,
  Nutrients,
  RecordedCheckInStatus,
  Reminder,
  ReminderChannel,
  TrendStatus,
  TrendSummary,
  CheckInStatus,
  WaterLog,
  WeightLog,
  WeightPoint,
} from '@progress-graph/core';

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
}

export interface WidgetSummaryResponse {
  dateKey: string;
  momentumIndex: number;
  delta7d: number;
  trendStatus: TrendStatus;
  streakDays: number;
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
  nutrition: DailyNutritionSummary | null;
  latestWeight: WeightPoint | null;
  topGoals: Array<{ id: string; title: string; weight: number; status: CheckInStatus }>;
}

export interface GoalInput {
  cadence: Cadence;
  category: string;
  title: string;
  description?: string;
  weight: number;
}

export type GoalPatch = Partial<Omit<GoalInput, 'description'>> & {
  description?: string | null;
  archivedAt?: string | null;
};

export interface CalorieLogInput extends Nutrients {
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

export interface ReminderInput {
  goalId?: string | null;
  title: string;
  message?: string | null;
  channel: ReminderChannel;
  timeOfDay: string;
  daysOfWeek: number[];
  enabled: boolean;
}

// ---------------------------------------------------------------------------
// Configuration: server URL and token
// ---------------------------------------------------------------------------

export async function getApiUrl(): Promise<string> {
  try {
    return (await AsyncStorage.getItem(STORAGE_KEYS.apiUrl)) || DEFAULT_API_URL;
  } catch {
    return DEFAULT_API_URL;
  }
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

export async function setApiUrl(url: string): Promise<void> {
  if (url === DEFAULT_API_URL) await AsyncStorage.removeItem(STORAGE_KEYS.apiUrl);
  else await AsyncStorage.setItem(STORAGE_KEYS.apiUrl, url);
}

export async function getToken(): Promise<string | null> {
  try {
    return await SecureStore.getItemAsync(TOKEN_KEY);
  } catch {
    // A restored backup can leave a value the device key cannot decrypt.
    return null;
  }
}

export function setToken(token: string): Promise<void> {
  return SecureStore.setItemAsync(TOKEN_KEY, token);
}

export function clearToken(): Promise<void> {
  return SecureStore.deleteItemAsync(TOKEN_KEY);
}

// ---------------------------------------------------------------------------
// Transport
// ---------------------------------------------------------------------------

export class ApiError extends Error {
  constructor(
    /** HTTP status, or 0 when the server could not be reached. */
    readonly status: number,
    message: string,
  ) {
    super(message);
    this.name = 'ApiError';
  }
}

export function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : 'Something went wrong';
}

let unauthorizedListener: (() => void) | null = null;

/** Called when the server rejects the stored session token. */
export function onUnauthorized(listener: (() => void) | null): void {
  unauthorizedListener = listener;
}

type Query = Record<string, string | undefined>;

interface RequestOptions {
  method?: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';
  query?: Query;
  body?: unknown;
  /** Sends no Authorization header (sign-in and public endpoints). */
  anonymous?: boolean;
  timeoutMs?: number;
}

function queryString(query?: Query): string {
  const pairs = Object.entries(query ?? {})
    .filter((entry): entry is [string, string] => entry[1] !== undefined)
    .map(([key, value]) => `${encodeURIComponent(key)}=${encodeURIComponent(value)}`);
  return pairs.length ? `?${pairs.join('&')}` : '';
}

async function request<T>(path: string, options: RequestOptions = {}): Promise<T> {
  const { method = 'GET', query, body, anonymous = false, timeoutMs = 15_000 } = options;
  const [baseUrl, token] = await Promise.all([getApiUrl(), anonymous ? null : getToken()]);
  const headers: Record<string, string> = { Accept: 'application/json' };
  if (token) headers.Authorization = `Bearer ${token}`;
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
    throw new ApiError(0, 'Can’t reach the server. Check your connection and server URL.');
  } finally {
    clearTimeout(timer);
  }

  if (!response.ok) {
    if (response.status === 401 && token) {
      // Ignore a stale rejection that arrives after a newer sign-in.
      if ((await getToken()) === token) unauthorizedListener?.();
    }
    const failure = payload as { error?: string; details?: Array<{ path: string; message: string }> } | undefined;
    const detail = failure?.details?.[0];
    const message = detail
      ? `${detail.path ? `${detail.path}: ` : ''}${detail.message}`
      : failure?.error ?? `Request failed (${response.status})`;
    throw new ApiError(response.status, message);
  }
  if (payload === undefined) {
    throw new ApiError(response.status, 'The server sent an unexpected response. Check your server URL.');
  }
  return payload as T;
}

const id = (value: string) => encodeURIComponent(value);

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
    me: () => request<{ user: User }>('/api/auth/me'),
  },

  goals: {
    list: (options: { dateKey?: string; includeArchived?: boolean } = {}) =>
      request<{ goals: ServerGoal[]; checkIns?: ServerCheckIn[] }>('/api/goals', {
        query: {
          dateKey: options.dateKey,
          includeArchived: options.includeArchived ? 'true' : undefined,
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
    save: (dateKey: string, content: string) =>
      request<{ note: DailyNote }>('/api/notes', { method: 'POST', body: { dateKey, content } }),
  },

  analytics: (options: { range: AnalyticsRange; cadence?: Cadence | 'all'; dateKey: string }) =>
    request<Analytics>('/api/analytics', {
      query: { range: options.range, cadence: options.cadence ?? 'all', dateKey: options.dateKey },
    }),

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
    logWater: (dateKey: string, amountMl: number) =>
      request<{ waterLog: ServerWaterLog }>('/api/nutrition/water', {
        method: 'POST',
        body: { dateKey, amountMl },
      }),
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
  },

  widgetSummary: (dateKey: string, timeoutMs?: number) =>
    request<WidgetSummaryResponse>('/api/widget/summary', { query: { dateKey }, timeoutMs }),
};

import { clientContext, NdjsonParser } from '@progress-graph/core';
import type {
  AnalyticsRange, AssistantConnectionTest, AssistantConversation, AssistantConversationDetail, AssistantDecision,
  AssistantSettings, AssistantSettingsInput, AssistantStreamEvent, Cadence, CalorieLog, Collection, CollectionSummary, DailyNutritionSummary, EquipmentType,
  ExerciseDefinition, ExerciseProgressPoint, ExercisePersonalRecords, FoodItem, GhostComparison, Goal, GymSummary, HeatmapCell,
  LoggedExerciseSummary, MealType, MomentumPoint, MuscleDistributionPoint, MuscleGroup, NoteField, NutritionTarget,
  OutcomeDistribution, PreviousExerciseSets, RecordedCheckInStatus, Reminder, ReminderChannel, TrendSummary,
  UserPreferences, WeekdayPatternPoint, WeeklyVolumePoint, WeightPoint, WorkoutSet,
} from '@progress-graph/core';

/* ------------------------------------------------------------------ */
/* Response shapes (mirrors apps/web/src/app/api/*)                     */
/* ------------------------------------------------------------------ */

export interface User {
  id: string;
  email: string;
  name: string;
  avatarUrl: string | null;
  createdAt: string;
}

export interface GoalRecord extends Goal {
  sortOrder?: number;
  updatedAt?: string;
}

export interface CheckInRecord {
  id: string;
  goalId: string;
  periodKey: string;
  status: RecordedCheckInStatus;
  note: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface NoteRecord {
  id: string;
  dateKey: string;
  content: string;
  gratitude?: string | null;
  createdAt?: string;
  updatedAt?: string;
}

export interface NutritionTrendPoint {
  dateKey: string;
  calories: number;
  protein: number;
  calorieTarget: number;
  proteinTarget: number;
}

/** Multi-angle views shared by `/api/analytics` and `/api/collections/[id]`. */
export interface MomentumViews {
  points: MomentumPoint[];
  summary: TrendSummary;
  heatmap: HeatmapCell[];
  weekdayPattern: WeekdayPatternPoint[];
  outcomeDistribution: OutcomeDistribution;
  ghost: GhostComparison;
}

export interface AnalyticsResponse extends MomentumViews {
  nutritionTrend: NutritionTrendPoint[];
  weightSeries: WeightPoint[];
  dailyNotes: NoteRecord[];
  collectionSummaries: CollectionSummary[];
}

export interface CollectionRecord extends Collection {
  updatedAt?: string;
}

/** A collection merged with its scored summary for the requested range. */
export type CollectionWithSummary = CollectionRecord & CollectionSummary;

export interface CollectionDetailResponse extends MomentumViews {
  collection: CollectionRecord;
  goals: GoalRecord[];
  checkIns: CheckInRecord[];
}

export interface CollectionInput {
  name: string;
  description?: string | null;
  color?: string;
  startDate?: string | null;
  targetDate?: string | null;
}

export interface CalorieLogRecord extends CalorieLog {
  id: string;
  createdAt: string;
}

export interface WaterLogRecord {
  id: string;
  dateKey: string;
  amountMl: number;
  createdAt: string;
}

export interface WeightLogRecord {
  id: string;
  dateKey: string;
  weightKg: number;
  createdAt: string;
}

export interface NutritionDay {
  target: NutritionTarget & { updatedAt?: string | null };
  logs: CalorieLogRecord[];
  waterLogs: WaterLogRecord[];
  summary: DailyNutritionSummary;
  weightLog: WeightLogRecord | null;
}

export interface FoodRecord extends FoodItem {
  isCustom: boolean;
  isFavorite: boolean;
}

export interface SavedMealSnapshot {
  foodItemId?: string;
  name: string;
  servingLabel?: string;
  calories: number;
  protein: number;
  carbs: number;
  fat: number;
  quantity: number;
}

export interface SavedMealRecord {
  id: string;
  name: string;
  items: SavedMealSnapshot[];
  createdAt: string;
}

export type SavedMealItemInput =
  | { foodItemId: string; quantity: number }
  | { name: string; servingLabel?: string; quantity: number; calories: number; protein: number; carbs: number; fat: number };

export interface WeightHistory {
  weightLogs: WeightLogRecord[];
  series: WeightPoint[];
}

export type ReminderRecord = Reminder;

export interface ReminderInput {
  goalId?: string | null;
  title: string;
  message?: string | null;
  channel: ReminderChannel;
  timeOfDay: string;
  daysOfWeek: number[];
  enabled?: boolean;
}

export interface GoalInput {
  title: string;
  category: string;
  cadence: Cadence;
  weight: number;
  description?: string;
  collectionId?: string | null;
}

/* ---------------------------- Gym ---------------------------- */

export interface ExerciseRecord extends ExerciseDefinition {
  isCustom: boolean;
  createdAt?: string;
}

export interface WorkoutSetRecord extends WorkoutSet {
  id: string;
  sessionId: string;
  createdAt: string;
}

export interface WorkoutRecord {
  id: string;
  title: string;
  dateKey: string;
  durationMin: number | null;
  notes: string | null;
  createdAt: string;
  sets: WorkoutSetRecord[];
  totalVolumeKg: number;
  workingSetsCount: number;
}

export interface WorkoutSetInput {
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

export interface WorkoutInput {
  title?: string;
  dateKey: string;
  durationMin?: number | null;
  notes?: string | null;
  sets?: WorkoutSetInput[];
}

export interface GymAnalyticsResponse {
  summary: GymSummary;
  weeklyVolume: WeeklyVolumePoint[];
  muscleDistribution: MuscleDistributionPoint[];
  previousByExercise: Record<string, PreviousExerciseSets>;
  exerciseProgress: { exerciseId: string; points: ExerciseProgressPoint[]; personalRecords: ExercisePersonalRecords } | null;
  loggedExercises: LoggedExerciseSummary[];
}

export type GymRange = '30d' | '90d' | 'all';

/* ------------------------------------------------------------------ */
/* Fetch wrapper                                                        */
/* ------------------------------------------------------------------ */

export class ApiError extends Error {
  constructor(
    readonly status: number,
    message: string,
    readonly details?: Array<{ path: string; message: string }>,
  ) {
    super(message);
    this.name = 'ApiError';
  }

  /** First validation message for a field path, if the server reported one. */
  fieldError(path: string) {
    return this.details?.find((detail) => detail.path === path)?.message;
  }
}

type Query = Record<string, string | number | boolean | undefined | null>;

export function buildUrl(path: string, query?: Query) {
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(query ?? {})) {
    if (value !== undefined && value !== null && value !== '') params.set(key, String(value));
  }
  const search = params.toString();
  return `/api/${path.replace(/^\/+/, '')}${search ? `?${search}` : ''}`;
}

export async function request<T>(
  method: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE',
  path: string,
  options: { query?: Query; body?: unknown; signal?: AbortSignal } = {},
): Promise<T> {
  let response: Response;
  try {
    response = await fetch(buildUrl(path, options.query), {
      method,
      credentials: 'include',
      cache: 'no-store',
      signal: options.signal,
      headers: options.body === undefined ? undefined : { 'Content-Type': 'application/json' },
      body: options.body === undefined ? undefined : JSON.stringify(options.body),
    });
  } catch (error) {
    if (error instanceof DOMException && error.name === 'AbortError') throw error;
    throw new ApiError(0, 'Network error. Check your connection and try again.');
  }

  const payload: unknown = await response.json().catch(() => null);
  if (!response.ok) {
    const body = (payload ?? {}) as { error?: string; details?: ApiError['details'] };
    throw new ApiError(response.status, body.error ?? `Request failed (${response.status})`, body.details);
  }
  return payload as T;
}

/** POSTs to a streaming assistant endpoint and reports each NDJSON event as it arrives. */
async function streamEvents(path: string, body: unknown, onEvent: (event: AssistantStreamEvent) => void, signal?: AbortSignal) {
  let response: Response;
  try {
    response = await fetch(buildUrl(path), {
      method: 'POST',
      credentials: 'include',
      cache: 'no-store',
      signal,
      headers: { 'Content-Type': 'application/json', Accept: 'application/x-ndjson' },
      body: JSON.stringify(body),
    });
  } catch (error) {
    if (error instanceof DOMException && error.name === 'AbortError') throw error;
    throw new ApiError(0, 'Network error. Check your connection and try again.');
  }
  if (!response.ok || !response.body) {
    const failure = (await response.json().catch(() => null) ?? {}) as { error?: string; details?: ApiError['details'] };
    throw new ApiError(response.status, failure.error ?? `Request failed (${response.status})`, failure.details);
  }
  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  const parser = new NdjsonParser();
  for (;;) {
    const { done, value } = await reader.read();
    (done ? parser.end() : parser.push(decoder.decode(value, { stream: true }))).forEach(onEvent);
    if (done) return;
  }
}

const get = <T>(path: string, query?: Query) => request<T>('GET', path, { query });
const post = <T>(path: string, body?: unknown) => request<T>('POST', path, { body: body ?? {} });
const put = <T>(path: string, body: unknown) => request<T>('PUT', path, { body });
const patch = <T>(path: string, body: unknown) => request<T>('PATCH', path, { body });
const del = <T = { ok: true }>(path: string, query?: Query) => request<T>('DELETE', path, { query });

/* ------------------------------------------------------------------ */
/* Typed endpoints                                                      */
/* ------------------------------------------------------------------ */

export const api = {
  auth: {
    me: () => get<{ user: User }>('auth/me'),
    login: (input: { email: string; password: string }) => post<{ user: User }>('auth/login', input),
    register: (input: { email: string; password: string; name?: string }) => post<{ user: User }>('auth/register', input),
    logout: () => post<{ ok: true }>('auth/logout'),
    providers: () => get<{ googleEnabled: boolean }>('auth/providers'),
    googleUrl: () => buildUrl('auth/google'),
  },
  goals: {
    list: (query: { includeArchived?: boolean; dateKey?: string; collectionId?: string } = {}) =>
      get<{ goals: GoalRecord[]; checkIns?: CheckInRecord[] }>('goals', query),
    create: (input: GoalInput) => post<{ goal: GoalRecord }>('goals', input),
    update: (id: string, input: Partial<Omit<GoalInput, 'description'>> & {
      description?: string | null; archivedAt?: string | null;
    }) =>
      patch<{ goal: GoalRecord }>(`goals/${encodeURIComponent(id)}`, input),
    remove: (id: string) => del(`goals/${encodeURIComponent(id)}`),
  },
  checkins: {
    list: (query: { from?: string; to?: string } = {}) => get<{ checkIns: CheckInRecord[] }>('checkins', query),
    upsert: (input: { goalId: string; periodKey: string; status: RecordedCheckInStatus; note?: string }) =>
      post<{ checkIn: CheckInRecord }>('checkins', input),
    clear: (goalId: string, periodKey: string) => del('checkins', { goalId, periodKey }),
  },
  notes: {
    get: (dateKey: string) => get<{ note: NoteRecord | null }>('notes', { dateKey }),
    save: (dateKey: string, text: string, field: NoteField = 'content') =>
      post<{ note: NoteRecord }>('notes', { dateKey, [field]: text }),
  },
  analytics: {
    get: (query: { range: AnalyticsRange; cadence: 'all' | Cadence; dateKey: string; collectionId?: string }) =>
      get<AnalyticsResponse>('analytics', query),
  },
  preferences: {
    get: () => get<{ preferences: UserPreferences }>('preferences'),
    update: (input: Partial<UserPreferences>) => put<{ preferences: UserPreferences }>('preferences', input),
  },
  collections: {
    list: (query: { range?: AnalyticsRange; includeArchived?: boolean; dateKey?: string } = {}) =>
      get<{ collections: CollectionWithSummary[] }>('collections', query),
    get: (id: string, query: { range?: AnalyticsRange; cadence?: 'all' | Cadence; dateKey?: string } = {}) =>
      get<CollectionDetailResponse>(`collections/${encodeURIComponent(id)}`, query),
    create: (input: CollectionInput) => post<{ collection: CollectionRecord }>('collections', input),
    update: (id: string, input: Partial<CollectionInput> & { archivedAt?: string | null }) =>
      patch<{ collection: CollectionRecord }>(`collections/${encodeURIComponent(id)}`, input),
    remove: (id: string) => del(`collections/${encodeURIComponent(id)}`),
  },
  gym: {
    exercises: (query: { q?: string; muscleGroup?: MuscleGroup; equipment?: EquipmentType } = {}) =>
      get<{ exercises: ExerciseRecord[] }>('gym/exercises', query),
    createExercise: (input: { name: string; muscleGroup: MuscleGroup; equipment: EquipmentType; notes?: string | null }) =>
      post<{ exercise: ExerciseRecord }>('gym/exercises', input),
    removeExercise: (id: string) => del(`gym/exercises/${encodeURIComponent(id)}`),
    workouts: (query: { limit?: number; dateKey?: string } = {}) => get<{ workouts: WorkoutRecord[] }>('gym/workouts', query),
    workout: (id: string) => get<{ workout: WorkoutRecord }>(`gym/workouts/${encodeURIComponent(id)}`),
    createWorkout: (input: WorkoutInput) => post<{ workout: WorkoutRecord }>('gym/workouts', input),
    updateWorkout: (id: string, input: Partial<Omit<WorkoutInput, 'sets'>>) =>
      patch<{ workout: WorkoutRecord }>(`gym/workouts/${encodeURIComponent(id)}`, input),
    removeWorkout: (id: string) => del(`gym/workouts/${encodeURIComponent(id)}`),
    addSet: (workoutId: string, input: WorkoutSetInput) =>
      post<{ set: WorkoutSetRecord }>(`gym/workouts/${encodeURIComponent(workoutId)}/sets`, input),
    updateSet: (id: string, input: Partial<Pick<WorkoutSetInput, 'setNumber' | 'weightKg' | 'reps' | 'rpe' | 'isWarmup'>>) =>
      patch<{ set: WorkoutSetRecord }>(`gym/sets/${encodeURIComponent(id)}`, input),
    removeSet: (id: string) => del(`gym/sets/${encodeURIComponent(id)}`),
    analytics: (query: { exerciseId?: string; range?: GymRange; dateKey?: string } = {}) =>
      get<GymAnalyticsResponse>('gym/analytics', query),
  },
  nutrition: {
    day: (dateKey: string) => get<NutritionDay>('nutrition/logs', { dateKey }),
    getTargets: () => get<{ target: NutritionTarget }>('nutrition/targets'),
    setTargets: (target: NutritionTarget) => put<{ target: NutritionTarget }>('nutrition/targets', target),
    log: (input: Omit<CalorieLog, 'id'>) => post<{ log: CalorieLogRecord }>('nutrition/logs', input),
    removeLog: (id: string) => del(`nutrition/logs/${encodeURIComponent(id)}`),
    copyYesterday: (dateKey: string) =>
      post<{ logs: CalorieLogRecord[]; copiedCount: number }>('nutrition/logs/copy-yesterday', { dateKey }),
    foods: (q = '') => get<{ foods: FoodRecord[] }>('nutrition/foods', { q }),
    createFood: (input: Omit<FoodItem, 'id'> & { isFavorite?: boolean }) =>
      post<{ food: FoodRecord }>('nutrition/foods', input),
    updateFood: (id: string, input: Partial<Omit<FoodItem, 'id'>> & { isFavorite?: boolean }) =>
      patch<{ food: FoodRecord }>(`nutrition/foods/${encodeURIComponent(id)}`, input),
    removeFood: (id: string) => del(`nutrition/foods/${encodeURIComponent(id)}`),
    meals: () => get<{ meals: SavedMealRecord[] }>('nutrition/meals'),
    createMeal: (input: { name: string; items: SavedMealItemInput[] }) =>
      post<{ meal: SavedMealRecord }>('nutrition/meals', input),
    removeMeal: (id: string) => del(`nutrition/meals/${encodeURIComponent(id)}`),
    logMeal: (id: string, input: { dateKey: string; mealType: MealType }) =>
      post<{ logs: CalorieLogRecord[] }>(`nutrition/meals/${encodeURIComponent(id)}/log`, input),
    water: (dateKey: string) => get<{ waterLogs: WaterLogRecord[] }>('nutrition/water', { dateKey }),
    addWater: (dateKey: string, amountMl: number) => post<{ waterLog: WaterLogRecord }>('nutrition/water', { dateKey, amountMl }),
    removeWater: (id: string) => del(`nutrition/water/${encodeURIComponent(id)}`),
  },
  body: {
    weight: (range: '30d' | '90d' | 'all' = '30d') => get<WeightHistory>('body/weight', { range }),
    logWeight: (dateKey: string, weightKg: number) => post<{ weightLog: WeightLogRecord }>('body/weight', { dateKey, weightKg }),
    removeWeight: (id: string) => del(`body/weight/${encodeURIComponent(id)}`),
  },
  assistant: {
    settings: () => get<{ settings: AssistantSettings }>('assistant/settings'),
    saveSettings: (input: AssistantSettingsInput) => put<{ settings: AssistantSettings }>('assistant/settings', input),
    removeSettings: () => del('assistant/settings'),
    test: (input: { baseUrl: string; apiKey?: string }) => post<AssistantConnectionTest>('assistant/settings/test', input),
    conversations: () => get<{ conversations: AssistantConversation[] }>('assistant/conversations'),
    createConversation: () => post<{ conversation: AssistantConversation }>('assistant/conversations'),
    conversation: (id: string) => get<AssistantConversationDetail>(`assistant/conversations/${encodeURIComponent(id)}`),
    removeConversation: (id: string) => del(`assistant/conversations/${encodeURIComponent(id)}`),
    send: (id: string, text: string, onEvent: (event: AssistantStreamEvent) => void, signal?: AbortSignal) =>
      streamEvents(`assistant/conversations/${encodeURIComponent(id)}/messages`, { text, context: clientContext() }, onEvent, signal),
    resolve: (id: string, decisions: AssistantDecision[], onEvent: (event: AssistantStreamEvent) => void, signal?: AbortSignal) =>
      streamEvents(`assistant/conversations/${encodeURIComponent(id)}/actions`, { decisions }, onEvent, signal),
  },
  reminders: {
    list: () => get<{ reminders: ReminderRecord[] }>('reminders'),
    create: (input: ReminderInput) => post<{ reminder: ReminderRecord }>('reminders', input),
    update: (id: string, input: Partial<ReminderInput> & { lastDismissedDate?: string | null }) =>
      patch<{ reminder: ReminderRecord }>(`reminders/${encodeURIComponent(id)}`, input),
    remove: (id: string) => del(`reminders/${encodeURIComponent(id)}`),
  },
} as const;

export function errorMessage(error: unknown, fallback = 'Something went wrong') {
  if (error instanceof ApiError) return error.details?.[0]?.message && error.status === 400
    ? `${error.details[0].path ? `${error.details[0].path}: ` : ''}${error.details[0].message}`
    : error.message;
  if (error instanceof Error) return error.message;
  return fallback;
}

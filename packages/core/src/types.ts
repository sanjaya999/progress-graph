export type Cadence = 'daily' | 'weekly' | 'monthly';
export type CheckInStatus = 'done' | 'semi_done' | 'not_done' | 'pending';
export type RecordedCheckInStatus = Exclude<CheckInStatus, 'pending'>;
export type AnalyticsRange = '7d' | '30d' | '90d' | 'all';

export interface Collection {
  id: string;
  name: string;
  description?: string | null;
  color: string;
  startDate?: string | null;
  targetDate?: string | null;
  createdAt: string;
  archivedAt?: string | null;
}

export interface Goal {
  id: string;
  title: string;
  category: string;
  description?: string | null;
  cadence: Cadence;
  weight: number;
  collectionId?: string | null;
  createdAt: string;
  archivedAt?: string | null;
}

export interface CheckIn {
  id?: string;
  goalId: string;
  periodKey: string;
  status: RecordedCheckInStatus;
  note?: string | null;
  createdAt?: string;
  updatedAt?: string;
}

export interface DailyNote {
  id?: string;
  dateKey: string;
  content: string;
  /** Missing from servers older than 1.3.0. */
  gratitude?: string | null;
}

export type NoteField = 'content' | 'gratitude';

export interface MomentumPoint {
  periodKey: string;
  label: string;
  index: number;
  delta: number;
  completionRate: number | null;
  doneCount: number;
  semiDoneCount: number;
  notDoneCount: number;
  pendingCount: number;
  /** Sum of weights for scored goals. */
  totalWeight: number;
  earnedWeight: number;
}

export interface ScoredMomentumPoint extends MomentumPoint {
  doneWeight: number;
  semiDoneWeight: number;
  notDoneWeight: number;
}

export type TrendStatus = 'climbing' | 'steady' | 'declining';

export type CadenceBreakdown = Pick<
  MomentumPoint,
  | 'delta'
  | 'completionRate'
  | 'doneCount'
  | 'semiDoneCount'
  | 'notDoneCount'
  | 'pendingCount'
  | 'totalWeight'
  | 'earnedWeight'
>;

export interface TrendSummary {
  currentIndex: number;
  startIndex: number;
  netDelta: number;
  percentChange: number;
  /** Direction of the range's net change. */
  status: TrendStatus;
  /** Arithmetic mean of points that have a completion rate. */
  avgCompletionRate: number;
  /** Earned weight as a percentage of scored weight across the range, or null when nothing is scored. */
  weightedCompletionRate: number | null;
  streakDays: number;
  bestStreakDays: number;
  totalDone: number;
  totalSemiDone: number;
  totalNotDone: number;
  cadenceBreakdown: Record<Cadence, CadenceBreakdown>;
}

export type GhostStatus = 'ahead' | 'level' | 'behind';
export type GhostUnavailableReason = 'all_range' | 'no_history';

/** One point of the previous window, aligned by offset with the current window. */
export interface GhostPoint {
  periodKey: string;
  label: string;
  /** Null before the earliest selected goal existed. */
  index: number | null;
  completionRate: number | null;
}

export interface GhostSummary {
  /** Offset compared in both windows. Skips an unlogged today on the daily axis. */
  comparedOffset: number;
  currentIndex: number;
  ghostIndex: number;
  /** Index gained from the point before firstOffset through comparedOffset, current minus ghost. Equals currentIndex minus ghostIndex at full coverage. */
  lead: number;
  status: GhostStatus;
  /** Weighted completion rates over offsets firstOffset through comparedOffset. */
  currentScore: number | null;
  ghostScore: number | null;
  scoreLead: number | null;
  /** First offset where the ghost has history. 0 means full coverage. */
  firstOffset: number;
  daysAhead: number;
  daysLevel: number;
  daysBehind: number;
}

export type GhostComparison =
  | { available: false; reason: GhostUnavailableReason }
  | {
    available: true;
    startDateKey: string;
    endDateKey: string;
    shift: { unit: 'day' | 'week' | 'month'; amount: number };
    points: GhostPoint[];
    summary: GhostSummary;
  };

export interface HeatmapCell {
  dateKey: string;
  completionRate: number | null;
  delta: number;
  level: 0 | 1 | 2 | 3 | 4;
  doneCount: number;
  semiDoneCount: number;
  notDoneCount: number;
}

export interface WeekdayPatternPoint {
  /** Sunday is 0 and Saturday is 6. */
  weekday: number;
  label: string;
  avgCompletionRate: number | null;
  netDelta: number;
  sampleDays: number;
}

export interface OutcomeDistribution {
  doneWeight: number;
  semiDoneWeight: number;
  notDoneWeight: number;
  doneCount: number;
  semiDoneCount: number;
  notDoneCount: number;
  donePercent: number;
  semiDonePercent: number;
  notDonePercent: number;
}

export interface CollectionSummary {
  id: string;
  name: string;
  color: string;
  startDate?: string | null;
  targetDate?: string | null;
  goalCount: number;
  currentIndex: number;
  netDelta: number;
  status: TrendStatus;
  avgCompletionRate: number;
  streakDays: number;
  bestStreakDays: number;
  daysTotal: number | null;
  daysElapsed: number | null;
  daysRemaining: number | null;
}

export type MealType = 'breakfast' | 'lunch' | 'dinner' | 'snack';

/** Energy in kcal and macronutrients in grams. */
export interface Nutrients {
  calories: number;
  protein: number;
  carbs: number;
  fat: number;
}

export interface NutritionTarget extends Nutrients {
  waterMl: number;
}

export interface FoodItem extends Nutrients {
  id: string;
  name: string;
  servingLabel: string;
  category: string;
}

export interface SavedMealItem {
  foodItemId: string;
  /** Number of standard servings. */
  quantity: number;
}

export interface SavedMeal {
  id: string;
  name: string;
  items: SavedMealItem[];
}

/** Nutrient amounts represent the entire logged portion. */
export interface CalorieLog extends Nutrients {
  id?: string;
  dateKey: string;
  mealType: MealType;
  name: string;
  foodItemId?: string;
  servingLabel?: string;
}

export interface WaterLog {
  id?: string;
  dateKey: string;
  amountMl: number;
}

export interface WeightLog {
  id?: string;
  dateKey: string;
  weightKg: number;
  createdAt?: string;
}

export interface DailyNutritionSummary extends Nutrients {
  waterMl: number;
  remainingCalories: number;
  surplusCalories: number;
  proteinPercent: number;
  carbsPercent: number;
  fatPercent: number;
  waterPercent: number;
}

export interface WeightPoint {
  dateKey: string;
  weightKg: number;
  movingAvg7d: number;
}

export interface WidgetSummary {
  dateKey: string;
  momentumIndex: number;
  trendStatus: TrendStatus;
  streakDays: number;
  bestStreakDays: number;
  topCollections: Array<Pick<CollectionSummary, 'id' | 'name' | 'color' | 'streakDays' | 'netDelta' | 'avgCompletionRate'>>;
  nutrition: DailyNutritionSummary | null;
  latestWeight: WeightPoint | null;
}

export type ReminderChannel = 'goal' | 'checkin' | 'nutrition' | 'water' | 'weight';

export interface Reminder {
  id: string;
  goalId?: string | null;
  title: string;
  message?: string | null;
  channel: ReminderChannel;
  /** 24-hour HH:MM local time string (e.g. "08:30", "21:00"). */
  timeOfDay: string;
  /** Weekday numbers 0 (Sun) through 6 (Sat). Empty array means every day. */
  daysOfWeek: number[];
  enabled: boolean;
  lastDismissedDate?: string | null;
  /** Also send this reminder by email. Missing from servers before email reminders. */
  email?: boolean;
  /** A one-off reminder's local date (YYYY-MM-DD). `null` or missing repeats on `daysOfWeek`. */
  dateKey?: string | null;
  /** When the server last emailed this reminder. */
  lastEmailedAt?: string | null;
  createdAt?: string;
}

// ---------------------------------------------------------------------------
// Gym progress & feature preferences
// ---------------------------------------------------------------------------

/** All weights are stored canonically in kilograms; `WeightUnit` is display-only. */
export type WeightUnit = 'kg' | 'lb';

export const MUSCLE_GROUPS = ['chest', 'back', 'shoulders', 'legs', 'arms', 'core'] as const;
export type MuscleGroup = (typeof MUSCLE_GROUPS)[number];

export const EQUIPMENT_TYPES = [
  'machine_press', 'machine_pull', 'machine_leg', 'cable', 'barbell',
  'dumbbell', 'smith', 'kettlebell', 'bodyweight',
] as const;
export type EquipmentType = (typeof EQUIPMENT_TYPES)[number];

/** Longest name a weekly-schedule day can carry. */
export const MAX_WORKOUT_SPLIT_LABEL = 40;

/** One day of the weekly split. A rest day keeps its label so toggling rest off brings the name back. */
export interface WorkoutScheduleDay {
  label: string;
  isRest?: boolean;
}

/** Seven days indexed like `Date.getDay()`: 0 is Sunday, 6 is Saturday. */
export type WeeklyWorkoutSchedule = readonly WorkoutScheduleDay[];

export interface UserPreferences {
  gymEnabled: boolean;
  nutritionEnabled: boolean;
  weightUnit: WeightUnit;
  /** `null` when none is set; absent from servers that predate schedule sync. */
  workoutSchedule?: WeeklyWorkoutSchedule | null;
  /** IANA zone the user's reminders run in, such as Asia/Kathmandu. `null` until a client reports one. */
  timeZone?: string | null;
  /** Documents (PDF, Word, Excel and PowerPoint files in folders). Off unless the user turns it on; absent from older servers. */
  documentsEnabled?: boolean;
}

export interface ExerciseDefinition {
  id: string;
  name: string;
  muscleGroup: MuscleGroup;
  equipment: EquipmentType;
  notes?: string | null;
  isCustom?: boolean;
}

export interface WorkoutSet {
  id?: string;
  sessionId?: string;
  exerciseId: string;
  exerciseName: string;
  muscleGroup: MuscleGroup;
  equipment: EquipmentType;
  setNumber: number;
  weightKg: number;
  reps: number;
  rpe?: number | null;
  isWarmup: boolean;
  createdAt?: string;
}

export interface WorkoutSession {
  id: string;
  title: string;
  dateKey: string;
  durationMin?: number | null;
  notes?: string | null;
  /** The variation it was trained as; null for none, absent from servers that predate variations. */
  variationId?: string | null;
  createdAt?: string;
}

export interface WorkoutSessionWithSets extends WorkoutSession {
  sets: WorkoutSet[];
}

/** A set tagged with the date of the session that contains it. */
export interface DatedWorkoutSet extends WorkoutSet {
  dateKey: string;
  /** The session's variation, when the session carries one. */
  variationId?: string | null;
}

export interface ExerciseProgressPoint {
  dateKey: string;
  /** The variation of the session holding the day's best set; absent when sessions carry none. */
  variationId?: string | null;
  topWeightKg: number;
  estimated1RMKg: number;
  totalVolumeKg: number;
  bestReps: number;
  setCount: number;
}

export interface ExercisePersonalRecords {
  maxWeightKg: number;
  maxEstimated1RMKg: number;
  maxSessionVolumeKg: number;
  totalSets: number;
}

export interface ExerciseProgress {
  points: ExerciseProgressPoint[];
  personalRecords: ExercisePersonalRecords;
}

export interface WeeklyVolumePoint {
  /** ISO week key, e.g. `2026-W49`. */
  weekKey: string;
  /** Monday of the ISO week (`YYYY-MM-DD`). */
  weekStartDateKey: string;
  totalVolumeKg: number;
  sessionCount: number;
  totalSets: number;
}

export interface MuscleDistributionPoint {
  muscleGroup: MuscleGroup;
  sets: number;
  volumeKg: number;
  percent: number;
}

export interface PreviousExerciseSets {
  dateKey: string;
  sessionId?: string;
  sets: Array<{ weightKg: number; reps: number }>;
}

/** Longest name a workout variation can carry, such as "Pull A". */
export const MAX_VARIATION_NAME = 40;
/** Most machines one variation can list. */
export const MAX_VARIATION_EXERCISES = 30;

/** One machine of a variation, with how many rows the logger opens for it. */
export interface VariationExercise {
  exerciseId: string;
  exerciseName: string;
  muscleGroup: MuscleGroup;
  equipment: EquipmentType;
  /** Working sets. */
  sets: number;
  warmupSets: number;
}

/**
 * One way to train a split, such as "Pull A" and "Pull B" for Pull. `split` is
 * the schedule label as typed; splits match ignoring case and spacing.
 */
export interface WorkoutVariation {
  id: string;
  split: string;
  name: string;
  exercises: VariationExercise[];
  /** At most one per split. */
  isDefault: boolean;
  position: number;
  createdAt?: string;
  updatedAt?: string;
}

export interface VariationVolumePoint {
  dateKey: string;
  volumeKg: number;
}

/** How one variation of a split has gone. Volume is comparable across variations; raw weight is not. */
export interface VariationStats {
  /** Null for sessions titled like the split without a variation. */
  variationId: string | null;
  name: string | null;
  /** Training days: sessions of the variation on one date count once. */
  sessionCount: number;
  lastDateKey: string | null;
  averageVolumeKg: number;
  /** Latest day against the first, in percent; null until there are two days or when the first had no volume. */
  changePercent: number | null;
  /** Oldest first. */
  series: VariationVolumePoint[];
}

export interface VariationComparison {
  split: string;
  variations: VariationStats[];
}

/* Email verification: a new password account proves its email with a 6-digit code. */
export const EMAIL_CODE_TTL_SECONDS = 10 * 60;
export const EMAIL_CODE_MAX_ATTEMPTS = 5;
export const EMAIL_CODE_RESEND_SECONDS = 60;
export const EMAIL_CODES_PER_HOUR = 5;
/** The `code` on the 403 a password sign-in gets while the account's email is unverified. */
export const EMAIL_NOT_VERIFIED = 'EMAIL_NOT_VERIFIED';

/** What `POST /api/auth/register` returns in place of a session until the code is entered. */
export interface VerificationRequired {
  verificationRequired: true;
  email: string;
  expiresInSeconds: number;
  cooldownSeconds: number;
}

export interface ResendVerificationResponse {
  ok: true;
  cooldownSeconds: number;
}

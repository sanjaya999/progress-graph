export type Cadence = 'daily' | 'weekly' | 'monthly';
export type CheckInStatus = 'done' | 'semi_done' | 'not_done' | 'pending';
export type RecordedCheckInStatus = Exclude<CheckInStatus, 'pending'>;
export type AnalyticsRange = '7d' | '30d' | '90d' | 'all';

export interface Goal {
  id: string;
  title: string;
  category: string;
  description?: string | null;
  cadence: Cadence;
  weight: number;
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
}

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
  streakDays: number;
  totalDone: number;
  totalSemiDone: number;
  totalNotDone: number;
  cadenceBreakdown: Record<Cadence, CadenceBreakdown>;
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
  createdAt?: string;
}

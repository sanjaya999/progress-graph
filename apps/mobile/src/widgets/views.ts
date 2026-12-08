/**
 * What each widget says, as plain data. Every 2×2 widget is a `Tile`: a label,
 * one big number, one supporting line and an optional bar, so they all share
 * one layout. Pure, so the rules are tested without a device.
 */
import type { TrendStatus, WeeklyWorkoutSchedule, WeightUnit } from '@progress-graph/core';

import type { WidgetSummaryResponse } from '../lib/api';
import { formatNumber, signedDelta, trendOf } from '../lib/numbers.ts';
import { hydrationOf } from '../lib/water.ts';
import { DEFAULT_SPLIT_LABEL, todaySplit, weekdayOf } from '../lib/workoutSchedule.ts';

/** Colors by meaning; the renderer maps them onto the widget's palette. */
export type Tone = 'ink' | 'muted' | 'accent' | 'done' | 'semi' | 'miss';

/** A screen of the app, opened as `<scheme>://<route>`. */
export type Route = '' | 'plans' | 'nutrition' | 'gym' | `collection/${string}`;

export interface Tile {
  kind: 'tile';
  label: string;
  /** A collection's color beside the label. */
  dot: string | null;
  /** Offline, or the day an older snapshot is from. */
  note: string | null;
  hero: string;
  unit: string | null;
  heroTone: Tone;
  support: string | null;
  supportTone: Tone;
  /** 0–100; null draws no bar. */
  progress: { percent: number; tone: Tone } | null;
  route: Route;
}

export interface Message {
  kind: 'message';
  title: string;
  detail: string;
  route: Route;
}

export type View = Tile | Message;

export type CollectionStat = NonNullable<WidgetSummaryResponse['topCollections']>[number];

/** A weigh-in in the person's unit, worked out by the caller from the kilograms. */
export interface WeightFacts {
  dateKey: string;
  current: number;
  average: number;
  unit: WeightUnit;
  /** Null without a weight goal on this device. */
  goal: { remaining: number; reached: boolean } | null;
}

/** Everything a signed-in widget draws from. */
export interface Facts {
  summary: WidgetSummaryResponse;
  /** The device's date key. */
  today: string;
  offline: boolean;
  nutritionEnabled: boolean;
  gymEnabled: boolean;
  schedule: WeeklyWorkoutSchedule | null;
  /** A split picked on the Gym tab for today; null follows the schedule. */
  splitOverride: string | null;
  weight: WeightFacts | null;
  /** The full list when it could be fetched, else the summary's top three. */
  collections: readonly CollectionStat[];
}

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

/** "Dec 3" from a `YYYY-MM-DD` key, independent of the time zone. */
export function dayLabel(dateKey: string): string {
  const [, month, day] = dateKey.split('-').map(Number);
  return `${MONTHS[month - 1]} ${day}`;
}

/** Shown beside the label: the day of a snapshot from before today, else whether it is offline. */
export function freshness(snapshotDate: string, today: string, offline: boolean): string | null {
  if (snapshotDate !== today) return dayLabel(snapshotDate);
  return offline ? 'Offline' : null;
}

export function scoreTone(score: number): Tone {
  if (score >= 80) return 'done';
  return score >= 50 ? 'semi' : 'miss';
}

const TREND_TONE: Record<TrendStatus, Tone> = { climbing: 'done', steady: 'semi', declining: 'miss' };

export function trendTone(delta: number): Tone {
  return TREND_TONE[trendOf(delta)];
}

const TREND_ARROW: Record<TrendStatus, string> = { climbing: '▲', steady: '–', declining: '▼' };

function clampPercent(value: number): number {
  return Math.max(0, Math.min(100, value));
}

function tile(fields: Partial<Tile> & Pick<Tile, 'label' | 'hero' | 'route'>): Tile {
  return {
    kind: 'tile',
    dot: null,
    note: null,
    unit: null,
    heroTone: 'ink',
    support: null,
    supportTone: 'muted',
    progress: null,
    ...fields,
  };
}

const NUTRITION_OFF: Message = { kind: 'message', title: 'Nutrition is off', detail: 'Turn it on in Profile', route: '' };
const GYM_OFF: Message = { kind: 'message', title: 'Gym is off', detail: 'Turn it on in Profile', route: '' };

export function streakView(facts: Facts): Tile {
  const { streakDays: days, bestStreakDays: best } = facts.summary;
  const personalBest = days > 0 && best !== undefined && days >= best;
  return tile({
    label: 'Streak',
    note: freshness(facts.summary.dateKey, facts.today, facts.offline),
    hero: String(days),
    unit: days === 1 ? 'day' : 'days',
    support:
      days === 0
        ? 'Check in to start one'
        : personalBest
          ? 'Personal best'
          : best === undefined
            ? 'Keep it going'
            : `Best ${best} days`,
    supportTone: personalBest ? 'done' : 'muted',
    route: '',
  });
}

export function momentumView(facts: Facts): Tile {
  const { momentumIndex, delta7d } = facts.summary;
  const trend = trendOf(delta7d);
  return tile({
    label: 'Momentum',
    note: freshness(facts.summary.dateKey, facts.today, facts.offline),
    hero: momentumIndex.toFixed(1),
    support: trend === 'steady' ? '– Steady this week' : `${TREND_ARROW[trend]} ${signedDelta(delta7d)} this week`,
    supportTone: trendTone(delta7d),
    route: '',
  });
}

export function todayGoalsView(facts: Facts): Tile {
  const { todayDoneCount: done, todayTotalCount: total, todayCompletionRate: rate } = facts.summary;
  const base = { label: 'Today', note: freshness(facts.summary.dateKey, facts.today, facts.offline), route: 'plans' } as const;
  if (total === 0) return tile({ ...base, hero: '0', unit: 'goals', support: 'Tap to add a goal' });
  const allDone = done === total;
  return tile({
    ...base,
    hero: String(done),
    unit: `/ ${total} done`,
    heroTone: allDone ? 'done' : 'ink',
    support: allDone ? 'All done' : rate === null ? 'Nothing checked in yet' : `${Math.round(rate)}% score`,
    supportTone: allDone ? 'done' : rate === null ? 'muted' : scoreTone(rate),
    progress: { percent: clampPercent((done * 100) / total), tone: allDone ? 'done' : 'accent' },
  });
}

export function caloriesView(facts: Facts): View {
  if (!facts.nutritionEnabled) return NUTRITION_OFF;
  const { nutrition, calorieTarget: target } = facts.summary;
  const eaten = nutrition?.calories ?? 0;
  const over = (nutrition?.surplusCalories ?? 0) > 0;
  return tile({
    label: 'Calories',
    note: freshness(facts.summary.dateKey, facts.today, facts.offline),
    // Nothing logged yet means the whole target is left.
    hero: formatNumber(over ? (nutrition?.surplusCalories ?? 0) : (nutrition?.remainingCalories ?? target)),
    unit: over ? 'kcal over' : 'kcal left',
    heroTone: over ? 'miss' : 'ink',
    support: target > 0 ? `${formatNumber(eaten)} of ${formatNumber(target)} eaten` : `${formatNumber(eaten)} eaten`,
    progress: target > 0 ? { percent: clampPercent((eaten * 100) / target), tone: over ? 'miss' : 'accent' } : null,
    route: 'nutrition',
  });
}

export function proteinView(facts: Facts): View {
  if (!facts.nutritionEnabled) return NUTRITION_OFF;
  const nutrition = facts.summary.nutrition;
  const eaten = nutrition?.protein ?? 0;
  const percent = nutrition?.proteinPercent ?? 0;
  // The summary carries the share of the target, so the target shows once anything is logged.
  const target = eaten > 0 && percent > 0 ? Math.round((eaten * 100) / percent) : null;
  const reached = percent >= 100;
  return tile({
    label: 'Protein',
    note: freshness(facts.summary.dateKey, facts.today, facts.offline),
    hero: formatNumber(eaten),
    unit: 'g',
    heroTone: reached ? 'done' : 'ink',
    support: target === null ? 'Nothing logged yet' : `of ${formatNumber(target)} g · ${Math.round(percent)}%`,
    supportTone: reached ? 'done' : 'muted',
    progress: target === null ? { percent: 0, tone: 'accent' } : { percent: clampPercent(percent), tone: reached ? 'done' : 'accent' },
    route: 'nutrition',
  });
}

export function waterView(facts: Facts): View {
  if (!facts.nutritionEnabled) return NUTRITION_OFF;
  const { nutrition, waterTargetMl } = facts.summary;
  const water = hydrationOf(nutrition?.waterMl ?? 0, nutrition?.waterPercent ?? 0, waterTargetMl);
  const reached = water.percent !== null && water.percent >= 100;
  return tile({
    label: 'Water',
    note: freshness(facts.summary.dateKey, facts.today, facts.offline),
    hero: formatNumber(water.ml),
    unit: 'ml',
    heroTone: reached ? 'done' : 'ink',
    support: reached ? 'Target reached' : water.targetMl === null ? 'No target yet' : `of ${formatNumber(water.targetMl)} ml`,
    supportTone: reached ? 'done' : 'muted',
    progress: { percent: clampPercent(water.percent ?? 0), tone: reached ? 'done' : 'accent' },
    route: 'nutrition',
  });
}

export function weightView(facts: Facts): View {
  if (!facts.nutritionEnabled) return NUTRITION_OFF;
  const weight = facts.weight;
  const note = facts.offline ? 'Offline' : null;
  if (!weight) return tile({ label: 'Weight', note, hero: '—', support: 'No weigh-ins yet', route: 'nutrition' });
  const diff = Math.round((weight.current - weight.average) * 10) / 10;
  const support = weight.goal
    ? weight.goal.reached
      ? 'Goal reached'
      : `${formatNumber(weight.goal.remaining, 1)} ${weight.unit} to goal`
    : diff === 0
      ? 'On your 7-day average'
      : `${diff > 0 ? '▲' : '▼'} ${formatNumber(Math.abs(diff), 1)} vs 7-day avg`;
  return tile({
    label: 'Weight',
    // A weigh-in isn't daily, so the note says when it was rather than flagging it as old.
    note: note ?? (weight.dateKey === facts.today ? 'Today' : dayLabel(weight.dateKey)),
    hero: formatNumber(weight.current, 1),
    unit: weight.unit,
    support,
    supportTone: weight.goal?.reached ? 'done' : 'muted',
    route: 'nutrition',
  });
}

export function collectionView(facts: Facts, collectionId: string | null): View {
  const collection = collectionId
    ? facts.collections.find((item) => item.id === collectionId)
    : facts.collections[0];
  if (!collection) {
    return collectionId
      ? { kind: 'message', title: 'Collection not found', detail: 'Hold the widget to pick another', route: 'plans' }
      : { kind: 'message', title: 'No collections yet', detail: 'Tap to create one', route: 'plans' };
  }
  const rate = collection.avgCompletionRate;
  const streak = collection.streakDays;
  return tile({
    label: collection.name,
    dot: collection.color,
    note: freshness(facts.summary.dateKey, facts.today, facts.offline),
    hero: `${Math.round(rate)}%`,
    unit: 'done',
    support: `${streak}-day streak · ${signedDelta(collection.netDelta)}`,
    supportTone: trendTone(collection.netDelta),
    progress: { percent: clampPercent(rate), tone: scoreTone(rate) },
    route: `collection/${collection.id}`,
  });
}

export function gymView(facts: Facts): View {
  if (!facts.gymEnabled) return GYM_OFF;
  const schedule = facts.schedule;
  if (!schedule || schedule.length !== 7) {
    return tile({ label: 'Gym today', hero: 'No plan', heroTone: 'muted', support: 'Tap to plan your week', route: 'gym' });
  }
  const today = todaySplit(schedule, facts.today);
  const label = facts.splitOverride ?? today.label;
  const rest = !facts.splitOverride && today.isRest;
  const tomorrow = schedule[(weekdayOf(facts.today) + 1) % 7];
  return tile({
    label: 'Gym today',
    hero: label,
    heroTone: rest ? 'muted' : 'ink',
    support: `Tomorrow · ${tomorrow.isRest ? 'Rest' : tomorrow.label.trim() || DEFAULT_SPLIT_LABEL}`,
    route: 'gym',
  });
}

/** Signed out, or signed in with nothing cached yet. */
export const SIGNED_OUT: Message = { kind: 'message', title: 'Sign in to sync', detail: 'Tap to open Progress Graph', route: '' };
export const UNAVAILABLE: Message = { kind: 'message', title: 'Can’t sync yet', detail: 'Tap to try again', route: '' };

/**
 * What fits at a size. Widths and heights are dp; 0 means the launcher did
 * not say, which is drawn as a default 2×2. The smallest 2×2 cell is ~110dp.
 */
export interface TileLayout {
  heroSize: number;
  padding: number;
  /** Below ~130dp tall the bar would squeeze the supporting line, so it goes. */
  showProgress: boolean;
  showSupport: boolean;
}

export function tileLayout(width: number, height: number, hero: string): TileLayout {
  const w = width > 0 ? width : 150;
  const h = height > 0 ? height : 150;
  const compact = h < 130 || w < 130;
  const large = h >= 180 && w >= 180;
  const base = compact ? 28 : large ? 44 : 36;
  // Words such as a split name need room the digits don't.
  const heroSize = hero.length > 6 ? Math.round(base * (w < 160 ? 0.62 : 0.75)) : base;
  return { heroSize, padding: compact ? 12 : 16, showProgress: !compact, showSupport: h >= 96 };
}

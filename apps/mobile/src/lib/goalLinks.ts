import AsyncStorage from '@react-native-async-storage/async-storage';
import { useSyncExternalStore } from 'react';

import { migrateLimit } from './autoGoals';
import type { AutoRule, GoalLink } from './autoGoals';
import { STORAGE_KEYS, readJson, removeKeys } from './storage';

const listeners = new Set<() => void>();
let key: string | null = null;
let links: GoalLink[] = [];
let legacy: Pick<GoalLink, 'goalId' | 'linkedAt'> | null = null;

export const goalLinks = () => links;
export const hasLegacyLimit = () => !!legacy;

export function useGoalLinks() {
  return useSyncExternalStore((listener) => {
    listeners.add(listener);
    return () => listeners.delete(listener);
  }, goalLinks);
}

function publish(next: GoalLink[]) {
  links = next;
  listeners.forEach((listener) => listener());
}

export async function attachGoalLinks(scope: string | null) {
  const next = scope ? `${STORAGE_KEYS.autoGoals}:${scope}` : null;
  if (key === next) return;
  key = next;
  legacy = null;
  publish([]);
  if (!next) return;
  const [stored, old] = await Promise.all([
    readJson<GoalLink[]>(next),
    readJson<Pick<GoalLink, 'goalId' | 'linkedAt'>>(STORAGE_KEYS.screenTimeGoal),
  ]);
  if (key !== next) return;
  legacy = old;
  publish(Array.isArray(stored) ? stored : []);
}

async function save(next: GoalLink[]) {
  if (!key) throw new Error('Open your profile and try again.');
  const before = links;
  publish(next);
  try {
    await AsyncStorage.setItem(key, JSON.stringify(next));
  } catch (error) {
    if (links === next) publish(before);
    throw error;
  }
}

export async function adoptLimit(goals: readonly { id: string }[]) {
  const old = legacy;
  if (!old || !goals.some((goal) => goal.id === old.goalId)) return;
  const next = migrateLimit(links, old, goals);
  if (next !== links) await save(next);
  if (legacy === old) {
    legacy = null;
    await removeKeys(STORAGE_KEYS.screenTimeGoal);
  }
}

export async function setGoalRule(goalId: string, rule: AutoRule | null, followLimit = false, reset = false) {
  const prior = links.find((link) => link.goalId === goalId);
  if (!prior && !rule) return;
  if (!reset && prior && rule && prior.days === rule.days && JSON.stringify(prior.source) === JSON.stringify(rule.source)) return;
  const next = links.filter((link) => link.goalId !== goalId);
  if (rule) {
    next.push({
      goalId, source: rule.source, days: rule.days, linkedAt: Date.now(),
      followLimit: rule.source.kind === 'screen' && followLimit,
      cleared: prior?.cleared,
    });
  }
  await save(next);
}

/** Clearing a checked goal leaves it blank through subsequent catch-up runs. */
export async function keepManualClear(goalId: string, periodKey: string) {
  const link = links.find((item) => item.goalId === goalId);
  if (!link) return;
  const cleared = [...new Set([...(link.cleared ?? []), periodKey])].slice(-8);
  await save(links.map((item) => item === link ? { ...item, cleared } : item));
}

export async function keepResults(before: GoalLink[], next: GoalLink[]) {
  if (links === before && next.some((link, i) => link !== before[i])) await save(next);
}

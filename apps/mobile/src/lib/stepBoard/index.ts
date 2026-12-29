/** Steps this week, among friends who take part. Server side: docs/social.md. */
import type { StepBoard } from '@progress-graph/core';
import { useSyncExternalStore } from 'react';

import { WalkTracker } from '../../../modules/walk-tracker';
import { request } from '../api';
import { todayKey } from '../format';
import { appMode, loadAppMode } from '../offline';
import { readJson, STORAGE_KEYS, writeJson } from '../storage';
import { createStepBoard } from './core';

const PATH = '/api/social/step-board';
const keyOf = (account: string) => `${STORAGE_KEYS.stepBoard}:${account}`;

export const stepBoard = createStepBoard({
  now: Date.now,
  today: todayKey,
  load: (account) => readJson(keyOf(account)),
  save: (account, kept) => writeJson(keyOf(account), kept),
  async countedSteps(account) {
    if (!WalkTracker.available) return null;
    const { hasStepSensor, activityRecognition } = await WalkTracker.getPermissionsStatus();
    // The phone's own counter only. Never Health Connect, which people and other apps can write to.
    return hasStepSensor && activityRecognition ? WalkTracker.syncSensorSteps(account) : null;
  },
  server: {
    read: (dateKey) => request<StepBoard>(PATH, { query: { dateKey } }),
    join: (dateKey, auto) => request<{ joined: boolean }>(PATH, { method: 'POST', body: { dateKey, ...(auto ? { auto } : {}) } }),
    leave: () => request(PATH, { method: 'DELETE' }),
    send: (days) => request<{ joined: boolean }>(PATH, { method: 'PUT', body: { days } }),
  },
});

/** Offline mode has no friends and no server. */
export async function attachStepBoard(userId: string | null): Promise<void> {
  const isOnline = userId !== null && (appMode() ?? (await loadAppMode())) !== 'offline';
  stepBoard.attach(isOnline ? userId : null);
}

export const useStepBoard = () => useSyncExternalStore(stepBoard.subscribe, stepBoard.getState);

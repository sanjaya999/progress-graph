/**
 * Background tasks. The entry file imports this, because Android starts the bundle without any
 * screen; the work itself loads only when a task runs.
 */
import * as TaskManager from 'expo-task-manager';

/** A Firebase message arrived. */
export const PUSH_TASK = 'pg.social.push';
/** The check about every 15 minutes, for builds without Firebase. */
export const FETCH_TASK = 'pg.social.fetch';

TaskManager.defineTask(PUSH_TASK, async ({ data, error }) => {
  if (error) return;
  const { handlePush } = await import('./background');
  await handlePush(data).catch(() => {});
});

TaskManager.defineTask(FETCH_TASK, async () => {
  const { handleFetch } = await import('./background');
  return handleFetch();
});

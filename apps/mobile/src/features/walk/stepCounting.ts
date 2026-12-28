/** Remembers whether the phone could count steps when a walk began. The recorder does not store it. */
import { WalkTracker } from '../../../modules/walk-tracker';
import { readJson, STORAGE_KEYS, writeJson } from '../../lib/storage';

interface Noted {
  walkId: string;
  counts: boolean;
}

/** Null when the phone does not answer. */
export async function canCountSteps(): Promise<boolean | null> {
  try {
    const { hasStepSensor, activityRecognition } = await WalkTracker.getPermissionsStatus();
    return hasStepSensor && activityRecognition;
  } catch {
    return null;
  }
}

/** Only one walk is recorded at a time, so the last note is enough. Kept on disk: the app may close during it. */
export async function noteCounting(walkId: string): Promise<boolean | null> {
  const counts = await canCountSteps();
  if (counts !== null) await writeJson(STORAGE_KEYS.walkCounting, { walkId, counts } satisfies Noted);
  return counts;
}

/** Null for a walk nothing was noted for, such as one begun before an update. */
export async function countedAtStart(walkId: string): Promise<boolean | null> {
  const noted = await readJson<Noted>(STORAGE_KEYS.walkCounting);
  return noted?.walkId === walkId ? noted.counts : null;
}

/** The weekly plan: from the account, with a copy on the phone so that the page also opens offline. */
import { useCallback, useEffect, useRef } from 'react';

import { useAuth } from '../../lib/auth';
import { haptics, toast } from '../../lib/haptics';
import { usePreferences } from '../../lib/preferences';
import { STORAGE_KEYS } from '../../lib/storage';
import { useAccountValue } from '../../lib/useAccountValue';
import { parseSchedule } from '../../lib/workoutSchedule';
import type { ScheduleDay, WeeklySchedule } from '../../lib/workoutSchedule';

/** The plan, null without one and undefined until the phone answers; and how to change it. */
export function useSchedule(): [WeeklySchedule | null | undefined, (next: ScheduleDay[] | null) => void] {
  const { account } = useAuth();
  const { preferences, synced, updatePreferences } = usePreferences();
  const [local, saveLocal] = useAccountValue(STORAGE_KEYS.workoutSchedule, parseSchedule);
  /** The account whose device-only schedule has already been sent up. */
  const migratedFor = useRef<string | null>(null);

  // `undefined` means the server predates schedule sync, so the device copy is all there is.
  const remote = preferences.workoutSchedule;

  // Keep the device copy matching the server so the page still opens offline.
  useEffect(() => {
    if (!remote || local === undefined) return;
    if (JSON.stringify(remote) !== JSON.stringify(local)) saveLocal([...remote]);
  }, [remote, local, saveLocal]);

  // A schedule saved before sync existed: the server answered with none, so send it up once.
  useEffect(() => {
    if (!account || !synced || remote !== null || !local || migratedFor.current === account.id) return;
    migratedFor.current = account.id;
    updatePreferences({ workoutSchedule: local });
  }, [account, synced, remote, local, updatePreferences]);

  const save = useCallback(
    (next: ScheduleDay[] | null) => {
      saveLocal(next);
      if (remote !== undefined) updatePreferences({ workoutSchedule: next });
      haptics.success();
      toast(next ? 'Schedule saved' : 'Schedule cleared');
    },
    [saveLocal, remote, updatePreferences],
  );

  return [remote ?? local, save];
}

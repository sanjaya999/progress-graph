/**
 * What the sync strip says about changes not yet on the server. Offline and
 * refused changes need the user now; a normal online send finishes in a moment
 * and is shown only if it lasts, so a tap never shifts the screen.
 */
import type { SyncStatus } from './sync';

export type SyncAction = 'retry' | 'discard';

export interface SyncNotice {
  label: string;
  actions: readonly SyncAction[];
  /** Shown at once. Otherwise only after `QUIET_NOTICE_DELAY_MS` without settling. */
  urgent: boolean;
}

export const QUIET_NOTICE_DELAY_MS = 1_500;

export const changeCount = (count: number) => `${count} ${count === 1 ? 'change' : 'changes'}`;

export function syncNotice({
  offline,
  syncing,
  pending,
  blocked,
}: Pick<SyncStatus, 'offline' | 'syncing' | 'pending' | 'blocked'>): SyncNotice | null {
  if (blocked.length) {
    return { label: `${changeCount(blocked.length)} couldn’t sync`, actions: ['retry', 'discard'], urgent: true };
  }
  if (offline) {
    return { label: pending ? `Offline · ${pending} pending sync` : 'Offline · Showing saved data', actions: [], urgent: true };
  }
  if (syncing) return { label: `Syncing ${changeCount(pending)}…`, actions: [], urgent: false };
  if (pending) return { label: `${changeCount(pending)} waiting to sync`, actions: ['retry'], urgent: false };
  return null;
}

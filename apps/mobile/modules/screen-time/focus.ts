/**
 * Focus Shield: while a focus session or the bedtime window is on, a foreground
 * service lays a pause card over distracting apps. Android only; iOS would need
 * Apple's Family Controls entitlement, so there `available` is false.
 */
import { requireOptionalNativeModule } from 'expo';

import type { Bedtime, FocusSession, ShieldApps } from '../../src/lib/focus';

export interface FocusState {
  /** The running session, `end` being when it is due to finish. */
  session: { start: number; end: number } | null;
  /** `skipUntil` is set when End skipped the rest of tonight's window. */
  bedtime: Bedtime & { skipUntil: number };
  added: string[];
  removed: string[];
  /** Display over other apps is granted. */
  overlay: boolean;
  /** A Xiaomi, Redmi or POCO phone, whose battery saver needs a setting. */
  xiaomi: boolean;
}

interface FocusShieldNative {
  getState(): FocusState;
  history(): FocusSession[];
  start(durationMs: number, url: string): void;
  end(): void;
  setBedtime(enabled: boolean, startMinute: number, endMinute: number, url: string): void;
  setApps(added: string[], removed: string[]): void;
  launchableApps(): string[];
  openOverlaySettings(): boolean;
  openBatterySettings(): boolean;
}

const native = requireOptionalNativeModule<FocusShieldNative>('FocusShield');

export const FocusShield = {
  available: native != null,
  /** Null where there is no native side. */
  getState: (): FocusState | null => native?.getState() ?? null,
  history: (): FocusSession[] => native?.history() ?? [],
  /** `url` opens when the ongoing notification is tapped. */
  start: (durationMs: number, url: string): void => native?.start(durationMs, url),
  /** Ends a session early, or skips the rest of tonight's bedtime. */
  end: (): void => native?.end(),
  setBedtime: (bedtime: Bedtime, url: string): void =>
    native?.setBedtime(bedtime.enabled, bedtime.startMinute, bedtime.endMinute, url),
  setApps: (apps: ShieldApps): void => native?.setApps(apps.added, apps.removed),
  launchableApps: (): string[] => native?.launchableApps() ?? [],
  openOverlaySettings: (): void => void native?.openOverlaySettings(),
  openBatterySettings: (): void => void native?.openBatterySettings(),
};

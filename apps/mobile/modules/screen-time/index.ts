/**
 * Android's usage record, behind Settings → Usage access. Only Android has a
 * native side: iOS keeps Screen Time data inside Apple's own report views, which
 * need an entitlement this app does not have. Elsewhere `available` is false.
 */
import { requireOptionalNativeModule } from 'expo';

import type { LimitScope, RawUsageEvents } from '../../src/lib/screenTime';

export interface NativeAppInfo {
  /** Null once the app is uninstalled. */
  label: string | null;
  /** A 96 px PNG data URI. */
  icon: string | null;
  /** `ApplicationInfo.category`; -1 when the app declares none. */
  category: number;
}

interface ScreenTimeNative {
  hasAccess(): boolean;
  openAccessSettings(): void;
  openAppInfo(packageName: string): void;
  hiddenPackages(): string[];
  events(start: number, end: number): Promise<RawUsageEvents>;
  apps(packageNames: string[]): Promise<Record<string, NativeAppInfo>>;
  getDailyLimit(): number | null;
  getLimitScope(): string;
  setDailyLimit(limitMs: number | null, url: string, scope: LimitScope): void;
  categories(packageNames: string[]): Record<string, number>;
}

const native = requireOptionalNativeModule<ScreenTimeNative>('ScreenTime');

export const ScreenTime = {
  available: native != null,
  hasAccess: (): boolean => native?.hasAccess() ?? false,
  openAccessSettings: (): void => native?.openAccessSettings(),
  openAppInfo: (packageName: string): void => native?.openAppInfo(packageName),
  /** Launchers and system UI: time on them is not time in an app. */
  hiddenPackages: (): string[] => native?.hiddenPackages() ?? [],
  events: (start: number, end: number): Promise<RawUsageEvents> =>
    native ? native.events(start, end) : Promise.resolve({ types: [], times: [], packages: [], classes: [], packageNames: [], classNames: [] }),
  apps: (packageNames: string[]): Promise<Record<string, NativeAppInfo>> =>
    native && packageNames.length ? native.apps(packageNames) : Promise.resolve({}),
  /** The daily limit in ms, or null for none. */
  getDailyLimit: (): number | null => native?.getDailyLimit() ?? null,
  /**
   * Saves the limit on the phone and starts (or, for null, stops) a check every
   * 15 minutes that notifies at 15 minutes left and when the limit is passed.
   * `url` opens when the notification is tapped.
   */
  setDailyLimit: (limitMs: number | null, url: string, scope: LimitScope): void => native?.setDailyLimit(limitMs, url, scope),
  getLimitScope: (): LimitScope => (native?.getLimitScope() === 'distracting' ? 'distracting' : 'all'),
  /** `ApplicationInfo.category` per package, without icons. */
  categories: (packageNames: string[]): Record<string, number> =>
    native && packageNames.length ? native.categories(packageNames) : {},
};

/**
 * Pure 12h ⇄ 24h helpers for the scroll-wheel time picker. The canonical value
 * everywhere in the app is a 24-hour `"HH:MM"` string (`"00:00"`–`"23:59"`).
 */

export type Meridiem = 'AM' | 'PM';

export interface TimeParts {
  /** 1–12 */
  hour12: number;
  /** 0–59 */
  minute: number;
  period: Meridiem;
}

const TIME_PATTERN = /^(\d{1,2}):(\d{2})$/;

export const DEFAULT_TIME = '09:00';

/** Wheel column contents, in display order. */
export const HOURS_12 = Array.from({ length: 12 }, (_, index) => index + 1);
export const MINUTES = Array.from({ length: 60 }, (_, index) => index);
export const PERIODS: Meridiem[] = ['AM', 'PM'];

export const TIME_PRESETS = ['07:00', '09:00', '13:00', '21:00'] as const;

export function pad2(value: number) {
  return String(value).padStart(2, '0');
}

/** `"21:05"` → `{ hour12: 9, minute: 5, period: 'PM' }`. Returns `null` for anything malformed. */
export function parseTime24(value: string): TimeParts | null {
  const match = TIME_PATTERN.exec(value.trim());
  if (!match) return null;
  const hours = Number(match[1]);
  const minute = Number(match[2]);
  if (hours > 23 || minute > 59) return null;
  return {
    hour12: hours % 12 === 0 ? 12 : hours % 12,
    minute,
    period: hours >= 12 ? 'PM' : 'AM',
  };
}

/** `{ hour12: 12, minute: 0, period: 'AM' }` → `"00:00"`. Out-of-range parts are clamped. */
export function toTime24({ hour12, minute, period }: TimeParts): string {
  const hour = Math.min(12, Math.max(1, Math.round(hour12)));
  const minutes = Math.min(59, Math.max(0, Math.round(minute)));
  const hours = (hour % 12) + (period === 'PM' ? 12 : 0);
  return `${pad2(hours)}:${pad2(minutes)}`;
}

/** `"21:05"` → `"9:05 PM"`. Malformed input falls back to the default time. */
export function formatTime12(value: string): string {
  const parts = parseTime24(value) ?? (parseTime24(DEFAULT_TIME) as TimeParts);
  return `${parts.hour12}:${pad2(parts.minute)} ${parts.period}`;
}

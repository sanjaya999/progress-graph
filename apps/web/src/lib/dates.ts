import { z } from 'zod';

export const dateKeySchema = z.iso.date();
export const dateQuerySchema = z.strictObject({ dateKey: dateKeySchema.optional() });

export function todayKey() {
  return new Date().toISOString().slice(0, 10);
}

export function utcDay(timestamp: Date) {
  return timestamp.toISOString().slice(0, 10);
}

export function inclusiveDayCount(from: string, to: string) {
  return (Date.parse(to) - Date.parse(from)) / 86_400_000 + 1;
}

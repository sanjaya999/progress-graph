import { describe, expect, it } from 'vitest';
import { MAX_WORKOUT_SPLIT_LABEL, updatePreferencesSchema } from '../index';

const rest = { label: '', isRest: true };
const ppl = [rest, { label: 'Push' }, { label: 'Pull' }, { label: 'Legs' }, { label: 'Push' }, { label: 'Pull' }, { label: 'Legs' }];

describe('updatePreferencesSchema workoutSchedule', () => {
  it('accepts a seven-day schedule and normalizes it to the stored shape', () => {
    const input = [{ label: '  Rest  ', isRest: true }, { label: ' Push ', isRest: false }, ...ppl.slice(2)];
    const parsed = updatePreferencesSchema.parse({ workoutSchedule: input });
    expect(parsed.workoutSchedule).toEqual([{ label: 'Rest', isRest: true }, { label: 'Push' }, ...ppl.slice(2)]);
  });

  it('accepts null to clear the schedule', () => {
    expect(updatePreferencesSchema.parse({ workoutSchedule: null })).toEqual({ workoutSchedule: null });
  });

  it('still accepts updates that leave the schedule out', () => {
    expect(updatePreferencesSchema.parse({ gymEnabled: false })).toEqual({ gymEnabled: false });
  });

  it('rejects a schedule without exactly seven weekdays', () => {
    expect(updatePreferencesSchema.safeParse({ workoutSchedule: ppl.slice(0, 6) }).success).toBe(false);
    expect(updatePreferencesSchema.safeParse({ workoutSchedule: [...ppl, rest] }).success).toBe(false);
    expect(updatePreferencesSchema.safeParse({ workoutSchedule: {} }).success).toBe(false);
  });

  it('rejects malformed days and labels', () => {
    const withDay = (day: unknown) => ({ workoutSchedule: [day, ...ppl.slice(1)] });
    expect(updatePreferencesSchema.safeParse(withDay({ label: 'x'.repeat(MAX_WORKOUT_SPLIT_LABEL + 1) })).success).toBe(false);
    expect(updatePreferencesSchema.safeParse(withDay({ label: 42 })).success).toBe(false);
    expect(updatePreferencesSchema.safeParse(withDay({ isRest: true })).success).toBe(false);
    expect(updatePreferencesSchema.safeParse(withDay({ label: 'Push', isRest: 'yes' })).success).toBe(false);
    expect(updatePreferencesSchema.safeParse(withDay({ label: 'Push', weekday: 1 })).success).toBe(false);
    expect(updatePreferencesSchema.safeParse(withDay(null)).success).toBe(false);
  });
});

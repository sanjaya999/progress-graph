import { describe, expect, it } from 'vitest';
import { DEFAULT_USER_PREFERENCES } from '@/db/schema';
import { preferencesRecord } from '@/lib/preferences';

const schedule = [
  { label: '', isRest: true }, { label: 'Push' }, { label: 'Pull' }, { label: 'Legs' },
  { label: 'Push' }, { label: 'Pull' }, { label: 'Legs' },
];

describe('preferencesRecord', () => {
  it('returns the stored workout schedule', () => {
    expect(preferencesRecord({ ...DEFAULT_USER_PREFERENCES, workoutSchedule: schedule })).toEqual({
      gymEnabled: true,
      nutritionEnabled: true,
      weightUnit: 'kg',
      workoutSchedule: schedule,
    });
  });

  it('reports a missing schedule as null so clients can tell it apart from an older server', () => {
    expect(preferencesRecord({ ...DEFAULT_USER_PREFERENCES }).workoutSchedule).toBeNull();
    expect(DEFAULT_USER_PREFERENCES.workoutSchedule).toBeNull();
  });
});

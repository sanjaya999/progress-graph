import { afterEach, describe, expect, it, vi } from 'vitest';
import { api, ApiError, buildUrl, errorMessage } from '@/lib/api-client';
import {
  clampPercent, deltaStatus, formatDays, formatSigned, formatTimeOfDay, isReminderDue, localTodayKey,
  mealForTime, momentumImpact, scoreTone, trendLabel,
} from '@/lib/format';
import { parseAmount, validateAuthForm, validateGoalForm } from '@/lib/validation';

describe('format helpers', () => {
  it('signs deltas with a true minus and a neutral zero', () => {
    expect(formatSigned(12.5)).toBe('+12.5');
    expect(formatSigned(-6)).toBe('−6.0');
    expect(formatSigned(0)).toBe('0.0');
    expect(formatSigned(-0.04)).toBe('0.0');
    expect(formatSigned(3, 0)).toBe('+3');
  });

  it('names trends and maps period scores to semantic tones', () => {
    expect(trendLabel(deltaStatus(1))).toBe('Climbing');
    expect(trendLabel(deltaStatus(0.01))).toBe('Steady');
    expect(trendLabel(deltaStatus(-2))).toBe('Slipping');
    expect(scoreTone(null)).toBe('neutral');
    expect(scoreTone(80)).toBe('done');
    expect(scoreTone(50)).toBe('semi');
    expect(scoreTone(49.9)).toBe('miss');
  });

  it('computes momentum impact as +W / 0 / -W', () => {
    expect(momentumImpact('done', 8)).toBe(8);
    expect(momentumImpact('semi_done', 8)).toBe(0);
    expect(momentumImpact('not_done', 8)).toBe(-8);
    expect(momentumImpact('pending', 8)).toBe(0);
  });

  it('formats reminder schedules', () => {
    expect(formatTimeOfDay('00:05')).toBe('12:05 AM');
    expect(formatTimeOfDay('13:30')).toBe('1:30 PM');
    expect(formatDays([])).toBe('Every day');
    expect(formatDays([5, 1, 2, 3, 4])).toBe('Weekdays');
    expect(formatDays([0, 6])).toBe('Weekends');
    expect(formatDays([3, 1])).toBe('Mon, Wed');
  });

  it('uses the local civil date and clamps percentages', () => {
    expect(localTodayKey(new Date(2026, 11, 2, 23, 59))).toBe('2026-12-02');
    expect(clampPercent(140)).toBe(100);
    expect(clampPercent(Number.NaN)).toBe(0);
    expect(mealForTime(new Date(2026, 0, 1, 8))).toBe('breakfast');
    expect(mealForTime(new Date(2026, 0, 1, 22))).toBe('snack');
  });
});

describe('isReminderDue', () => {
  const wednesday9pm = new Date(2026, 11, 2, 21, 0);
  const base = { enabled: true, daysOfWeek: [] as number[], timeOfDay: '21:00', lastDismissedDate: null };

  it('is due once the time has passed on a scheduled day', () => {
    expect(isReminderDue(base, wednesday9pm)).toBe(true);
    expect(isReminderDue({ ...base, timeOfDay: '21:01' }, wednesday9pm)).toBe(false);
    expect(isReminderDue({ ...base, daysOfWeek: [3] }, wednesday9pm)).toBe(true);
    expect(isReminderDue({ ...base, daysOfWeek: [1, 5] }, wednesday9pm)).toBe(false);
  });

  it('respects disabled and dismissed-today reminders', () => {
    expect(isReminderDue({ ...base, enabled: false }, wednesday9pm)).toBe(false);
    expect(isReminderDue({ ...base, lastDismissedDate: '2026-12-02' }, wednesday9pm)).toBe(false);
    expect(isReminderDue({ ...base, lastDismissedDate: '2026-12-01' }, wednesday9pm)).toBe(true);
  });
});

describe('form validation', () => {
  it('validates auth forms inline', () => {
    expect(validateAuthForm({ mode: 'login', email: '', password: '' })).toEqual({
      email: 'Enter your email.', password: 'Enter your password.',
    });
    expect(validateAuthForm({ mode: 'register', email: 'bad', password: 'short' })).toEqual({
      email: 'Enter a valid email address.', password: 'Use at least 8 characters.',
    });
    expect(validateAuthForm({ mode: 'login', email: 'a@b.co', password: 'x' })).toEqual({});
  });

  it('validates goals and amounts', () => {
    expect(validateGoalForm({ title: ' ', category: 'Health', weight: 5 })).toHaveProperty('title');
    expect(validateGoalForm({ title: 'Read', category: 'Learning', weight: 11 })).toHaveProperty('weight');
    expect(validateGoalForm({ title: 'Read', category: 'Learning', weight: 10 })).toEqual({});
    expect(parseAmount('')).toBe(0);
    expect(parseAmount('', { allowEmpty: false })).toBeNull();
    expect(parseAmount('-1')).toBeNull();
    expect(parseAmount('12.5')).toBe(12.5);
  });
});

describe('api client', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('builds API urls without empty params', () => {
    expect(buildUrl('goals', { dateKey: '2026-12-02', includeArchived: true, q: '' })).toBe(
      '/api/goals?dateKey=2026-12-02&includeArchived=true',
    );
    expect(buildUrl('/auth/me')).toBe('/api/auth/me');
  });

  it('sends credentials and JSON bodies', async () => {
    const fetchMock = vi.fn(async () => Response.json({ checkIn: { id: '1' } }));
    vi.stubGlobal('fetch', fetchMock);
    await api.checkins.upsert({ goalId: 'g1', periodKey: '2026-12-02', status: 'done' });
    expect(fetchMock).toHaveBeenCalledWith('/api/checkins', expect.objectContaining({
      method: 'POST',
      credentials: 'include',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ goalId: 'g1', periodKey: '2026-12-02', status: 'done' }),
    }));
  });

  it('clears a check-in with query params', async () => {
    const fetchMock = vi.fn(async () => Response.json({ ok: true }));
    vi.stubGlobal('fetch', fetchMock);
    await api.checkins.clear('g1', '2026-W49');
    expect(fetchMock).toHaveBeenCalledWith('/api/checkins?goalId=g1&periodKey=2026-W49', expect.objectContaining({ method: 'DELETE' }));
  });

  it('maps error payloads to ApiError with field details', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => Response.json(
      { error: 'Invalid input', details: [{ path: 'email', message: 'Invalid email address' }] },
      { status: 400 },
    )));
    const error = await api.auth.login({ email: 'x', password: 'y' }).catch((cause: unknown) => cause);
    expect(error).toBeInstanceOf(ApiError);
    expect((error as ApiError).status).toBe(400);
    expect((error as ApiError).fieldError('email')).toBe('Invalid email address');
    expect(errorMessage(error)).toBe('email: Invalid email address');
  });

  it('reports network failures as status 0', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => {
      throw new TypeError('Failed to fetch');
    }));
    await expect(api.auth.me()).rejects.toMatchObject({ status: 0 });
  });
});

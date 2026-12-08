import { describe, expect, it } from 'vitest';
import {
  createReminderSchema, dueReminders, isTimeZone, reminderOccursOn, updatePreferencesSchema, updateReminderSchema,
  zonedDateKey, zonedInstant,
} from '../index';
import type { EmailReminderState } from '../index';

const KATHMANDU = 'Asia/Kathmandu'; // UTC+05:45, no daylight saving
const NEW_YORK = 'America/New_York';

type Fixture = EmailReminderState & { id: string };

function reminder(overrides: Partial<Fixture> = {}): Fixture {
  return {
    id: 'r', timeOfDay: '07:00', daysOfWeek: [], dateKey: null,
    email: true, enabled: true, lastEmailedAt: null, createdAt: new Date('2026-01-01T00:00:00Z'),
    ...overrides,
  };
}

const at = (iso: string) => new Date(iso);
const dueIds = (reminders: Fixture[], now: string, zone = KATHMANDU) =>
  dueReminders(reminders, at(now), zone).map((due) => due.reminder.id);

describe('zonedInstant', () => {
  it('maps a wall-clock time to its UTC instant', () => {
    expect(zonedInstant('2026-12-07', '07:00', KATHMANDU).toISOString()).toBe('2026-12-07T01:15:00.000Z');
    expect(zonedInstant('2026-12-07', '00:00', 'UTC').toISOString()).toBe('2026-12-07T00:00:00.000Z');
    expect(zonedInstant('2026-07-01', '09:00', NEW_YORK).toISOString()).toBe('2026-07-01T13:00:00.000Z');
    expect(zonedInstant('2026-01-01', '09:00', NEW_YORK).toISOString()).toBe('2026-01-01T14:00:00.000Z');
  });

  it('moves a time the clock skips later by the gap', () => {
    // 2026-03-08: New York jumps from 02:00 EST to 03:00 EDT.
    expect(zonedInstant('2026-03-08', '02:30', NEW_YORK).toISOString()).toBe('2026-03-08T07:30:00.000Z');
  });

  it('takes the first of a time the clock shows twice', () => {
    // 2026-11-01: New York falls back from 02:00 EDT to 01:00 EST.
    expect(zonedInstant('2026-11-01', '01:30', NEW_YORK).toISOString()).toBe('2026-11-01T05:30:00.000Z');
  });

  it('reads the local date on either side of UTC midnight', () => {
    expect(zonedDateKey(at('2026-12-06T18:30:00Z'), KATHMANDU)).toBe('2026-12-07');
    expect(zonedDateKey(at('2026-12-07T03:00:00Z'), NEW_YORK)).toBe('2026-12-06');
  });
});

describe('isTimeZone', () => {
  it('accepts IANA zones and their aliases', () => {
    for (const zone of [KATHMANDU, 'Asia/Calcutta', 'America/Argentina/Buenos_Aires', 'UTC', 'Etc/GMT+5']) {
      expect(isTimeZone(zone)).toBe(true);
    }
  });

  it('refuses offsets, made-up zones and junk', () => {
    for (const zone of ['', '+05:45', 'Mars/Olympus', 'Asia/Kathmandu; drop table', 'x'.repeat(80)]) {
      expect(isTimeZone(zone)).toBe(false);
    }
  });
});

describe('reminderOccursOn', () => {
  it('repeats on its weekdays, or every day when none are set', () => {
    expect(reminderOccursOn({ daysOfWeek: [], dateKey: null }, '2026-12-07')).toBe(true);
    expect(reminderOccursOn({ daysOfWeek: [1], dateKey: null }, '2026-12-07')).toBe(true); // Monday
    expect(reminderOccursOn({ daysOfWeek: [0, 6] }, '2026-12-07')).toBe(false);
  });

  it('fires a one-off only on its date', () => {
    expect(reminderOccursOn({ daysOfWeek: [], dateKey: '2026-12-07' }, '2026-12-07')).toBe(true);
    expect(reminderOccursOn({ daysOfWeek: [], dateKey: '2026-12-07' }, '2026-12-08')).toBe(false);
  });
});

describe('dueReminders: repeating', () => {
  // 07:00 in Kathmandu on 2026-12-07 (a Monday) is 01:15 UTC.
  it('is due once local time reaches its time', () => {
    expect(dueIds([reminder()], '2026-12-07T01:14:00Z')).toEqual([]);
    expect(dueIds([reminder()], '2026-12-07T01:15:00Z')).toEqual(['r']);
    expect(dueReminders([reminder()], at('2026-12-07T01:20:00Z'), KATHMANDU)[0].dueAt.toISOString())
      .toBe('2026-12-07T01:15:00.000Z');
  });

  it('judges the time in the user’s zone, not the server’s', () => {
    // 01:15 UTC is 07:00 in Kathmandu but 20:15 the day before in New York.
    expect(dueIds([reminder()], '2026-12-07T01:15:00Z', NEW_YORK)).toEqual([]);
    expect(dueIds([reminder()], '2026-12-07T12:00:00Z', NEW_YORK)).toEqual(['r']);
  });

  it('only fires on its weekdays', () => {
    expect(dueIds([reminder({ daysOfWeek: [1, 3] })], '2026-12-07T02:00:00Z')).toEqual(['r']);
    expect(dueIds([reminder({ daysOfWeek: [2, 3] })], '2026-12-07T02:00:00Z')).toEqual([]);
    // Monday 01:00 UTC is still Sunday 20:00 in New York.
    expect(dueIds([reminder({ timeOfDay: '19:00', daysOfWeek: [0] })], '2026-12-07T01:00:00Z', NEW_YORK)).toEqual(['r']);
  });

  it('skips one already emailed for today, and sends again the next day', () => {
    const sent = reminder({ lastEmailedAt: at('2026-12-07T01:16:00Z') });
    expect(dueIds([sent], '2026-12-07T05:00:00Z')).toEqual([]);
    expect(dueIds([sent], '2026-12-08T01:20:00Z')).toEqual(['r']);
  });

  it('sends again the same day when the time moves past the last email', () => {
    const moved = reminder({ timeOfDay: '20:00', lastEmailedAt: at('2026-12-07T01:16:00Z') });
    expect(dueIds([moved], '2026-12-07T14:20:00Z')).toEqual(['r']);
  });

  it('still sends a late run inside six hours and skips one past it', () => {
    expect(dueIds([reminder()], '2026-12-07T07:15:00Z')).toEqual(['r']);
    expect(dueIds([reminder()], '2026-12-07T07:16:00Z')).toEqual([]);
    expect(dueIds([reminder()], '2026-12-07T17:15:00Z')).toEqual([]);
  });

  it('catches a reminder near midnight on the run after midnight', () => {
    // 23:58 Kathmandu on Monday is 18:13 UTC; the next run lands at 00:05 Tuesday.
    const late = reminder({ timeOfDay: '23:58', daysOfWeek: [1] });
    expect(dueIds([late], '2026-12-07T18:20:00Z')).toEqual(['r']);
    expect(dueReminders([late], at('2026-12-07T18:20:00Z'), KATHMANDU)[0].dueAt.toISOString())
      .toBe('2026-12-07T18:13:00.000Z');
    expect(dueIds([{ ...late, lastEmailedAt: at('2026-12-07T18:20:00Z') }], '2026-12-07T18:25:00Z')).toEqual([]);
  });

  it('does not fire for a time that passed before the reminder was created', () => {
    expect(dueIds([reminder({ createdAt: at('2026-12-07T02:00:00Z') })], '2026-12-07T02:05:00Z')).toEqual([]);
    expect(dueIds([reminder({ createdAt: at('2026-12-07T02:00:00Z') })], '2026-12-08T01:20:00Z')).toEqual(['r']);
  });

  it('ignores reminders that are off or not emailed', () => {
    expect(dueIds([reminder({ enabled: false }), reminder({ id: 'x', email: false })], '2026-12-07T02:00:00Z')).toEqual([]);
  });

  it('fires once on the spring-forward day for a time the clock skips', () => {
    const skipped = reminder({ timeOfDay: '02:30' });
    expect(dueIds([skipped], '2026-03-08T07:00:00Z', NEW_YORK)).toEqual([]); // 03:00 EDT
    expect(dueIds([skipped], '2026-03-08T07:30:00Z', NEW_YORK)).toEqual(['r']); // 03:30 EDT
  });

  it('fires once on the fall-back day for a time the clock shows twice', () => {
    const twice = reminder({ timeOfDay: '01:30' });
    expect(dueIds([twice], '2026-11-01T05:30:00Z', NEW_YORK)).toEqual(['r']); // first 01:30 (EDT)
    const sent = { ...twice, lastEmailedAt: at('2026-11-01T05:31:00Z') };
    expect(dueIds([sent], '2026-11-01T06:30:00Z', NEW_YORK)).toEqual([]); // second 01:30 (EST)
  });

  it('keeps the wall-clock time across a DST change', () => {
    const nine = reminder({ timeOfDay: '09:00', lastEmailedAt: at('2026-03-07T14:00:00Z') });
    expect(dueIds([nine], '2026-03-08T13:00:00Z', NEW_YORK)).toEqual(['r']); // 09:00 EDT
  });
});

describe('dueReminders: one-off', () => {
  const once = (overrides: Partial<Fixture> = {}) => reminder({ dateKey: '2026-12-07', timeOfDay: '15:00', ...overrides });
  // 15:00 Kathmandu on 2026-12-07 is 09:15 UTC.

  it('fires on its date once its time arrives', () => {
    expect(dueIds([once()], '2026-12-07T09:14:00Z')).toEqual([]);
    expect(dueIds([once()], '2026-12-07T09:15:00Z')).toEqual(['r']);
  });

  it('does not fire on another date, even on a matching weekday', () => {
    expect(dueIds([once({ daysOfWeek: [1] })], '2026-12-14T09:20:00Z')).toEqual([]);
    expect(dueIds([once()], '2026-12-06T09:20:00Z')).toEqual([]);
  });

  it('catches up within a day and gives up after', () => {
    expect(dueIds([once()], '2026-12-08T09:15:00Z')).toEqual(['r']);
    expect(dueIds([once()], '2026-12-08T09:16:00Z')).toEqual([]);
  });

  it('never fires twice', () => {
    expect(dueIds([once({ lastEmailedAt: at('2026-12-07T09:16:00Z') })], '2026-12-07T10:00:00Z')).toEqual([]);
  });

  it('fires again when moved to a later date after sending', () => {
    const moved = once({ dateKey: '2026-12-09', lastEmailedAt: at('2026-12-07T09:16:00Z') });
    expect(dueIds([moved], '2026-12-09T09:20:00Z')).toEqual(['r']);
  });
});

describe('reminder and preference schemas', () => {
  const base = { title: 'Stretch', timeOfDay: '07:00' };

  it('defaults email off and repeats when no date is given', () => {
    const parsed = createReminderSchema.parse(base);
    expect(parsed.email).toBe(false);
    expect(parsed.dateKey).toBeUndefined();
  });

  it('accepts a one-off date and email', () => {
    expect(createReminderSchema.parse({ ...base, email: true, dateKey: '2026-12-24' })).toMatchObject({ email: true, dateKey: '2026-12-24' });
    expect(updateReminderSchema.parse({ dateKey: null })).toEqual({ dateKey: null });
    expect(updateReminderSchema.parse({ email: true })).toEqual({ email: true });
  });

  it('refuses a malformed date', () => {
    expect(createReminderSchema.safeParse({ ...base, dateKey: '2026-13-01' }).success).toBe(false);
    expect(createReminderSchema.safeParse({ ...base, dateKey: '24/12/2026' }).success).toBe(false);
  });

  it('accepts a time zone and refuses junk', () => {
    expect(updatePreferencesSchema.parse({ timeZone: KATHMANDU })).toEqual({ timeZone: KATHMANDU });
    expect(updatePreferencesSchema.safeParse({ timeZone: 'Nowhere/Land' }).success).toBe(false);
    expect(updatePreferencesSchema.safeParse({ timeZone: '' }).success).toBe(false);
  });
});

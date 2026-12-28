import { describe, expect, it } from 'vitest';
import {
  rankSteps, stepBoardDays, stepBoardDaysSchema, stepBoardTop, stepBoardWeeks, STEP_BOARD_LIMITS,
} from '../social/step-board';
import type { StepBoardRow } from '../social/step-board';

const person = (id: string, name = id) => ({
  id, name, username: id, avatarUrl: null, bio: null, publicKey: null, keyVersion: 0,
});

describe('stepBoardWeeks', () => {
  it('runs from Monday to Sunday, across a new year', () => {
    const expected = {
      thisWeek: { monday: '2026-12-28', sunday: '2027-01-03' },
      lastWeek: { monday: '2026-12-21', sunday: '2026-12-27' },
    };
    expect(stepBoardWeeks('2026-12-28')).toEqual(expected);
    expect(stepBoardWeeks('2027-01-03')).toEqual(expected);
    expect(stepBoardWeeks('2027-01-04').lastWeek).toEqual(expected.thisWeek);
  });
});

describe('stepBoardDays', () => {
  it('keeps this week and last week, and never a later day', () => {
    const counted = { '2026-12-20': 1, '2026-12-21': 2, '2026-12-27': 3, '2026-12-30': 4, '2026-12-31': 5 };
    expect(stepBoardDays(counted, '2026-12-30')).toEqual({ '2026-12-21': 2, '2026-12-27': 3, '2026-12-30': 4 });
  });

  it('leaves out what was not counted instead of sending 0', () => {
    expect(stepBoardDays({ '2026-12-28': 0, '2026-12-29': Number.NaN, '2026-12-30': -4 }, '2026-12-30')).toEqual({});
  });

  it('is always accepted by the server', () => {
    const counted = Object.fromEntries(Array.from({ length: 28 }, (_, i) => [`2026-12-${String(i + 1).padStart(2, '0')}`, 250_000.7]));
    const days = stepBoardDays(counted, '2026-12-27');
    expect(Object.keys(days)).toHaveLength(STEP_BOARD_LIMITS.days);
    expect(stepBoardDaysSchema.parse({ days }).days['2026-12-27']).toBe(STEP_BOARD_LIMITS.daySteps);
  });
});

describe('stepBoardDaysSchema', () => {
  const accepts = (days: unknown, extra = {}) => stepBoardDaysSchema.safeParse({ days, ...extra }).success;

  it('bounds the days and the steps', () => {
    expect(accepts({ '2026-12-28': 0, '2026-12-29': 100_000 })).toBe(true);
    for (const steps of [-1, 1.5, 100_001, '5', null]) expect(accepts({ '2026-12-28': steps })).toBe(false);
    for (const day of ['2026-02-30', '28.12.2026', '2026-12-28T10:00']) expect(accepts({ [day]: 5 })).toBe(false);
    expect(accepts({})).toBe(false);
    expect(accepts(Object.fromEntries(Array.from({ length: 15 }, (_, i) => [`2026-12-${i + 10}`, 1])))).toBe(false);
  });

  it('takes nothing but steps', () => {
    expect(accepts({ '2026-12-28': 5 }, { distanceM: 10 })).toBe(false);
  });
});

describe('rankSteps', () => {
  it('shares a rank between equal steps and skips the next', () => {
    const ranked = rankSteps([
      { person: person('d', 'Dee'), steps: 0 }, { person: person('b', 'Bo'), steps: 500 },
      { person: person('a', 'Ana'), steps: 500 }, { person: person('c', 'Cy'), steps: 900 },
    ]);
    expect(ranked.map(({ person: { name }, rank }) => [name, rank])).toEqual([['Cy', 1], ['Ana', 2], ['Bo', 2], ['Dee', 4]]);
  });

  it('puts the same name in the same order every time', () => {
    const [a, b] = [{ person: person('a', 'Sam'), steps: 1 }, { person: person('b', 'Sam'), steps: 1 }];
    expect(rankSteps([b, a])).toEqual(rankSteps([a, b]));
  });
});

describe('stepBoardTop', () => {
  const rows: StepBoardRow[] = ['a', 'b', 'c', 'd', 'e'].map((id, i) => ({ person: person(id), steps: 50 - i, rank: i + 1 }));

  it('shows the first three and the reader, once', () => {
    const ids = (myId: string) => stepBoardTop(rows, myId).map((row) => row.person.id);
    expect(ids('b')).toEqual(['a', 'b', 'c']);
    expect(ids('e')).toEqual(['a', 'b', 'c', 'e']);
    expect(ids('nobody')).toEqual(['a', 'b', 'c']);
  });
});

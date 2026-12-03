import assert from 'node:assert/strict';
import { describe, test } from 'node:test';

import {
  MAX_SPLIT_LABEL,
  SCHEDULE_TEMPLATES,
  WEEK_ORDER,
  emptySchedule,
  matchTemplate,
  normalizeSchedule,
  parseSchedule,
  todaySplit,
  weekdayOf,
} from '../workoutSchedule.ts';

const ppl = SCHEDULE_TEMPLATES.find((template) => template.id === 'ppl')!.days;

describe('today split', () => {
  test('reads the day of the week from the date key', () => {
    // 2026-12-03 is a Thursday; 2026-12-06 a Sunday; 2026-12-07 a Monday.
    assert.equal(weekdayOf('2026-12-03'), 4);
    assert.equal(weekdayOf('2026-12-06'), 0);
    assert.equal(weekdayOf('2026-12-07'), 1);
  });

  test('names the scheduled workout for training days', () => {
    assert.deepEqual(todaySplit(ppl, '2026-12-07'), { weekday: 1, label: 'Push', isRest: false });
    assert.deepEqual(todaySplit(ppl, '2026-12-03'), { weekday: 4, label: 'Push', isRest: false });
    assert.deepEqual(todaySplit(ppl, '2026-12-05'), { weekday: 6, label: 'Legs', isRest: false });
  });

  test('reports rest days', () => {
    assert.deepEqual(todaySplit(ppl, '2026-12-06'), { weekday: 0, label: 'Rest day', isRest: true });
  });

  test('a training day left unnamed still reads as a workout', () => {
    const schedule = emptySchedule();
    schedule[4] = { label: '   ' };
    assert.deepEqual(todaySplit(schedule, '2026-12-03'), { weekday: 4, label: 'Workout', isRest: false });
  });

  test('a rest day keeps its name for when rest is toggled off', () => {
    const schedule = emptySchedule();
    schedule[4] = { label: 'Cardio', isRest: true };
    assert.equal(todaySplit(schedule, '2026-12-03').isRest, true);
    schedule[4] = { label: 'Cardio' };
    assert.equal(todaySplit(schedule, '2026-12-03').label, 'Cardio');
  });
});

describe('templates', () => {
  test('every template covers seven days with at least one rest day', () => {
    for (const template of SCHEDULE_TEMPLATES) {
      assert.equal(template.days.length, 7, template.id);
      assert.ok(template.days.some((day) => day.isRest), template.id);
    }
  });

  test('a schedule matches the template it came from until edited', () => {
    for (const template of SCHEDULE_TEMPLATES) {
      assert.equal(matchTemplate(template.days), template.id);
    }
    const edited = [...ppl];
    edited[1] = { label: 'Chest & Triceps' };
    assert.equal(matchTemplate(edited), null);
  });

  test('a rest day with a remembered name still matches', () => {
    const schedule = [...ppl];
    schedule[0] = { label: 'Cardio', isRest: true };
    assert.equal(matchTemplate(schedule), 'ppl');
  });

  test('the week strip runs Monday to Sunday', () => {
    assert.deepEqual([...WEEK_ORDER], [1, 2, 3, 4, 5, 6, 0]);
  });
});

describe('stored schedule', () => {
  test('round-trips through JSON', () => {
    assert.deepEqual(parseSchedule(JSON.parse(JSON.stringify(ppl))), ppl);
  });

  test('rejects anything that is not seven valid days', () => {
    for (const raw of [null, 'Push', {}, [], ppl.slice(0, 6), [...ppl.slice(0, 6), { label: 3 }], [...ppl.slice(0, 6), null]]) {
      assert.equal(parseSchedule(raw), null, JSON.stringify(raw));
    }
  });

  test('trims and caps typed names', () => {
    const schedule = emptySchedule();
    schedule[2] = { label: '  Legs  ' };
    schedule[3] = { label: 'x'.repeat(MAX_SPLIT_LABEL + 10) };
    const stored = normalizeSchedule(schedule);
    assert.equal(stored[2].label, 'Legs');
    assert.equal(stored[3].label.length, MAX_SPLIT_LABEL);
  });
});

import './socialImports.ts';

import assert from 'node:assert/strict';
import { test } from 'node:test';

const { SPLIT_COLORS, dayWord, nextTraining, splitColors, weekForecast, weekView, withThisWeek } = await import('../gymView.ts');
const { SCHEDULE_TEMPLATES } = await import('../workoutSchedule.ts');

const template = (id: string) => SCHEDULE_TEMPLATES.find((one) => one.id === id)!.days;
const PPL = template('ppl');
/** A Friday: pull. */
const TODAY = '2027-01-01';
const trained = (dateKey: string, title: string, totalVolumeKg = 1000, variationId: string | null = null) => ({ dateKey, title, totalVolumeKg, workingSetsCount: 9, variationId });
const PULL_B = { id: 'b', split: 'Pull', name: 'Pull B', exercises: [], isDefault: false, position: 1 };

test('splits take their colors in the order the week names them, whatever their case', () => {
  assert.deepEqual([...splitColors(PPL)], [['push', SPLIT_COLORS[0]], ['pull', SPLIT_COLORS[1]], ['legs', SPLIT_COLORS[2]]]);
  assert.equal(splitColors(template('five-day')).size, 5);
  const seven = ['G', 'A', 'B', 'C', 'D', 'E', 'F'].map((label) => ({ label }));
  assert.equal(splitColors(seven).get('f'), SPLIT_COLORS[0]);
});

test('the week starts on Monday and shows what was trained', () => {
  const week = weekView(PPL, [trained('2026-12-28', 'Push'), trained('2026-12-29', 'Whatever', 900, 'b'), trained('2026-12-31', 'Push')], TODAY, false, [PULL_B]);
  assert.deepEqual(week.map((day) => `${day.dateKey.slice(8)} ${day.name} ${day.state}`), [
    '28 Push trained', '29 Pull trained', '30 Legs open', '31 Push trained', '01 Pull open', '02 Legs open', '03 Rest rest',
  ]);
  assert.deepEqual(week.filter((day) => day.isToday).map((day) => day.dateKey), [TODAY]);
  assert.equal(week[1].color, SPLIT_COLORS[1]);
});

test('today is bright only once it is done, and another workout keeps its own name', () => {
  const workouts = [trained(TODAY, 'Pull'), trained('2026-12-30', 'Arms'), trained('2026-12-28', '  ')];
  assert.equal(weekView(PPL, workouts, TODAY, false)[4].state, 'open');
  const week = weekView(PPL, workouts, TODAY, true);
  assert.equal(week[4].state, 'trained');
  assert.deepEqual([week[2].name, week[2].color, week[0].name], ['Arms', null, 'Workout']);
});

test('of two workouts on a day the planned one gives the color', () => {
  assert.equal(weekView(PPL, [trained('2026-12-28', 'Arms'), trained('2026-12-28', 'push')], TODAY, false)[0].name, 'push');
});

test('days by name', () => {
  const word = (dateKey: string) => dayWord(dateKey, TODAY, () => 'Dec 3');
  assert.deepEqual(['2027-01-01', '2026-12-31', '2026-12-29', '2026-12-26', '2026-12-25'].map(word), ['today', 'yesterday', 'on Tuesday', 'on Saturday', 'on Dec 3']);
});

test('what comes after a rest day', () => {
  assert.equal(nextTraining(template('upper-lower'), '2026-12-30'), 'Next: Upper, tomorrow');
  assert.equal(nextTraining(template('full-body'), TODAY), 'Next: Full Body, Monday');
  assert.equal(nextTraining(PPL.map(() => ({ label: '', isRest: true })), TODAY), null);
});

const WEEKS = [
  { weekKey: '2026-W52', weekStartDateKey: '2026-12-21', totalVolumeKg: 9000, sessionCount: 5, totalSets: 50 },
  { weekKey: '2026-W53', weekStartDateKey: '2026-12-28', totalVolumeKg: 10, sessionCount: 1, totalSets: 1 },
];

test('the week that runs is counted from the phone when the list holds all of it', () => {
  const workouts = [trained(TODAY, 'Pull', 400), trained('2026-12-28', 'Push', 1100), trained('2026-12-27', 'Legs', 700)];
  assert.deepEqual(withThisWeek(WEEKS, workouts, 3).at(-1), { ...WEEKS[1], totalVolumeKg: 1500, sessionCount: 2, totalSets: 18 });
  assert.equal(withThisWeek(WEEKS, workouts.slice(0, 2), 2).at(-1)?.totalVolumeKg, 10);
  assert.equal(withThisWeek(WEEKS, [], 50).at(-1)?.totalVolumeKg, 0);
  assert.deepEqual(withThisWeek([], workouts, 50), []);
});

test('the forecast adds what each split ahead came to last time', () => {
  const before = [trained('2026-12-29', 'Pull', 1800), trained('2026-12-30', 'Legs', 4300), trained('2026-12-23', 'Legs', 4000)];
  assert.equal(weekForecast(PPL, before, TODAY, 6100, false), 6100 + 1800 + 4300);
  assert.equal(weekForecast(PPL, [trained(TODAY, 'Pull', 500), ...before], TODAY, 6600, false), 6600 + 1300 + 4300);
  assert.equal(weekForecast(PPL, [trained(TODAY, 'Pull', 2500), ...before], TODAY, 8600, true), 8600 + 4300);
});

test('no forecast without a day ahead or without anything to go by', () => {
  assert.equal(weekForecast(PPL, [trained('2026-12-30', 'Legs', 4300)], '2027-01-03', 8000, false), null);
  assert.equal(weekForecast(PPL, [], TODAY, 0, false), null);
});

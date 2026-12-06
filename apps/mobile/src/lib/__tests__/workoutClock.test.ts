import assert from 'node:assert/strict';
import { describe, test } from 'node:test';

import type { DraftBlock, DraftSet, WorkoutDraft } from '../../features/gym/draft.ts';
import {
  IDLE_CLOCK,
  formatClock,
  liveState,
  nextSet,
  nextText,
  parseRestSeconds,
  restLeft,
  savedDuration,
  stepClock,
} from '../../features/gym/workoutClock.ts';
import type { WorkoutClock } from '../../features/gym/workoutClock.ts';

const T0 = Date.UTC(2026, 11, 6, 18, 0, 0);
const REST = 90_000;
const kgText = (kg: number) => String(kg);

function set(key: string, extra: Partial<DraftSet> = {}): DraftSet {
  return { key, weight: '', reps: '', rpe: '', warmup: false, done: false, ...extra };
}

function block(key: string, name: string, sets: DraftSet[], exerciseId = key): DraftBlock {
  return { key, exerciseId, name, muscleGroup: 'chest', equipment: 'barbell', sets };
}

function draft(blocks: DraftBlock[], extra: Partial<WorkoutDraft> = {}): WorkoutDraft {
  return { title: 'Push', dateKey: '2026-12-06', duration: '', notes: '', unit: 'kg', blocks, clock: IDLE_CLOCK, ...extra };
}

const tick = (clock: WorkoutClock, setKey: string, at: number) =>
  stepClock(clock, { type: 'setDone', setKey, at, restMs: REST });

describe('workout clock', () => {
  test('starts on the first ticked set and keeps that start through later sets', () => {
    const first = tick(IDLE_CLOCK, 'a', T0);
    const second = tick(first, 'b', T0 + 5 * 60_000);
    assert.equal(first.startedAt, T0);
    assert.equal(second.startedAt, T0);
  });

  test('a tick starts the rest countdown at the chosen length', () => {
    const clock = tick(IDLE_CLOCK, 'a', T0);
    assert.equal(restLeft(clock, T0), REST);
    assert.equal(restLeft(clock, T0 + 30_000), 60_000);
    assert.equal(restLeft(clock, T0 + REST + 1), 0);
  });

  test('ticking another set restarts the countdown from that moment', () => {
    const clock = tick(tick(IDLE_CLOCK, 'a', T0), 'b', T0 + 40_000);
    assert.equal(clock.rest?.setKey, 'b');
    assert.equal(restLeft(clock, T0 + 40_000), REST);
  });

  test('un-ticking the set that started the rest cancels it; other sets leave it running', () => {
    const resting = tick(IDLE_CLOCK, 'a', T0);
    assert.equal(restLeft(stepClock(resting, { type: 'setUndone', setKey: 'a' }), T0), 0);
    assert.equal(restLeft(stepClock(resting, { type: 'setUndone', setKey: 'other' }), T0), REST);
    assert.equal(stepClock(resting, { type: 'setUndone', setKey: 'a' }).startedAt, T0);
  });

  test('+15 s and −15 s move the end, and −15 s never goes past now', () => {
    const resting = tick(IDLE_CLOCK, 'a', T0);
    const longer = stepClock(resting, { type: 'adjust', byMs: 15_000, at: T0 + 10_000 });
    assert.equal(restLeft(longer, T0 + 10_000), 95_000);
    assert.equal(longer.rest?.totalMs, 105_000);
    const almostDone = T0 + REST - 5_000;
    assert.equal(restLeft(stepClock(resting, { type: 'adjust', byMs: -15_000, at: almostDone }), almostDone), 0);
  });

  test('adjusting or skipping a rest that already ran out changes nothing', () => {
    const over = tick(IDLE_CLOCK, 'a', T0);
    const later = T0 + REST + 1_000;
    assert.deepEqual(stepClock(over, { type: 'adjust', byMs: 15_000, at: later }), over);
    assert.deepEqual(stepClock(over, { type: 'skip', at: later }), over);
  });

  test('skip ends the rest now', () => {
    const skipped = stepClock(tick(IDLE_CLOCK, 'a', T0), { type: 'skip', at: T0 + 20_000 });
    assert.equal(restLeft(skipped, T0 + 20_000), 0);
  });

  test('takes the notification’s +15 s or Skip for the same rest', () => {
    const resting = tick(IDLE_CLOCK, 'a', T0);
    const extended = stepClock(resting, { type: 'synced', rest: { setKey: 'a', endsAt: T0 + REST + 15_000 } });
    assert.equal(restLeft(extended, T0), REST + 15_000);
    const skipped = stepClock(resting, { type: 'synced', rest: { setKey: 'a', endsAt: T0 + 30_000 } });
    assert.equal(restLeft(skipped, T0 + 30_000), 0);
  });

  test('keeps a newer rest the notification has not seen yet', () => {
    const resting = tick(tick(IDLE_CLOCK, 'a', T0), 'b', T0 + 60_000);
    const stale = { setKey: 'a', endsAt: T0 + 1_000 };
    assert.deepEqual(stepClock(resting, { type: 'synced', rest: stale }), resting);
    assert.deepEqual(stepClock(resting, { type: 'synced', rest: null }), resting);
  });
});

describe('rest length', () => {
  test('accepts the presets and falls back to 90 s otherwise', () => {
    assert.equal(parseRestSeconds(120), 120);
    assert.equal(parseRestSeconds(45), 90);
    assert.equal(parseRestSeconds('120'), 90);
    assert.equal(parseRestSeconds(null), 90);
  });
});

describe('clock text', () => {
  test('shows minutes and seconds, adding hours from an hour', () => {
    assert.equal(formatClock(0), '0:00');
    assert.equal(formatClock(90_000), '1:30');
    assert.equal(formatClock(59_001), '1:00');
    assert.equal(formatClock(3_725_000), '1:02:05');
  });
});

describe('saved duration', () => {
  const started = stepClock(IDLE_CLOCK, { type: 'setDone', setKey: 'a', at: T0, restMs: REST });

  test('fills an empty field with the elapsed minutes', () => {
    assert.equal(savedDuration('', started, T0 + 47 * 60_000 + 20_000), '47');
    assert.equal(savedDuration('  ', started, T0 + 10_000), '1');
  });

  test('keeps a typed duration', () => {
    assert.equal(savedDuration('60', started, T0 + 47 * 60_000), '60');
  });

  test('stays empty without a clock, or when the clock ran past a day', () => {
    assert.equal(savedDuration('', IDLE_CLOCK, T0), '');
    assert.equal(savedDuration('', started, T0 + 25 * 3_600_000), '');
  });
});

describe('next set', () => {
  const bench = block('bench', 'Bench press', [
    set('b1', { warmup: true, weight: '40', reps: '10', done: true }),
    set('b2', { weight: '80', reps: '8', done: true }),
    set('b3'),
  ]);
  const fly = block('fly', 'Cable fly', [set('f1'), set('f2')]);
  const previous = { fly: { dateKey: '2026-12-01', sets: [{ weightKg: 20, reps: 12 }] } };

  test('is the next open set in the same exercise, numbered among working sets', () => {
    const next = nextSet(draft([bench, fly]), 'b2', {}, kgText);
    assert.deepEqual(next, { exercise: 'Bench press', label: 'set 2', weight: '80', reps: '8' });
    assert.equal(nextText(next, 'kg'), 'Next: Bench press · set 2 · 80 kg × 8');
  });

  test('moves on to the next exercise, using last session’s numbers', () => {
    const done = block('bench', 'Bench press', bench.sets.map((s) => ({ ...s, done: true })));
    const next = nextSet(draft([done, fly]), 'b3', previous, kgText);
    assert.equal(nextText(next, 'kg'), 'Next: Cable fly · set 1 · 20 kg × 12');
  });

  test('wraps back to a set skipped earlier', () => {
    const skippedFirst = block('fly', 'Cable fly', [set('f1'), set('f2', { weight: '20', reps: '12', done: true })]);
    assert.equal(nextSet(draft([skippedFirst]), 'f2', {}, kgText)?.label, 'set 1');
  });

  test('names a warm-up as one', () => {
    const warm = block('row', 'Row', [set('r1', { warmup: true, done: true }), set('r2', { warmup: true })]);
    assert.equal(nextSet(draft([warm]), 'r1', {}, kgText)?.label, 'warm-up');
  });

  test('leaves the load out when nothing is known, and says when every set is done', () => {
    assert.equal(nextText(nextSet(draft([block('dip', 'Dip', [set('d1')])]), 'x', {}, kgText), 'kg'), 'Next: Dip · set 1');
    const all = block('dip', 'Dip', [set('d1', { reps: '10', done: true })]);
    assert.equal(nextText(nextSet(draft([all]), 'd1', {}, kgText), 'kg'), 'All sets done');
  });
});

describe('live notification state', () => {
  const sets = block('bench', 'Bench press', [
    set('b1', { weight: '80', reps: '8', done: true }),
    set('b2', { weight: '80', reps: '8', done: true }),
    set('b3'),
  ]);
  const workout = draft([sets], { title: '  ' });
  const next = nextSet(workout, 'b2', {}, kgText);

  test('stays hidden until a set is ticked', () => {
    assert.equal(liveState(workout, IDLE_CLOCK, next, 'app://gym'), null);
  });

  test('shows the rest, what is next and the alert text while resting', () => {
    const clock = tick(IDLE_CLOCK, 'b2', T0);
    assert.deepEqual(liveState(workout, clock, next, 'app://gym'), {
      title: 'Workout',
      startedAt: T0,
      summary: '2 sets done',
      url: 'app://gym',
      rest: {
        setKey: 'b2',
        endsAt: T0 + REST,
        text: 'Next: Bench press · set 3 · 80 kg × 8',
        alertTitle: 'Rest over: Bench press set 3',
        alertText: '80 kg × 8',
      },
    });
  });

  test('has no rest once the rest is cancelled', () => {
    const clock = stepClock(tick(IDLE_CLOCK, 'b2', T0), { type: 'setUndone', setKey: 'b2' });
    assert.equal(liveState(workout, clock, next, 'app://gym')?.rest, null);
  });
});

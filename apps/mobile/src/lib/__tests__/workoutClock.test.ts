import assert from 'node:assert/strict';
import { describe, test } from 'node:test';

import type { DraftBlock, DraftSet, WorkoutDraft } from '../../features/gym/draft.ts';
import {
  IDLE_CLOCK,
  formatClock,
  liveLines,
  liveState,
  matchPrevious,
  nextSet,
  nextText,
  parseRestSeconds,
  restLeft,
  restStart,
  rowPlaceholder,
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

  test('a rest starts when its countdown began, through +15 s, −15 s and skip', () => {
    const resting = tick(IDLE_CLOCK, 'a', T0);
    assert.equal(restStart(resting.rest!), T0);
    const moved = stepClock(stepClock(resting, { type: 'adjust', byMs: 15_000, at: T0 + 5_000 }), {
      type: 'skip',
      at: T0 + 20_000,
    });
    assert.equal(restStart(moved.rest!), T0);
  });

  test('takes the notification’s +15 s or Stop for the same rest', () => {
    const resting = tick(IDLE_CLOCK, 'a', T0);
    const extended = stepClock(resting, {
      type: 'synced',
      rest: { setKey: 'a', startedAt: T0, endsAt: T0 + REST + 15_000 },
    });
    assert.equal(restLeft(extended, T0), REST + 15_000);
    const stopped = stepClock(resting, { type: 'synced', rest: { setKey: 'a', startedAt: T0, endsAt: T0 + 30_000 } });
    assert.equal(restLeft(stopped, T0 + 30_000), 0);
  });

  test('keeps a newer rest the notification has not seen yet', () => {
    const resting = tick(tick(IDLE_CLOCK, 'a', T0), 'b', T0 + 60_000);
    const stale = { setKey: 'a', startedAt: T0, endsAt: T0 + 1_000 };
    assert.deepEqual(stepClock(resting, { type: 'synced', rest: stale }), resting);
    assert.deepEqual(stepClock(resting, { type: 'synced', rest: null }), resting);
  });

  test('takes a rest the notification’s Rest button started after the app’s last one', () => {
    const over = tick(IDLE_CLOCK, 'a', T0);
    const at = T0 + 5 * 60_000;
    const fromNotification = { setKey: 'notification', startedAt: at, endsAt: at + 120_000 };
    const clock = stepClock(over, { type: 'synced', rest: fromNotification });
    assert.deepEqual(clock, { startedAt: T0, rest: { setKey: 'notification', endsAt: at + 120_000, totalMs: 120_000 } });
    assert.equal(restLeft(clock, at + 20_000), 100_000);
    // Ticking a set afterwards replaces it, and the notification’s copy no longer wins.
    const ticked = tick(clock, 'b', at + 30_000);
    assert.deepEqual(stepClock(ticked, { type: 'synced', rest: fromNotification }), ticked);
  });

  test('a rest from the notification before any set starts the workout clock', () => {
    const fromNotification = { setKey: 'notification', startedAt: T0, endsAt: T0 + REST };
    const clock = stepClock(IDLE_CLOCK, { type: 'synced', rest: fromNotification });
    assert.equal(clock.startedAt, T0);
    assert.equal(restLeft(clock, T0), REST);
  });

  test('takes Reset as a newer rest of the full length from the moment it was pressed', () => {
    const resting = tick(IDLE_CLOCK, 'a', T0);
    const at = T0 + 70_000;
    const reset = stepClock(resting, { type: 'synced', rest: { setKey: 'a', startedAt: at, endsAt: at + REST } });
    assert.equal(restLeft(reset, at), REST);
    assert.equal(reset.rest?.totalMs, REST);
    assert.equal(reset.startedAt, T0);
  });

  test('a later Stop of a rest from the notification matches it', () => {
    const at = T0 + 60_000;
    const started = stepClock(tick(IDLE_CLOCK, 'a', T0), {
      type: 'synced',
      rest: { setKey: 'notification', startedAt: at, endsAt: at + REST },
    });
    const stopped = stepClock(started, {
      type: 'synced',
      rest: { setKey: 'notification', startedAt: at, endsAt: at + 10_000 },
    });
    assert.equal(restLeft(stopped, at + 10_000), 0);
    assert.equal(restStart(stopped.rest!), at);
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
  test('matchPrevious pairs warm-up rows with prior warm-ups and rowPlaceholder falls back to the done set above', () => {
    const b = block('bench', 'Bench press', [
      set('w1', { warmup: true }),
      set('s1', { weight: '80', reps: '8', done: true }),
      set('s2'),
    ]);
    const prev = {
      bench: {
        dateKey: '2026-12-01',
        sets: [{ weightKg: 75, reps: 8 }],
        warmups: [{ weightKg: 40, reps: 10 }],
      },
    };
    const matched = matchPrevious(b, prev);
    assert.deepEqual(matched[0].previous, { weightKg: 40, reps: 10 });
    assert.deepEqual(rowPlaceholder(matched, 0, kgText), { weight: '40', reps: '10' });
    // Set 2 has no historical match, so its placeholder matches what ticking will adopt from set 1.
    assert.equal(matched[2].previous, undefined);
    assert.deepEqual(rowPlaceholder(matched, 2, kgText), { weight: '80', reps: '8' });
  });

  const bench = block('bench', 'Bench press', [
    set('b1', { warmup: true, weight: '40', reps: '10', done: true }),
    set('b2', { weight: '80', reps: '8', done: true }),
    set('b3'),
  ]);
  const fly = block('fly', 'Cable fly', [set('f1'), set('f2')]);
  const previous = { fly: { dateKey: '2026-12-01', sets: [{ weightKg: 20, reps: 12 }] } };

  test('is the next open set in the same exercise, numbered among working sets', () => {
    const next = nextSet(draft([bench, fly]), 'b2', {}, kgText);
    assert.deepEqual(next, { blockKey: 'bench', exercise: 'Bench press', label: 'set 2', weight: '80', reps: '8' });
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

  test('stays hidden until the logger has an exercise', () => {
    assert.equal(liveState(draft([]), IDLE_CLOCK, null, 'app://gym', REST, true), null);
  });

  test('shows before the first tick, with no clock yet, so Rest is a tap away', () => {
    const state = liveState(workout, IDLE_CLOCK, nextSet(workout, '', {}, kgText), 'app://gym', REST, true);
    assert.equal(state?.startedAt, null);
    assert.equal(state?.rest, null);
    assert.equal(state?.restMs, REST);
    assert.equal(state?.next.text, 'Next: Bench press · set 3 · 80 kg × 8');
  });

  test('shows the rest, what is next, the exercises and the alert text while resting', () => {
    const clock = tick(IDLE_CLOCK, 'b2', T0);
    assert.deepEqual(liveState(workout, clock, next, 'app://gym', REST, true), {
      title: 'Workout',
      startedAt: T0,
      summary: '2 sets done',
      lines: ['▶ Bench press 2/3'],
      url: 'app://gym',
      restMs: REST,
      restSound: true,
      next: {
        text: 'Next: Bench press · set 3 · 80 kg × 8',
        alertTitle: 'Rest over: Bench press set 3',
        alertText: '80 kg × 8',
      },
      rest: { setKey: 'b2', startedAt: T0, endsAt: T0 + REST },
    });
  });

  test('sends a rest’s start unchanged after +15 s, so the notification matches it', () => {
    const clock = stepClock(tick(IDLE_CLOCK, 'b2', T0), { type: 'adjust', byMs: 15_000, at: T0 + 1_000 });
    assert.deepEqual(liveState(workout, clock, next, 'app://gym', REST, true)?.rest, {
      setKey: 'b2',
      startedAt: T0,
      endsAt: T0 + REST + 15_000,
    });
  });

  test('has no rest once the rest is cancelled', () => {
    const clock = stepClock(tick(IDLE_CLOCK, 'b2', T0), { type: 'setUndone', setKey: 'b2' });
    assert.equal(liveState(workout, clock, next, 'app://gym', REST, true)?.rest, null);
  });

  test('tells the phone to stay quiet at the end of a rest when the chime is off', () => {
    const clock = tick(IDLE_CLOCK, 'b2', T0);
    assert.equal(liveState(workout, clock, next, 'app://gym', REST, false)?.restSound, false);
  });
});

describe('live exercise list', () => {
  const done = (key: string) => set(key, { weight: '50', reps: '10', done: true });

  test('lists each exercise in order with done and total sets, marking the next one', () => {
    const workout = draft([
      block('lat', 'Lat pulldown', [done('l1'), done('l2'), done('l3'), done('l4')]),
      block('row', 'Seated cable row', [done('r1'), set('r2'), set('r3')]),
      block('face', 'Face pull', [set('f1'), set('f2'), set('f3')]),
    ]);
    assert.deepEqual(liveLines(workout, nextSet(workout, 'r1', {}, kgText)?.blockKey ?? null), [
      '✓ Lat pulldown 4/4',
      '▶ Seated cable row 1/3',
      '\u2003 Face pull 0/3',
    ]);
  });

  test('marks nothing once every set is done', () => {
    const workout = draft([block('lat', 'Lat pulldown', [done('l1')])]);
    assert.deepEqual(liveLines(workout, nextSet(workout, 'l1', {}, kgText)?.blockKey ?? null), ['✓ Lat pulldown 1/1']);
  });

  test('folds a long list into seven lines around the current exercise and "+N more"', () => {
    const blocks = Array.from({ length: 12 }, (_, i) => block(`e${i}`, `Exercise ${i}`, [set(`s${i}`)]));
    const workout = draft(blocks);
    const top = liveLines(workout, 'e0');
    assert.equal(top.length, 8);
    assert.equal(top[0], '▶ Exercise 0 0/1');
    assert.equal(top[7], '+5 more');
    const late = liveLines(workout, 'e10');
    assert.ok(late.includes('▶ Exercise 10 0/1'));
    assert.equal(late[0], '\u2003 Exercise 5 0/1');
    assert.equal(late[7], '+5 more');
  });
});

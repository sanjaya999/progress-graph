import assert from 'node:assert/strict';
import { describe, test } from 'node:test';

import { createOutbox, deliver } from '../outbox.ts';
import type { OutboxClient, OutboxOp, OutboxOwner } from '../outbox.ts';

const ME: OutboxOwner = { userId: 'user-1', apiUrl: 'https://progress-graph.vercel.app' };

class Failure extends Error {
  status: number;
  constructor(status: number, message = `HTTP ${status}`) {
    super(message);
    this.status = status;
  }
}

/** Storage that outlives an outbox instance, like AsyncStorage across app restarts. */
function memoryStorage() {
  const storage = {
    value: null as string | null,
    failWrites: false,
    read: async () => storage.value,
    write: async (value: string) => {
      if (storage.failWrites) throw new Error('disk full');
      storage.value = value;
    },
    entries: (): Array<{ op: OutboxOp; blocked: unknown }> => (storage.value ? JSON.parse(storage.value).entries : []),
  };
  return storage;
}

/** A server that records what it accepted. `respond` decides each request's fate. */
function fakeServer() {
  const server = {
    received: [] as OutboxOp[],
    attempts: [] as OutboxOp[],
    respond: (_op: OutboxOp): number => 200,
    inFlight: 0,
    maxInFlight: 0,
    send: async (op: OutboxOp) => {
      server.attempts.push(op);
      server.inFlight++;
      server.maxInFlight = Math.max(server.maxInFlight, server.inFlight);
      await new Promise((resolve) => setTimeout(resolve, 1));
      server.inFlight--;
      const status = server.respond(op);
      if (status === 0) throw new Failure(0, 'offline');
      if (status >= 400) throw new Failure(status);
      server.received.push(op);
    },
  };
  return server;
}

function manualScheduler() {
  const tasks: Array<{ delayMs: number; task: () => void; cancelled: boolean }> = [];
  return {
    tasks,
    schedule: (delayMs: number, task: () => void) => {
      const entry = { delayMs, task, cancelled: false };
      tasks.push(entry);
      return () => {
        entry.cancelled = true;
      };
    },
    /** Runs the latest live retry, as the timer would. */
    fire() {
      const live = tasks.filter((entry) => !entry.cancelled).at(-1);
      assert.ok(live, 'a retry should be scheduled');
      live.cancelled = true;
      live.task();
    },
    live: () => tasks.filter((entry) => !entry.cancelled),
  };
}

function setup(storage = memoryStorage()) {
  const server = fakeServer();
  const scheduler = manualScheduler();
  const settled: OutboxOp[][] = [];
  const outbox = createOutbox({
    storage,
    send: server.send,
    schedule: scheduler.schedule,
    onSettled: (ops) => settled.push([...ops]),
  });
  return { outbox, server, scheduler, storage, settled };
}

const water = (id: string, dateKey = '2026-12-03', amountMl = 250): OutboxOp => ({
  kind: 'water.add',
  id,
  dateKey,
  amountMl,
});

describe('outbox delivery order', () => {
  test('sends queued ops strictly in tap order, one request at a time', async () => {
    const { outbox, server } = setup();
    await outbox.attach(ME);
    await outbox.enqueue(water('a'));
    await outbox.enqueue({ kind: 'note.save', dateKey: '2026-12-03', content: 'hi' });
    await outbox.enqueue(water('b'));
    await Promise.all([outbox.drain(), outbox.drain(), outbox.drain()]);

    assert.deepEqual(
      server.received.map((op) => (op.kind === 'water.add' ? op.id : op.kind)),
      ['a', 'note.save', 'b'],
    );
    assert.equal(server.maxInFlight, 1);
    assert.equal(server.attempts.length, 3, 'each op is sent once');
    assert.equal(outbox.getStatus().pending, 0);
  });

  test('a queue written before a restart is sent by the next app session', async () => {
    const storage = memoryStorage();
    const first = setup(storage);
    first.server.respond = () => 0;
    await first.outbox.attach(ME);
    await first.outbox.enqueue(water('kept', '2026-12-02'));
    await first.outbox.drain();
    assert.equal(first.server.received.length, 0);

    // Next day, new process, same storage.
    const second = setup(storage);
    await second.outbox.attach(ME);
    await second.outbox.drain();
    assert.deepEqual(second.server.received, [water('kept', '2026-12-02')]);
  });

  test('ops keep the date they were tapped on, however late they are sent', async () => {
    const { outbox, server, scheduler } = setup();
    server.respond = () => 0;
    await outbox.attach(ME);
    await outbox.enqueue({ kind: 'weight.save', dateKey: '2026-12-01', weightKg: 80 });
    await outbox.enqueue({ kind: 'checkin.upsert', goalId: 'g', periodKey: '2026-W48', status: 'done' });
    await outbox.drain();
    server.respond = () => 200;
    scheduler.fire();
    await outbox.drain();
    assert.deepEqual(server.received, [
      { kind: 'weight.save', dateKey: '2026-12-01', weightKg: 80 },
      { kind: 'checkin.upsert', goalId: 'g', periodKey: '2026-W48', status: 'done' },
    ]);
  });
});

describe('outbox unsent writes', () => {
  test('a tap counts as unsent from the moment it is enqueued until the server has it', async () => {
    const { outbox } = setup();
    await outbox.attach(ME);
    assert.equal(outbox.hasUnsentWrites(), false);
    const storing = outbox.enqueue(water('a'));
    // A reload started now must not trust server data that predates this tap.
    assert.equal(outbox.hasUnsentWrites(), true);
    assert.equal(outbox.getStatus().pending, 0, 'the op is not on disk yet');
    await storing;
    await outbox.drain();
    assert.equal(outbox.hasUnsentWrites(), false);
  });

  test('a tap that cannot be stored stops counting as unsent', async () => {
    const storage = memoryStorage();
    const { outbox } = setup(storage);
    await outbox.attach(ME);
    storage.failWrites = true;
    await assert.rejects(outbox.enqueue(water('a')));
    assert.equal(outbox.hasUnsentWrites(), false);
  });
});

describe('outbox coalescing', () => {
  test('only the latest check-in state per goal period is sent', async () => {
    const { outbox, server, scheduler } = setup();
    server.respond = () => 0;
    await outbox.attach(ME);
    await outbox.enqueue({ kind: 'checkin.upsert', goalId: 'g1', periodKey: '2026-12-03', status: 'done' });
    await outbox.enqueue({ kind: 'checkin.upsert', goalId: 'g2', periodKey: '2026-12-03', status: 'semi_done' });
    await outbox.enqueue({ kind: 'checkin.upsert', goalId: 'g1', periodKey: '2026-12-03', status: 'not_done' });
    await outbox.enqueue({ kind: 'checkin.delete', goalId: 'g1', periodKey: '2026-12-03' });
    await outbox.enqueue({ kind: 'checkin.upsert', goalId: 'g1', periodKey: '2026-12-02', status: 'done' });
    await outbox.drain();
    assert.equal(outbox.getStatus().pending, 3);

    server.respond = () => 200;
    scheduler.fire();
    await outbox.drain();
    assert.deepEqual(server.received, [
      { kind: 'checkin.upsert', goalId: 'g2', periodKey: '2026-12-03', status: 'semi_done' },
      { kind: 'checkin.delete', goalId: 'g1', periodKey: '2026-12-03' },
      { kind: 'checkin.upsert', goalId: 'g1', periodKey: '2026-12-02', status: 'done' },
    ]);
  });

  test('a delete followed by a new status sends the new status only', async () => {
    const { outbox, server, scheduler } = setup();
    server.respond = () => 0;
    await outbox.attach(ME);
    await outbox.enqueue({ kind: 'checkin.delete', goalId: 'g1', periodKey: 'p' });
    await outbox.enqueue({ kind: 'checkin.upsert', goalId: 'g1', periodKey: 'p', status: 'done', note: 'n' });
    await outbox.drain();
    server.respond = () => 200;
    scheduler.fire();
    await outbox.drain();
    assert.deepEqual(server.received, [{ kind: 'checkin.upsert', goalId: 'g1', periodKey: 'p', status: 'done', note: 'n' }]);
  });

  test('weight and note saves keep the last value per date', async () => {
    const { outbox, server, scheduler } = setup();
    server.respond = () => 0;
    await outbox.attach(ME);
    await outbox.enqueue({ kind: 'weight.save', dateKey: 'd1', weightKg: 80 });
    await outbox.enqueue({ kind: 'note.save', dateKey: 'd1', content: 'draft' });
    await outbox.enqueue({ kind: 'weight.save', dateKey: 'd2', weightKg: 79 });
    await outbox.enqueue({ kind: 'weight.save', dateKey: 'd1', weightKg: 81.5 });
    await outbox.enqueue({ kind: 'note.save', dateKey: 'd1', content: 'final' });
    await outbox.enqueue({ kind: 'note.save', dateKey: 'd1', content: 'thanks', field: 'gratitude' });
    await outbox.drain();
    server.respond = () => 200;
    scheduler.fire();
    await outbox.drain();
    assert.deepEqual(server.received, [
      { kind: 'weight.save', dateKey: 'd2', weightKg: 79 },
      { kind: 'weight.save', dateKey: 'd1', weightKg: 81.5 },
      { kind: 'note.save', dateKey: 'd1', content: 'final' },
      // Gratitude is its own entry: it never replaces the reflection for the same day.
      { kind: 'note.save', dateKey: 'd1', content: 'thanks', field: 'gratitude' },
    ]);
  });

  test('creates are never merged, even with identical contents', async () => {
    const { outbox, server, scheduler } = setup();
    server.respond = () => 0;
    await outbox.attach(ME);
    await outbox.enqueue(water('w1'));
    await outbox.enqueue(water('w2'));
    await outbox.drain();
    server.respond = () => 200;
    scheduler.fire();
    await outbox.drain();
    assert.deepEqual(server.received, [water('w1'), water('w2')]);
  });

  test('a newer tap replacing the op in flight is still sent afterwards', async () => {
    const { outbox, server } = setup();
    await outbox.attach(ME);
    const first = outbox.enqueue({ kind: 'note.save', dateKey: 'd', content: 'one' });
    await first;
    // The first save is now in flight; the edit lands while it is.
    await outbox.enqueue({ kind: 'note.save', dateKey: 'd', content: 'two' });
    await outbox.drain();
    assert.deepEqual(server.received.at(-1), { kind: 'note.save', dateKey: 'd', content: 'two' });
    assert.equal(outbox.getStatus().pending, 0);
  });
});

const undoWater = (id: string, dateKey = '2026-12-03', amountMl = 250): OutboxOp => ({
  kind: 'water.remove',
  id,
  dateKey,
  amountMl,
});

/** An outbox whose requests wait until the test lets each one through. */
function gatedSetup(storage = memoryStorage()) {
  const sent: OutboxOp[] = [];
  const waiting: Array<{ op: OutboxOp; release: (status: number) => void }> = [];
  let arrived: (() => void) | null = null;
  const outbox = createOutbox({
    storage,
    schedule: () => () => {},
    send: (op) =>
      new Promise<void>((resolve, reject) => {
        waiting.push({
          op,
          release: (status) => {
            if (status === 200) {
              sent.push(op);
              resolve();
            } else reject(new Failure(status));
          },
        });
        arrived?.();
      }),
  });
  /** Resolves with the next request once it is in flight. */
  const nextRequest = async () => {
    if (!waiting.length) await new Promise<void>((resolve) => (arrived = resolve));
    arrived = null;
    return waiting.shift()!;
  };
  return { outbox, sent, storage, nextRequest };
}

function workoutOp(kind: 'workout.create' | 'workout.update', reps: number[], extra: Partial<OutboxOp> = {}): OutboxOp {
  return {
    kind,
    id: 'w1',
    title: 'Pull A',
    dateKey: '2026-12-06',
    durationMin: reps.length * 10,
    notes: null,
    variationId: 'v-a',
    sets: reps.map((count, index) => ({
      id: `set-${kind}-${index}-${count}`,
      exerciseId: 'lat-pulldown',
      exerciseName: 'Lat pulldown',
      muscleGroup: 'back',
      equipment: 'machine_pull',
      setNumber: index + 1,
      weightKg: 50,
      reps: count,
      isWarmup: false,
    })),
    ...extra,
  } as OutboxOp;
}

const repsSent = (op: OutboxOp | undefined) => (op && 'sets' in op ? op.sets.map((set) => set.reps) : null);

describe('outbox continued workouts', () => {
  test('continuing a workout whose create never left the device creates it whole, once', async () => {
    const { outbox, sent, nextRequest } = gatedSetup();
    await outbox.attach(ME);
    await outbox.enqueue(water('first'));
    const first = await nextRequest();
    // The water add is in flight, so the create waits on the device while it is continued twice.
    await outbox.enqueue(workoutOp('workout.create', [10]));
    await outbox.enqueue(workoutOp('workout.update', [10, 8]));
    await outbox.enqueue(workoutOp('workout.update', [10, 8, 6]));
    assert.equal(outbox.getStatus().pending, 2);
    first.release(200);
    (await nextRequest()).release(200);
    await outbox.drain();
    assert.deepEqual(sent.map((op) => [op.kind, repsSent(op)]), [
      ['water.add', null],
      ['workout.create', [10, 8, 6]],
    ]);
    assert.equal(sent[1]?.kind === 'workout.create' && sent[1].durationMin, 30);
  });

  test('a create that may have reached the server is followed by one update with the latest sets', async () => {
    const { outbox, sent, nextRequest } = gatedSetup();
    await outbox.attach(ME);
    await outbox.enqueue(workoutOp('workout.create', [10]));
    const create = await nextRequest();
    // The create is in flight; two edits land while it is.
    await outbox.enqueue(workoutOp('workout.update', [10, 8]));
    await outbox.enqueue(workoutOp('workout.update', [10, 8, 6]));
    create.release(200);
    (await nextRequest()).release(200);
    await outbox.drain();
    assert.deepEqual(sent.map((op) => [op.kind, repsSent(op)]), [
      ['workout.create', [10]],
      ['workout.update', [10, 8, 6]],
    ]);
  });

  test('after a restart a queued create is not changed, since it may have been sent before', async () => {
    const storage = memoryStorage();
    const first = setup(storage);
    first.server.respond = () => 0;
    await first.outbox.attach(ME);
    await first.outbox.enqueue(workoutOp('workout.create', [10]));
    await first.outbox.drain();

    const second = setup(storage);
    second.server.respond = () => 0;
    await second.outbox.attach(ME);
    await second.outbox.drain();
    await second.outbox.enqueue(workoutOp('workout.update', [10, 8]));
    second.server.respond = () => 200;
    second.scheduler.fire();
    await second.outbox.drain();
    assert.deepEqual(second.server.received.map((op) => [op.kind, repsSent(op)]), [
      ['workout.create', [10]],
      ['workout.update', [10, 8]],
    ]);
  });

  test('deleting a workout whose create never left the device sends nothing', async () => {
    const { outbox, sent, nextRequest } = gatedSetup();
    await outbox.attach(ME);
    await outbox.enqueue(water('first'));
    const first = await nextRequest();
    // The water add is in flight, so the create is still on the device when it is deleted.
    await outbox.enqueue(workoutOp('workout.create', [10]));
    await outbox.enqueue(workoutOp('workout.update', [10, 8]));
    await outbox.enqueue({ kind: 'workout.delete', id: 'w1', title: 'Pull', dateKey: '2026-12-06' });
    assert.equal(outbox.getStatus().pending, 1);
    first.release(200);
    await outbox.drain();
    assert.deepEqual(sent.map((op) => op.kind), ['water.add']);
  });

  test('deleting a saved workout drops its queued update and sends only the delete', async () => {
    const { outbox, server, scheduler } = setup();
    server.respond = () => 0;
    await outbox.attach(ME);
    await outbox.enqueue(workoutOp('workout.update', [10, 8], { id: 'w9' }));
    await outbox.enqueue({ kind: 'workout.delete', id: 'w9', title: 'Pull', dateKey: '2026-12-06' });
    await outbox.drain();
    server.respond = () => 200;
    scheduler.fire();
    await outbox.drain();
    assert.deepEqual(server.received.map((op) => 'id' in op && [op.kind, op.id]), [['workout.delete', 'w9']]);
  });

  test('updates to different workouts stay apart', async () => {
    const { outbox, server, scheduler } = setup();
    server.respond = () => 0;
    await outbox.attach(ME);
    await outbox.enqueue(workoutOp('workout.update', [10], { id: 'w1' }));
    await outbox.enqueue(workoutOp('workout.update', [8], { id: 'w2' }));
    await outbox.enqueue(workoutOp('workout.create', [6], { id: 'w3' }));
    await outbox.enqueue(workoutOp('workout.update', [12], { id: 'w1' }));
    await outbox.drain();
    server.respond = () => 200;
    scheduler.fire();
    await outbox.drain();
    assert.deepEqual(server.received.map((op) => 'id' in op && [op.kind, op.id, repsSent(op)]), [
      ['workout.update', 'w2', [8]],
      ['workout.create', 'w3', [6]],
      ['workout.update', 'w1', [12]],
    ]);
  });
});

const addTask: OutboxOp = { kind: 'task.create', id: 't1', title: 'Call the bank', dateKey: '2026-12-07' };
const changeTask = (changes: Extract<OutboxOp, { kind: 'task.update' }>['changes'], id = 't1'): OutboxOp => ({
  kind: 'task.update',
  id,
  label: 'Call the bank',
  changes,
});
const deleteTask: OutboxOp = { kind: 'task.delete', id: 't1', label: 'Call the bank' };
const TICKED = '2026-12-07T10:00:00.000Z';

describe('outbox tasks', () => {
  test('a create queued before task details still sends after a restart', async () => {
    const storage = memoryStorage();
    const first = setup(storage);
    first.server.respond = () => 0;
    await first.outbox.attach(ME);
    await first.outbox.enqueue(addTask);
    await first.outbox.drain();

    const second = setup(storage);
    await second.outbox.attach(ME);
    await second.outbox.drain();
    assert.deepEqual(second.server.received, [addTask]);
  });

  test('a tick made offline survives a restart and is sent once', async () => {
    const storage = memoryStorage();
    const first = setup(storage);
    first.server.respond = () => 0;
    await first.outbox.attach(ME);
    await first.outbox.enqueue(changeTask({ doneAt: TICKED }));
    await first.outbox.drain();
    assert.equal(first.server.received.length, 0);

    const second = setup(storage);
    await second.outbox.attach(ME);
    await second.outbox.drain();
    assert.deepEqual(second.server.received, [changeTask({ doneAt: TICKED })]);
    assert.equal(second.outbox.getStatus().pending, 0);
  });

  test('a later change keeps the earlier unsent ones, and the newest value wins', async () => {
    const { outbox, server, scheduler } = setup();
    server.respond = () => 0;
    await outbox.attach(ME);
    await outbox.enqueue(changeTask({ title: 'Call the new bank', dateKey: '2026-12-08' }));
    await outbox.enqueue(changeTask({ doneAt: TICKED }));
    await outbox.enqueue(changeTask({ doneAt: null, dateKey: '2026-12-09' }));
    await outbox.enqueue(changeTask({ doneAt: TICKED }, 't2'));
    await outbox.drain();
    server.respond = () => 200;
    scheduler.fire();
    await outbox.drain();
    assert.deepEqual(server.received, [
      changeTask({ title: 'Call the new bank', dateKey: '2026-12-09', doneAt: null }),
      changeTask({ doneAt: TICKED }, 't2'),
    ]);
  });

  test('a change to a task that never left the device is created that way', async () => {
    const { outbox, sent, nextRequest } = gatedSetup();
    await outbox.attach(ME);
    await outbox.enqueue(water('first'));
    const first = await nextRequest();
    await outbox.enqueue(addTask);
    await outbox.enqueue(changeTask({ doneAt: TICKED }));
    first.release(200);
    (await nextRequest()).release(200);
    await outbox.drain();
    assert.deepEqual(sent.slice(1), [{ ...addTask, doneAt: TICKED }]);
  });

  test('deleting a task that never left the device sends nothing', async () => {
    const { outbox, sent, nextRequest } = gatedSetup();
    await outbox.attach(ME);
    await outbox.enqueue(water('first'));
    const first = await nextRequest();
    await outbox.enqueue(addTask);
    await outbox.enqueue(deleteTask);
    first.release(200);
    await outbox.drain();
    assert.deepEqual(sent.map((op) => op.kind), ['water.add']);
  });
});

describe('outbox food delete', () => {
  test('deleting a food log that was never sent cancels both: nothing reaches the server', async () => {
    const { outbox, server, storage } = setup();
    server.respond = () => 0;
    await outbox.attach(ME);
    const add: OutboxOp = {
      kind: 'nutrition.add',
      id: 'oats',
      dateKey: '2026-12-03',
      mealType: 'breakfast',
      name: 'Oats',
      calories: 300,
      protein: 10,
      carbs: 50,
      fat: 5,
    };
    await outbox.enqueue(water('first'));
    await outbox.enqueue(add);
    await outbox.enqueue({ kind: 'nutrition.remove', id: 'oats', dateKey: '2026-12-03', name: 'Oats' });
    server.respond = () => 200;
    await outbox.drain();
    assert.deepEqual(
      server.attempts.filter((op) => op.kind !== 'water.add'),
      [],
      'neither the add nor the delete is sent',
    );
    assert.deepEqual(
      storage.entries().map((entry) => entry.op.kind),
      outbox.getStatus().pending ? ['water.add'] : [],
    );
  });
});

describe('outbox water undo', () => {
  test('undoing an add that was never sent cancels both: nothing reaches the server', async () => {
    const { outbox, server, storage } = setup();
    server.respond = () => 0;
    await outbox.attach(ME);
    await outbox.enqueue(water('queued-a'));
    await outbox.enqueue(water('queued-b'));
    // Offline: the first add was attempted once; the second never left the device.
    await outbox.enqueue(undoWater('queued-b'));

    assert.deepEqual(
      storage.entries().map(({ op }) => op),
      [water('queued-a')],
    );
    assert.equal(outbox.getStatus().pending, 1);
    server.respond = () => 200;
    await outbox.drain();
    assert.deepEqual(server.received, [water('queued-a')]);
  });

  test('undo taps faster than the network cancel locally while online', async () => {
    const { outbox, sent, nextRequest } = gatedSetup();
    await outbox.attach(ME);
    await outbox.enqueue(water('first'));
    const first = await nextRequest();
    // `first` is in flight; `second` is still on the device when it is undone.
    await outbox.enqueue(water('second'));
    await outbox.enqueue(undoWater('second'));
    first.release(200);
    await outbox.drain();
    assert.deepEqual(sent, [water('first')]);
    assert.equal(outbox.getStatus().pending, 0);
  });

  test('undoing an add that is in flight sends the remove after it', async () => {
    const { outbox, sent, nextRequest } = gatedSetup();
    await outbox.attach(ME);
    await outbox.enqueue(water('racing'));
    const add = await nextRequest();
    await outbox.enqueue(undoWater('racing'));
    add.release(200);
    const remove = await nextRequest();
    assert.deepEqual(remove.op, undoWater('racing'));
    remove.release(200);
    await outbox.drain();
    assert.deepEqual(sent, [water('racing'), undoWater('racing')]);
  });

  test('an add that may have reached the server is replaced by a remove', async () => {
    const { outbox, server, storage } = setup();
    // The request went out but its answer was lost, so the server may have stored it.
    server.respond = () => 0;
    await outbox.attach(ME);
    await outbox.enqueue(water('maybe'));
    await outbox.drain();
    assert.equal(server.attempts.length, 1);

    await outbox.enqueue(undoWater('maybe'));
    assert.deepEqual(
      storage.entries().map(({ op }) => op),
      [undoWater('maybe')],
    );
    server.respond = () => 200;
    await outbox.drain();
    assert.deepEqual(server.received, [undoWater('maybe')]);
  });

  test('after a restart an old add is undone with a remove, since it may have been sent before', async () => {
    const storage = memoryStorage();
    const first = setup(storage);
    first.server.respond = () => 0;
    await first.outbox.attach(ME);
    await first.outbox.enqueue({ kind: 'note.save', dateKey: '2026-12-03', content: 'ahead' });
    await first.outbox.enqueue(water('old'));

    const second = setup(storage);
    second.server.respond = () => 0;
    await second.outbox.attach(ME);
    await second.outbox.drain();
    // The note stalls the queue, so this session never sent `old`, but it can't know the last one didn't.
    assert.equal(second.server.attempts.some((op) => op.kind === 'water.add'), false);
    await second.outbox.enqueue(undoWater('old'));
    assert.deepEqual(
      storage.entries().map(({ op }) => op.kind),
      ['note.save', 'water.remove'],
    );
  });

  test('undoing a blocked add drops it, so Retry can never bring it back', async () => {
    const { outbox, server, storage } = setup();
    server.respond = (op) => (op.kind === 'water.add' ? 422 : 404);
    await outbox.attach(ME);
    await outbox.enqueue(water('refused'));
    await outbox.drain();
    assert.equal(outbox.getStatus().blocked.length, 1);

    await outbox.enqueue(undoWater('refused'));
    assert.equal(outbox.getStatus().blocked.length, 0);
    assert.equal(
      storage.entries().some(({ op }) => op.kind === 'water.add'),
      false,
    );
  });

  test('a remove only cancels the add with the same id', async () => {
    const { outbox, server, storage } = setup();
    server.respond = () => 0;
    await outbox.attach(ME);
    await outbox.enqueue(water('keep'));
    await outbox.enqueue(undoWater('other'));
    assert.deepEqual(
      storage.entries().map(({ op }) => op),
      [water('keep'), undoWater('other')],
    );
  });
});

describe('outbox failures', () => {
  test('network errors keep the op and retry on a growing backoff', async () => {
    const { outbox, server, scheduler, storage } = setup();
    server.respond = () => 0;
    await outbox.attach(ME);
    await outbox.enqueue(water('w'));
    await outbox.drain();
    scheduler.fire();
    await outbox.drain();
    assert.equal(storage.entries().length, 1);
    const delays = scheduler.tasks.map((task) => task.delayMs);
    assert.ok(delays[1] > delays[0], `backoff grows: ${delays}`);

    server.respond = () => 200;
    scheduler.fire();
    await outbox.drain();
    assert.deepEqual(server.received, [water('w')]);
    assert.equal(storage.entries().length, 0);
  });

  for (const status of [500, 503, 429]) {
    test(`HTTP ${status} keeps the op and stops the pass`, async () => {
      const { outbox, server, scheduler } = setup();
      server.respond = (op) => (op.kind === 'water.add' && op.id === 'first' ? status : 200);
      await outbox.attach(ME);
      await outbox.enqueue(water('first'));
      await outbox.enqueue(water('second'));
      await outbox.drain();
      assert.deepEqual(server.received, [], 'later ops wait behind the failing one');
      assert.equal(outbox.getStatus().pending, 2);
      assert.equal(outbox.getStatus().blocked.length, 0);
      assert.equal(scheduler.live().length, 1);
    });
  }

  test('a server error that never clears is eventually blocked instead of looping forever', async () => {
    const { outbox, server, scheduler } = setup();
    server.respond = (op) => (op.kind === 'water.add' && op.id === 'bad' ? 500 : 200);
    await outbox.attach(ME);
    await outbox.enqueue(water('bad'));
    await outbox.enqueue(water('good'));
    await outbox.drain();
    while (outbox.getStatus().blocked.length === 0) {
      scheduler.fire();
      await outbox.drain();
    }
    assert.deepEqual(server.received, [water('good')]);
    assert.equal(outbox.getStatus().blocked[0].blocked?.status, 500);
  });

  for (const status of [400, 404, 409]) {
    test(`HTTP ${status} blocks the op, keeps it, and lets later ops through`, async () => {
      const { outbox, server, storage, settled } = setup();
      server.respond = (op) => (op.kind === 'water.add' && op.id === 'rejected' ? status : 200);
      await outbox.attach(ME);
      await outbox.enqueue(water('rejected'));
      await outbox.enqueue(water('fine'));
      await outbox.drain();

      assert.deepEqual(server.received, [water('fine')]);
      const { blocked, pending } = outbox.getStatus();
      assert.equal(pending, 0);
      assert.equal(blocked.length, 1);
      assert.deepEqual(blocked[0].op, water('rejected'));
      assert.deepEqual(blocked[0].blocked, { status, message: `HTTP ${status}` });
      assert.equal(storage.entries().length, 1, 'the refused op is still stored');
      assert.ok(settled.flat().length >= 2, 'screens are told to refresh');
    });
  }

  test('Retry resends a blocked op; Discard removes it', async () => {
    const { outbox, server } = setup();
    server.respond = () => 409;
    await outbox.attach(ME);
    await outbox.enqueue(water('x'));
    await outbox.enqueue(water('y'));
    await outbox.drain();
    assert.equal(outbox.getStatus().blocked.length, 2);

    server.respond = (op) => (op.kind === 'water.add' && op.id === 'x' ? 200 : 409);
    await outbox.retry();
    assert.deepEqual(server.received, [water('x')]);
    assert.equal(outbox.getStatus().blocked.length, 1);

    await outbox.discardBlocked();
    assert.equal(outbox.getStatus().blocked.length, 0);
    assert.equal(outbox.getStatus().pending, 0);
  });

  test('401 pauses without deleting the queue; the same account resumes it', async () => {
    const { outbox, server, storage, scheduler } = setup();
    server.respond = () => 401;
    await outbox.attach(ME);
    await outbox.enqueue(water('a'));
    await outbox.enqueue(water('b'));
    await outbox.drain();

    assert.equal(outbox.getStatus().paused, true);
    assert.equal(storage.entries().length, 2);
    assert.equal(server.attempts.length, 1, 'stops at the first 401');
    assert.equal(scheduler.live().length, 0, 'does not retry while signed out');

    outbox.detach();
    server.respond = () => 200;
    await outbox.attach({ ...ME });
    await outbox.drain();
    assert.equal(outbox.getStatus().paused, false);
    assert.deepEqual(server.received, [water('a'), water('b')]);
  });

  test('another account signing in clears the previous queue', async () => {
    const { outbox, server, storage } = setup();
    server.respond = () => 401;
    await outbox.attach(ME);
    await outbox.enqueue(water('mine'));
    await outbox.drain();
    outbox.detach();

    server.respond = () => 200;
    await outbox.attach({ ...ME, userId: 'user-2' });
    await outbox.drain();
    assert.deepEqual(server.received, []);
    assert.equal(storage.entries().length, 0);
  });

  test('changing server clears the queue', async () => {
    const { outbox, server } = setup();
    server.respond = () => 0;
    await outbox.attach(ME);
    await outbox.enqueue(water('mine'));
    await outbox.drain();
    outbox.detach();

    server.respond = () => 200;
    await outbox.attach({ ...ME, apiUrl: 'https://self-hosted.example' });
    await outbox.drain();
    assert.deepEqual(server.received, []);
    assert.equal(outbox.getStatus().pending, 0);
  });

  test('a tap that cannot be stored is reported, not pretended', async () => {
    const { outbox, server, storage } = setup();
    await outbox.attach(ME);
    storage.failWrites = true;
    await assert.rejects(outbox.enqueue(water('lost')), /disk full/);
    await outbox.drain();
    assert.deepEqual(server.attempts, []);
    assert.equal(outbox.getStatus().pending, 0);
  });

  test('enqueue while signed out is refused', async () => {
    const { outbox } = setup();
    await assert.rejects(outbox.enqueue(water('nobody')));
  });
});

describe('deliver', () => {
  const removing = (status: number) =>
    ({
      nutrition: {
        removeWater: async (id: string) => {
          if (status !== 200) throw new Failure(status);
          return { ok: true, id };
        },
      },
    }) as unknown as OutboxClient;

  test('a food delete whose log is already gone counts as delivered', async () => {
    const client = {
      nutrition: { removeLog: async () => Promise.reject(new Failure(404)) },
    } as unknown as OutboxClient;
    await assert.doesNotReject(deliver({ kind: 'nutrition.remove', id: 'f', dateKey: '2026-12-03', name: 'Oats' }, client));
  });

  test('a water remove deletes by the client id', async () => {
    await assert.doesNotReject(deliver(undoWater('w'), removing(200)));
  });

  test('a water remove whose log is already gone counts as delivered', async () => {
    await assert.doesNotReject(deliver(undoWater('w'), removing(404)));
  });

  test('other water remove failures still reach the outbox', async () => {
    await assert.rejects(deliver(undoWater('w'), removing(500)), (error: Failure) => error.status === 500);
    await assert.rejects(deliver(undoWater('w'), removing(0)), (error: Failure) => error.status === 0);
  });

  test('a task deleted elsewhere counts as delivered; other failures still reach the outbox', async () => {
    const failing = (status: number) => {
      const fail = async () => Promise.reject(new Failure(status));
      return { tasks: { create: fail, update: fail, remove: fail } } as unknown as OutboxClient;
    };
    for (const op of [changeTask({ doneAt: TICKED }), deleteTask]) {
      await assert.doesNotReject(deliver(op, failing(404)));
      await assert.rejects(deliver(op, failing(500)), (error: Failure) => error.status === 500);
    }
    await assert.rejects(deliver(addTask, failing(404)), (error: Failure) => error.status === 404);
  });

  function recordingClient() {
    const calls: Array<[string, unknown[]]> = [];
    const record =
      (name: string) =>
      async (...args: unknown[]) => {
        calls.push([name, args]);
        return {};
      };
    const client = {
      checkIns: { upsert: record('checkIns.upsert'), remove: record('checkIns.remove') },
      nutrition: {
        log: record('nutrition.log'),
        removeLog: record('nutrition.removeLog'),
        logWater: record('nutrition.logWater'),
        removeWater: record('nutrition.removeWater'),
      },
      weight: { save: record('weight.save') },
      notes: { save: record('notes.save') },
      gym: {
        createWorkout: record('gym.createWorkout'),
        updateWorkout: record('gym.updateWorkout'),
        removeWorkout: record('gym.removeWorkout'),
      },
      tasks: { create: record('tasks.create'), update: record('tasks.update'), remove: record('tasks.remove') },
    } as unknown as OutboxClient;
    return { client, calls };
  }

  test('creates send their client UUID, including every workout set', async () => {
    const { client, calls } = recordingClient();
    const waterId = '0b7b7a4e-3c1f-4a6e-9d7b-2f6f1d0c9a11';
    const logId = '7f1e2d3c-4b5a-4c6d-8e7f-0a1b2c3d4e5f';
    const workoutId = 'a1b2c3d4-e5f6-4a7b-8c9d-0e1f2a3b4c5d';
    const setIds = ['11111111-1111-4111-8111-111111111111', '22222222-2222-4222-9222-222222222222'];

    await deliver(water(waterId), client);
    await deliver(
      {
        kind: 'nutrition.add',
        id: logId,
        dateKey: '2026-12-03',
        mealType: 'lunch',
        name: 'Rice',
        calories: 200,
        protein: 4,
        carbs: 44,
        fat: 0.4,
        foodItemId: 'food-rice',
        servingLabel: '1 cup',
      },
      client,
    );
    await deliver(
      {
        kind: 'workout.create',
        id: workoutId,
        title: 'Push',
        dateKey: '2026-12-03',
        durationMin: 45,
        notes: null,
        sets: setIds.map((id, index) => ({
          id,
          exerciseId: 'bench',
          exerciseName: 'Bench press',
          muscleGroup: 'chest',
          equipment: 'barbell',
          setNumber: index + 1,
          weightKg: 60,
          reps: 8,
          rpe: null,
          isWarmup: false,
        })),
      },
      client,
    );

    const body = (name: string) => calls.find(([called]) => called === name)?.[1][0] as Record<string, unknown>;
    assert.equal(body('nutrition.logWater').id, waterId);
    assert.equal(body('nutrition.log').id, logId);
    assert.equal(body('nutrition.log').foodItemId, 'food-rice');
    assert.equal('kind' in body('nutrition.log'), false, 'the queue tag is not sent');
    const workout = body('gym.createWorkout') as { id: string; sets: Array<{ id: string; setNumber: number }> };
    assert.equal(workout.id, workoutId);
    assert.deepEqual(
      workout.sets.map((set) => set.id),
      setIds,
    );
    assert.equal('kind' in workout, false);
  });

  test('a workout update patches the whole workout by its id', async () => {
    const { client, calls } = recordingClient();
    await deliver(workoutOp('workout.update', [10, 8]), client);
    const [name, [id, body]] = calls[0] as [string, [string, Record<string, unknown>]];
    assert.equal(name, 'gym.updateWorkout');
    assert.equal(id, 'w1');
    assert.equal('id' in body || 'kind' in body, false);
    assert.equal(body.durationMin, 20);
    assert.equal(body.variationId, 'v-a');
    assert.deepEqual(repsSent(body as unknown as OutboxOp), [10, 8]);
  });

  test('task ops send the client id and only what changed', async () => {
    const { client, calls } = recordingClient();
    await deliver(addTask, client);
    await deliver(changeTask({ doneAt: TICKED }), client);
    await deliver(deleteTask, client);
    assert.deepEqual(calls, [
      ['tasks.create', [{ id: 't1', title: 'Call the bank', dateKey: '2026-12-07' }]],
      ['tasks.update', ['t1', { doneAt: TICKED }]],
      ['tasks.remove', ['t1']],
    ]);
  });

  test('check-in, weight and note ops call their upsert endpoints with the tapped keys', async () => {
    const { client, calls } = recordingClient();
    await deliver({ kind: 'checkin.upsert', goalId: 'g', periodKey: '2026-12', status: 'done' }, client);
    await deliver({ kind: 'checkin.delete', goalId: 'g', periodKey: '2026-12' }, client);
    await deliver({ kind: 'weight.save', dateKey: '2026-12-01', weightKg: 80 }, client);
    await deliver({ kind: 'note.save', dateKey: '2026-12-01', content: 'ok' }, client);
    await deliver({ kind: 'note.save', dateKey: '2026-12-01', content: 'sun', field: 'gratitude' }, client);
    assert.deepEqual(calls, [
      ['checkIns.upsert', [{ goalId: 'g', periodKey: '2026-12', status: 'done', note: undefined }]],
      ['checkIns.remove', ['g', '2026-12']],
      ['weight.save', ['2026-12-01', 80]],
      ['notes.save', ['2026-12-01', 'ok', undefined]],
      ['notes.save', ['2026-12-01', 'sun', 'gratitude']],
    ]);
  });
});


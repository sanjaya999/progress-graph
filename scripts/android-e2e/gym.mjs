// Gym on the emulator, one part per emulator. `train` goes through a whole made-up workout by tapping and
// compares every set with what the server holds, `offline` does the same without a connection and then
// syncs, `page` presses the rest of the page, `fresh` begins with nothing, `body` is the muscle map and the
// graphs, `you`, `plain`, `sizes` and `text` take the pictures. Today is always the second Pull of the week, whatever the day of the run.
import {
  check, connect, disconnect, equal, finger, inDp, isTab, keyboard, note, open, restart, reveal, run, setLook, setScreen, signIn, step, stroke, toEnd, toTop, until, view,
} from './driver.mjs';
import * as phone from './phone.mjs';
import { ask, setWorld, today, writes, wrote } from './world.mjs';

const { APP, find, gone, has, hold, launch, openLink, shell, shot, sleep, tap } = phone;

const MACHINES = [['barbell-row', 'Barbell Row'], ['lat-pulldown-machine', 'Lat Pulldown Machine'], ['seated-cable-row', 'Seated Cable Row'], ['rear-delt-fly-machine', 'Rear Delt Fly Machine']];

/** The switches are far down in Profile, which a busy phone can still be scrolling. */
const wear = (look) => setLook(look).catch(async (error) => {
  console.log(`${error.message}; once more`);
  await restart();
  await setLook(look);
});
async function gym(world = 'full', notes) {
  await open(world, notes);
  await tap(isTab('Gym'));
  await find(/^Today, \w+day$/);
  await sleep(1500);
}

/** Up to the cover, however long the page is. */
async function top() {
  for (let look = 0; look < 6 && !(await has(/^Today, \w+day$/)); look++) await toTop();
  await sleep(500);
}
/** A step that starts on Gym, whatever the one before left behind. */
const part = (name, task) => step(name, async () => {
  const on = await has(isTab('Gym'));
  if (on && !(await has('Muscles')) && !(await has(/^Today, \w+day$/)) && !(await has(/^Weekly volume|1 rep max/))) { await tap(isTab('Gym')); await sleep(1500); }
  await task();
});

// ---- What the server holds ----

const inWords = (set) => `${set.exerciseId} ${set.weightKg}x${set.reps}${set.rpe ? ` @${set.rpe}` : ''}`;
/** Today's sets on the server, in their order. More than one workout of today would be a doubled one. */
async function held() {
  const { workouts } = await ask('/gym/workouts', { dateKey: today() });
  check(workouts.length <= 1, `${workouts.length} workouts of today on the server`);
  const sets = workouts[0]?.sets ?? [];
  equal(sets.map((set) => set.setNumber).join(' '), sets.map((_, index) => index + 1).join(' '), 'the sets are numbered through');
  return sets.map(inWords);
}
/** Waits until the server holds just these sets, machine by machine. */
async function holds(expected, what, timeout = 25_000) {
  const wanted = [...expected].sort((a, b) => MACHINES.findIndex(([id]) => a.startsWith(id)) - MACHINES.findIndex(([id]) => b.startsWith(id))).join(', ');
  let now = '';
  await until(what, async () => { now = (await held()).join(', '); return now === wanted; }, timeout).catch(() => { throw new Error(`${what}: the server should hold ${wanted || 'nothing'}, it holds ${now || 'nothing'}`); });
  check(true, `${what}: ${expected.length} on the server`);
}
/** The last time of the first way, as the phone should show it. */
async function lastTime() {
  const [{ workouts }, { variations }] = await Promise.all([ask('/gym/workouts', { limit: 50 }), ask('/gym/variations')]);
  const first = variations.find((one) => one.name === 'Pull A').id;
  return workouts.find((one) => one.variationId === first && one.dateKey < today()).sets;
}

// ---- Training ----

const field = (label) => (node) => node.desc === label && node.type.endsWith('EditText');
const weight = async () => (await find(field('Weight in kg'))).text;
const reps = async () => (await find(field('Reps'))).text;
/** What is in front, as the server will have it. */
async function inFront(exerciseId, rpe) {
  const read = async () => `${await weight()}x${await reps()}`;
  let now = await read();
  // A busy phone can still show the set before.
  for (let same = 0; same < 2;) {
    await sleep(400);
    const next = await read();
    same = next === now ? same + 1 : 0;
    now = next;
  }
  return `${exerciseId} ${now}${rpe ? ` @${rpe}` : ''}`;
}
async function typeInto(label, text) {
  await tap(field(label));
  const seen = [];
  const up = async () => {
    const [node, top] = [await has(field(label)), await keyboard()];
    seen.push(`${node ? `${Math.round(inDp(node).top)}-${Math.round(inDp(node).bottom)}${node.focused ? ' chosen' : ''}` : 'not there'}, keyboard ${top === null ? 'away' : Math.round(top)}`);
    return node?.focused && top !== null;
  };
  try {
    await until(`the keyboard for ${label}`, up);
    await sleep(500);
    check(await up(), `${label} keeps the keyboard`);
  } catch (error) { throw new Error(`${error.message} (${[...new Set(seen)].join('; ')})`); }
  const { bottom } = inDp(await find(field(label)));
  check(bottom <= (await keyboard()) + 1, `${label} stands above the keyboard`);
  await phone.type(text, { over: true });
}
const RESTING = /^Rest, \d+:\d\d left$/;
async function left() {
  const [, minutes, seconds] = (await find(RESTING)).desc.match(/(\d+):(\d\d)/);
  return Number(minutes) * 60 + Number(seconds);
}
/** Does the set in front and returns it. */
async function doSet(exerciseId, { rpe } = {}) {
  const set = await inFront(exerciseId, rpe);
  await tap('Done');
  return set;
}
const skip = async () => { await find(RESTING); await tap('Skip rest'); await find('Done'); };
const openTraining = async (button) => { await tap(button); await find('Back to Gym'); await sleep(700); };

async function train() {
  await setScreen(780, 1688, 320);
  await signIn();
  await wear({ dark: true, you: true });
  await gym();
  const last = await lastTime();
  const before = (exerciseId, index) => last.filter((set) => set.exerciseId === exerciseId)[index];
  const expected = [];
  const row = 'barbell-row';

  await part('the page knows the day, its machines and the last time', async () => {
    await find('Pull');
    await find('4 machines, 12 sets');
    await find('0 of 12 sets done');
    await find(new RegExp(`^Barbell Row, 0 of 3 sets done, Last ${before(row, 0).weightKg} kg × `));
    await shot('page');
    writes.length = 0;
  });

  await part('steps, effort and the first set', async () => {
    await openTraining('Start');
    await find('Barbell Row');
    const { weightKg, reps: then } = before(row, 0);
    await find(`Last time ${weightKg} kg × ${then}`);
    equal(await weight(), String(weightKg), 'the weight starts from last time');
    equal(await reps(), String(then), 'and so do the repetitions');
    await shot('training');
    await tap('More weight');
    await tap('More weight');
    await tap('Less weight');
    await until('one step more', async () => (await weight()) === String(weightKg + 2.5));
    await tap('More reps');
    await tap('More reps');
    await tap('Less reps');
    await until('one repetition more', async () => (await reps()) === String(then + 1));
    await tap('RPE 8');
    await until('the effort chosen', async () => (await find('RPE 8')).type);
    await sleep(500);
    await shot('first-set');
    expected.push(await doSet(row, { rpe: 8 }));
    await find(RESTING);
    await holds(expected, 'the first set');
    equal(wrote('/gym/workouts').length, 1, 'workouts begun');
  });

  // The phone's own seconds go on meanwhile.
  const moves = async (taps, by, start) => {
    const began = Date.now();
    for (let tapped = 0; tapped < taps; tapped++) await tap(by < 0 ? '15 seconds less' : '15 seconds more');
    // A busy phone shows a tap a moment late.
    let now;
    let due;
    for (let look = 0; look < 8; look++) {
      now = await left();
      due = start + taps * by - (Date.now() - began) / 1000;
      if (Math.abs(now - due) <= 4) break;
      await sleep(500);
    }
    check(Math.abs(now - due) <= 4, `${taps} × ${by}: ${start} to ${now}, due ${due.toFixed(0)}`);
    return now;
  };

  await part('the rest goes down, takes 15 seconds less and more, and can be skipped', async () => {
    await find(/^Barbell Row, set 2$/);
    const from = await left();
    check(from > 50 && from <= 90, `${from} seconds left`);
    await shot('rest');
    const less = await moves(1, -15, await left());
    await moves(2, 15, less);
    await skip();
    check(!(await has(RESTING)), 'the rest is over');
  });

  await part('the weight on the bar is carried on, and typing wins', async () => {
    equal(await weight(), String(before(row, 0).weightKg + 2.5), 'the weight just lifted');
    equal(await reps(), String(before(row, 1).reps), 'the repetitions of last time');
    await typeInto('Weight in kg', '61.25');
    await shot('typing');
    await typeInto('Reps', '9');
    const set = await inFront(row);
    equal(set, `${row} 61.25x9`, 'what was typed');
    await tap('Done');
    expected.push(set);
    await find(RESTING);
    check((await keyboard()) === null, 'the keyboard is gone');
    await holds(expected, 'a typed set');
  });

  await part('back to a set: changed, undone, and done again', async () => {
    await tap('Set 1, done');
    await find('Undo set');
    await find(/^Rest \d+:\d\d$/);
    await shot('back-to-a-set');
    await tap('More weight');
    await tap('More weight');
    expected[0] = `${row} ${before(row, 0).weightKg + 7.5}x${before(row, 0).reps + 1} @8`;
    await holds(expected, 'a saved set changed by steps');
    await typeInto('Reps', '12');
    await phone.back();
    await until('the keyboard gone', async () => (await keyboard()) === null);
    expected[0] = expected[0].replace(/x\d+/, 'x12');
    await holds(expected, 'and by typing');
    await tap('Undo set');
    await find('Done');
    await holds(expected.slice(1), 'undone');
    equal(`${await weight()} ${await reps()}`, `${before(row, 0).weightKg + 7.5} 12`, 'an undone set keeps its numbers');
    await tap('Done');
    // It comes back as the second row, after the one that moved up.
    const [first] = expected.splice(0, 1);
    expected.splice(1, 0, first);
    await find(RESTING);
    await holds(expected, 'done again');
    await shot('done-again');
  });

  await part('another set, with half an effort more', async () => {
    await skip();
    await tap('Add set');
    await find('Set 4');
    await hold('RPE 9');
    await find('RPE 9.5');
    await shot('half-effort');
    expected.push(await doSet(row, { rpe: 9.5 }));
    await skip();
    await find('Set 4');
    expected.push(await doSet(row));
    await find(RESTING);
    await holds(expected, 'four sets of the first machine');
    await find(/^Lat Pulldown Machine, set 1$/);
  });

  await part('closed while resting, the rest stands above the bar', async () => {
    await phone.back();
    await find('Back to training');
    await find('4 of 13 sets done');
    await find('Continue');
    await find('Next: Lat Pulldown Machine, set 1');
    const bar = inDp(await find('Back to training'));
    const tabs = inDp(await find(isTab('Gym'))).top;
    check(bar.bottom <= tabs, 'above the bottom bar');
    await shot('rest-above-the-bar');
    await moves(1, 15, await left());
    await tap('Back to training');
    await find('Back to Gym');
    await find(RESTING);
    await tap('Back to Gym');
    await tap('Skip rest');
    await gone('Back to training');
    check(true, 'and skipped there');
  });

  await part('the app closed in the middle keeps the workout', async () => {
    await restart();
    await tap(isTab('Gym'));
    await find('4 of 13 sets done');
    await find(/^\d+ min so far$/);
    await openTraining('Continue');
    await find(/^Lat Pulldown Machine$/);
    await holds(expected, 'nothing lost and nothing twice');
  });

  await part('the notification leads back into training', async () => {
    expected.push(await doSet('lat-pulldown-machine'));
    await find(RESTING);
    await tap('Back to Gym');
    await find('Back to training');
    await shell('input keyevent KEYCODE_HOME');
    await sleep(1000);
    await shell('cmd statusbar expand-notifications');
    await sleep(1500);
    await shot('notification');
    const shown = await has((node) => /Pull|Lat Pulldown/.test(node.text) && node.pkg !== APP, 6000);
    await shell('cmd statusbar collapse');
    check(shown, 'the workout is in the notifications');
    await sleep(800);
    await openLink('progressgraph-staging://gym?workout=train');
    await find('Back to Gym');
    check(true, 'its link opens training');
    // Once more with training open already: still one page under it.
    await openLink('progressgraph-staging://gym?workout=train');
    await sleep(2500);
    await find('Back to Gym');
    await phone.back();
    await find(isTab('Gym'));
    await find('Back to training');
    check(!(await has('Back to Gym')), 'and back leads to the page');
    await tap('Back to training');
    await find('Back to Gym');
    await shot('from-the-notification');
  });

  await part('to the end: every set that is left', async () => {
    for (const [exerciseId, name] of MACHINES.slice(1)) {
      for (let number = exerciseId === 'lat-pulldown-machine' ? 2 : 1; number <= 3; number++) {
        if (await has(RESTING, 1500)) await skip();
        await find(name);
        expected.push(await doSet(exerciseId));
        await sleep(400);
      }
    }
    await find('Pull done');
    await shot('finished');
    await find('Sets: 13');
    await holds(expected, 'the whole workout');
    const lifted = expected.reduce((sum, set) => { const [, kg, times] = set.match(/ ([\d.]+)x(\d+)/); return sum + kg * times; }, 0);
    await find(`Lifted: ${Math.round(lifted).toLocaleString('en-US')} kg`);
    await tap('Finish');
    await gone('Pull done');
    await find(/^All done, \d+ min$/);
    await find('See workout');
    check(!(await has('End workout')), 'nothing left to end');
    await shot('page-finished');
  });

  await part('a finished workout can still be changed', async () => {
    await openTraining('See workout');
    await find('Pull done');
    await tap('Rear Delt Fly Machine, 3 of 3 sets done');
    await tap('Set 3, done');
    await tap('Undo set');
    const undone = expected.pop();
    await holds(expected, 'without its last set');
    await tap('Done');
    expected.push(undone);
    await find('Pull done');
    await holds(expected, 'and whole again');
    await tap('End workout');
    await find('See workout');
    const begun = wrote('/gym/workouts').length;
    equal(begun, 1, 'workouts begun in all');
    note(`${writes.length} saves for ${expected.length} sets`);
  });
}

async function offline() {
  await setScreen(780, 1688, 320);
  await signIn();
  await wear({ dark: true, you: true });
  await gym();
  writes.length = 0;
  const expected = [];
  const row = 'barbell-row';

  await part('a workout without a connection', async () => {
    await disconnect();
    await sleep(500);
    await openTraining('Start');
    await tap('More weight');
    expected.push(await doSet(row, {}));
    await skip();
    await typeInto('Reps', '7');
    expected.push(await doSet(row));
    await skip();
    await tap('Set 1, done');
    await tap('More reps');
    expected[0] = await inFront(row);
    await sleep(1200);
    await tap('Set 3');
    expected.push(await doSet(row));
    await skip();
    expected.push(await doSet('lat-pulldown-machine'));
    await find(RESTING);
    equal(writes.length, 0, 'saves that reached the server');
    await shot('offline-rest');
    await tap('Set 1, done');
    await tap('Undo set');
    await sleep(600);
    expected.pop();
    await tap('Back to Gym');
    await find('3 of 12 sets done');
    await shot('offline-page');
  });

  await part('closed and opened again without a connection', async () => {
    await phone.kill();
    await launch();
    await find(isTab('Gym'), { timeout: 60_000 });
    await tap(isTab('Gym'));
    await find('3 of 12 sets done', { timeout: 40_000 });
    await openTraining('Continue');
    if (await has(RESTING, 1500)) await skip();
    await find('Lat Pulldown Machine');
    expected.push(await doSet('lat-pulldown-machine'));
    await find(RESTING);
    await tap('End workout');
    await find(/^Ended after \d+ min$/);
    check(!(await has('Back to training')), 'ended, nothing rests any more');
    await find('4 of 12 sets done');
    equal(writes.length, 0, 'saves that reached the server');
    await reveal(/^Recent workouts, Last: Pull, today$/);
    await top();
    await shot('offline-ended');
  });

  await part('with a connection all of it arrives, once', async () => {
    await connect();
    await shell('input keyevent KEYCODE_HOME');
    await sleep(1000);
    await launch();
    await holds(expected, 'the workout made offline', 90_000);
    equal(wrote('/gym/workouts').length, 1, 'workouts begun');
    await sleep(6000);
    await holds(expected, 'and it stays so');
    await find('4 of 12 sets done');
    await restart();
    await tap(isTab('Gym'));
    await find('4 of 12 sets done');
    await find(/^Ended after \d+ min$/);
    await openTraining('Continue');
    expected.push(await doSet('lat-pulldown-machine'));
    await holds(expected, 'and goes on from there');
    await shot('synced');
  });
}

// ---- The rest of the page ----

async function page() {
  await setScreen(780, 1688, 320);
  await signIn();
  await wear({ dark: true, you: true });
  await gym();

  await part('the week opens the schedule', async () => {
    const week = await find(/^Weekly schedule: Monday/);
    note(week.desc);
    await tap(/^Weekly schedule: Monday/);
    await find('Save schedule');
    await shot('schedule');
    await phone.back();
    await gone('Save schedule');
  });

  await part('two ways to train the split', async () => {
    await tap((node) => node.desc === 'Pull B' && node.type.endsWith('RadioButton')).catch(() => tap('Pull B'));
    await find('3 machines, 9 sets');
    await find(/^T-Bar Row Machine, 0 of 3 sets done/);
    await shot('pull-b');
    await tap(/^Close-Grip Lat Pulldown, 0 of 3/);
    await find('Back to Gym');
    await find('Close-Grip Lat Pulldown');
    await sleep(700);
    await shot('pull-b-training');
    await tap('End workout');
    await find('3 machines, 9 sets');
    equal((await held()).length, 0, 'sets from only looking');
  });

  await part('kilograms and pounds', async () => {
    await reveal('lb');
    await tap('lb');
    await find(/^Barbell Row, 0 of 3 sets done, Last [\d.]+ lb × /);
    await tap(/^Barbell Row, 0 of 3/);
    await find('Back to Gym');
    await sleep(700);
    await shot('pounds');
    const start = Number((await find(field('Weight in lb'))).text);
    await tap('More weight');
    const next = Math.round((start + 5) * 2) / 2;
    await until('five pounds more, to the half', async () => Number((await find(field('Weight in lb'))).text) === next);
    const times = (await find(field('Reps'))).text;
    await tap('Done');
    await until('the set in kilograms', async () => {
      const [set] = (await ask('/gym/workouts', { dateKey: today() })).workouts[0]?.sets ?? [];
      return set && Math.abs(set.weightKg * 2.20462262185 - next) < 0.01 && String(set.reps) === times;
    }, 25_000);
    await tap('End workout');
    await tap('kg');
  });

  await part('a deleted workout begins again at its first set', async () => {
    await reveal(/^Recent workouts, Last: Pull, today$/);
    await tap(/^Recent workouts, Last: Pull, today$/);
    await sleep(1200);
    await tap(/^Pull, /);
    await sleep(1200);
    for (let look = 0; look < 8 && !(await has('Delete workout')); look++) { await shell(stroke(view.width / 2, 620, view.width / 2, 300, 8)); await sleep(600); }
    await tap('Delete workout');
    await sleep(900);
    const sure = await has((node) => /^delete$/i.test(node.text) && node.pkg.length > 0);
    if (sure) await phone.tapAt(sure.x, sure.y);
    await until('the workout gone', async () => (await held()).length === 0, 20_000);
    await sleep(900);
    if (!(await has(/^Today, \w+day$|^Recent workouts, Last/)) ) await phone.back();
    await top();
    await openTraining('Start');
    await shot('after-deleting');
    await tap('Done');
    await find(/, set 2$/);
    check(true, 'the first set comes first');
    await tap('End workout');
  });

  await part('log another workout and the recent ones', async () => {
    await reveal('Log another workout, Any day, any machine');
    await tap('Log another workout, Any day, any machine');
    await find(/^Add machine or exercise$/);
    await shot('logger');
    await phone.back();
    await gone(/^Add machine or exercise$/);
    await reveal(/^Recent workouts, Last: /);
    await shot('rows');
    await tap(/^Recent workouts, Last: /);
    await sleep(1500);
    await shot('recent');
    await tap(/^Push, /);
    await sleep(1500);
    await shot('workout');
    await phone.back();
    await sleep(900);
    await phone.back();
    await find(/^Recent workouts, Last: /);
  });

  await part('a rest day, and training anyway', async () => {
    await gym('full', { plan: 'rest' });
    await find('Rest day');
    await find(/^Next: Legs, tomorrow$/);
    await find('Train anyway?');
    await shot('rest-day');
    await tap((node) => node.desc === 'Legs' && node.clickable).catch(() => tap('Legs'));
    await find('4 machines, 12 sets');
    await sleep(600);
    await shot('rest-day-legs');
    await openTraining('Start');
    await find('Barbell Squat');
    await tap('End workout');
  });
}

/** A phone that never had a plan: one it had would be sent up again. */
async function fresh() {
  await setScreen(780, 1688, 320);
  await setWorld('empty');
  await signIn();

  await part('somebody who never trained', async () => {
    await tap(isTab('Gym'));
    await find('No plan yet');
    await shot('empty');
    await toEnd();
    await shot('empty-end');
  });

  await part('without a plan', async () => {
    await top();
    await find('No plan yet');
    await shot('no-plan');
    await tap('Plan your week');
    await find('Save schedule');
    await tap('Push / Pull / Legs');
    await sleep(500);
    await tap('Save schedule');
    await gone('Save schedule');
    await find(/^Weekly schedule: Monday Push/);
    await shot('planned');
  });
}

// ---- The body and the graphs ----

const muscle = (name) => (node) => node.desc.startsWith(`${name}, `) && / sets?$/.test(node.desc) && node.type !== 'android.widget.TextView';
async function smooth(name, task) {
  await shell(`dumpsys gfxinfo ${APP} reset > /dev/null`);
  await task();
  const gfx = await shell(`dumpsys gfxinfo ${APP} | grep -E "Total frames|Janky frames:|percentile" | head -n 8`);
  note(`${name}, gfxinfo (software drawing, so only for comparison): ${gfx.trim().replace(/\s*\n\s*/g, '; ')}`);
}
/** Scrolls until the whole card of a graph stands clear. */
const showGraph = async (spoken) => { const node = await reveal(spoken, { top: 200 }); await sleep(500); return inDp(node); };

async function body() {
  await setScreen(780, 1688, 320);
  await signIn();
  await wear({ dark: true, you: true });
  await gym();

  await part('the body: turned, tapped, and close', async () => {
    await reveal('Muscles');
    await reveal(muscle('Quads'));
    await shot('front');
    await smooth('a turn', async () => {
      const { y } = inDp(await find(muscle('Abs')));
      await shell(stroke(view.width / 2 + 90, y, view.width / 2 - 90, y, 14));
      await sleep(900);
    });
    await find(muscle('Lats'));
    check(!(await has(muscle('Chest'))), 'it shows its back');
    await shot('back');
    await tap(muscle('Lats'));
    await sleep(1500);
    await shot('lats');
    await reveal('Close muscle');
    await find(/^Lat Pulldown Machine, [\d.]+ sets?$/);
    await find(/^[\d.]+ sets, last trained on \w+day$/);
    await shot('lats-list');
    await tap('Close muscle');
    await gone('Close muscle');
  });

  await part('the sets are those of the last seven days', async () => {
    await reveal('Show a woman');
    if (!(await has(muscle('Lats')))) await tap('Back');
    await reveal(muscle('Lats'));
    const week = async () => Number((await find(muscle('Lats'))).desc.match(/([\d.]+) sets?$/)[1]);
    const { workouts } = await ask('/gym/workouts', { limit: 50 });
    const since = new Date(Date.now() - 6 * 86_400_000).toISOString().slice(0, 10);
    const main = ['lat-pulldown-machine', 'seated-cable-row', 'barbell-row', 't-bar-row-machine', 'close-grip-lat-pulldown'];
    const counted = workouts.filter((one) => one.dateKey >= since).flatMap((one) => one.sets).filter((set) => main.includes(set.exerciseId)).length;
    equal(await week(), counted, 'sets of the lats');
    await reveal('Month');
    await tap('Month');
    await until('more in a month', async () => { const now = await has(muscle('Lats')); return now && Number(now.desc.match(/([\d.]+) sets?$/)[1]) > counted; });
    await shot('month');
    await tap('Week');
  });

  await part('the tiles, the sides and the other body', async () => {
    await reveal(/^Left behind: /);
    await shot('tiles');
    await tap(/^Left behind: /);
    await find('Close muscle');
    await sleep(900);
    await shot('left-behind');
    await tap('Close muscle');
    await reveal('Show a woman');
    await tap('Show a woman');
    await find('Show a man');
    await tap((node) => node.desc === 'Front' && node.clickable).catch(() => tap('Front'));
    await find(muscle('Chest'));
    await sleep(700);
    await shot('woman');
    await restart();
    await tap(isTab('Gym'));
    await reveal('Show a man');
    check(true, 'the choice is kept');
    await tap('Show a man');
  });

  await part('strength: machines, ranges, the ghost and a finger', async () => {
    await reveal('Strength');
    const spoken = /estimated 1 rep max [\d.]+ kg/;
    const at = await showGraph(spoken);
    note((await find(spoken)).desc);
    await shot('strength');
    const y = (at.top + at.bottom) / 2;
    await finger('DOWN', view.width * 0.6, y);
    for (const place of [0.55, 0.5, 0.45]) await finger('MOVE', view.width * place, y);
    await find(/ kg, \w+ \d+, \w+ [AB]\. from /);
    await shot('strength-finger');
    await finger('UP', view.width * 0.45, y);
    await reveal('Ghost');
    await tap('Ghost');
    await find(/(ahead of|behind|level with) your ghost/);
    await sleep(600);
    await shot('ghost');
    for (const range of ['30 days', 'All time', '90 days']) {
      await tap(range);
      await sleep(900);
      await shot(`strength-${range.replace(' ', '-')}`);
    }
    await smooth('between the machines', async () => {
      for (const name of ['Lat Pulldown Machine', 'Barbell Bench Press']) {
        const tab = await has((node) => node.desc === name && node.type.endsWith('View') && node.box[2] <= view.width * view.scale + 40);
        if (!tab) continue;
        await phone.tapAt(tab.x, tab.y);
        await find(new RegExp(`^${name}, estimated`));
        await sleep(900);
        await shot(`strength-${name.replaceAll(' ', '-')}`);
      }
    });
    await reveal(/^Sets: /);
    await shot('strength-tiles');
  });

  await part('volume: the weeks, this one and the one to beat', async () => {
    await reveal('Volume');
    await tap('Volume');
    const at = await showGraph(/^Weekly volume\. /);
    const { desc } = await find(/^Weekly volume\. /);
    note(desc);
    const { weeklyVolume } = await ask('/gym/analytics', { dateKey: today(), range: '90d' });
    const { desc: tile } = await find(/^Last week: /);
    const number = Math.round(weeklyVolume.at(-2).totalVolumeKg).toLocaleString('en-US');
    check(tile.includes(number), `${tile} holds ${number}`);
    await shot('volume');
    await phone.tapAt(view.width * 0.4 * view.scale, ((at.top + at.bottom) / 2) * view.scale);
    await find(/^Weekly volume\. [\d,]+ kg week of \w+ \d+/);
    await shot('volume-week');
    await reveal(/^In all: /);
    await shot('volume-tiles');
  });

  await part('two ways side by side', async () => {
    await reveal('Pull A or Pull B');
    await toEnd();
    await shot('versions');
  });

  await part('scrolling the whole page', async () => {
    await top();
    await smooth('down and up', async () => { await toEnd(); await top(); });
  });
}

// ---- How it looks ----

async function pictures(name) {
  await shot(`${name}_top`);
  await reveal(/^Rear Delt Fly Machine, /);
  await shot(`${name}_machines`);
  await reveal(muscle('Abs'));
  await shot(`${name}_muscles`);
  await tap(muscle('Abs'));
  await sleep(1200);
  await shot(`${name}_muscle`);
  await reveal(/estimated 1 rep max/, { top: 150 });
  await shot(`${name}_strength`);
  { await reveal('Ghost', { top: 60 }); await tap('Ghost'); await sleep(900); await shot(`${name}_ghost`); }
  await reveal('Volume');
  await tap('Volume');
  await reveal(/^Weekly volume\. /, { top: 150 });
  await shot(`${name}_volume`);
  await toEnd();
  await shot(`${name}_end`);
  await top();
  await openTraining('Start');
  await shot(`${name}_training`);
  await tap('Done');
  await find(RESTING);
  await sleep(700);
  await shot(`${name}_rest`);
  await tap('Back to Gym');
  await find('Back to training');
  await shot(`${name}_rest-bar`);
  await tap('Back to training');
  await skip();
  await typeInto('Reps', '9');
  await shot(`${name}_typing`);
  for (let set = 0; set < 11; set++) {
    await tap('Done');
    if (set < 10) { await find(RESTING); await tap('Skip rest'); await find('Done'); }
  }
  await find('Pull done');
  await sleep(700);
  await shot(`${name}_won`);
  await tap('Finish');
  await find('See workout');
  await shot(`${name}_finished`);
}

async function looks(you) {
  await setScreen(780, 1688, 320);
  await signIn();
  for (const dark of [true, false]) {
    const name = `390_${you ? 'materialyou' : 'plain'}_${dark ? 'dark' : 'light'}`;
    await part(name, async () => {
      await wear({ dark, you });
      await gym();
      await pictures(name);
    });
  }
}

async function sizes() {
  await setScreen(780, 1688, 320);
  await signIn();
  await wear({ dark: true, you: true });
  for (const [name, ...size] of [['small-360x640', 720, 1280, 320], ['narrow-320x640', 640, 1280, 320], ['large-411x914', 1080, 2400, 420]]) {
    await part(name, async () => {
      await setScreen(...size);
      await gym();
      await pictures(name);
    });
  }
}

async function text() {
  await setScreen(780, 1688, 320);
  await signIn();
  await wear({ dark: true, you: true });
  await part('text at 1.3, on a small phone and a normal one', async () => {
    await shell('settings put system font_scale 1.3');
    await sleep(2500);
    for (const [name, ...size] of [['small-360x640_font-1.3', 720, 1280, 320], ['390_font-1.3', 780, 1688, 320]]) {
      await setScreen(...size);
      await gym();
      await pictures(name);
    }
  });
}

/** The looks by theme and the sizes, each on a phone of its own. */
const look = (you) => () => looks(you);
await run({ train, offline, page, fresh, body, you: look(true), plain: look(false), sizes, text });

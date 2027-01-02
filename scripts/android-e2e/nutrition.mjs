// Nutrition on the emulator, one part per emulator: `food` presses what logs and deletes food, `water` the
// body that fills, `graphs` the weigh-in and both graphs, `offline` the same without a connection and what
// the server holds after it is back. `you`, `plain`, `sizes`, `text` and `fresh` take the pictures. What the phone shows is always compared with
// what the server was sent, so an entry that is lost or doubled is caught.
import { localRequest } from './backend.mjs';
import {
  check, connect, disconnect, equal, finger, inDp, isTab, keyboard, note, open, restart, run, setLook, setScreen, signIn, step as part, stroke, until, view,
} from './driver.mjs';
import * as phone from './phone.mjs';
import { ask, dayKey, slow, today, writes, wrote } from './world.mjs';

const { APP, find, gone, has, launch, shell, shot, sleep, tap } = phone;

const count = (value) => Math.round(value).toLocaleString('en-US');
const sum = (list, of) => list.reduce((total, one) => total + of(one), 0);
const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const shortDate = (key) => `${MONTHS[Number(key.slice(5, 7)) - 1]} ${Number(key.slice(8))}`;
const weekday = (key) => WEEKDAYS[new Date(`${key}T12:00:00Z`).getUTCDay()];
/** The meal of this hour, as the app chooses it. */
const mealNow = () => {
  const hour = new Date().getUTCHours();
  return hour < 11 ? 'breakfast' : hour < 15 ? 'lunch' : hour >= 17 && hour < 22 ? 'dinner' : 'snack';
};
const TITLES = { breakfast: 'Breakfast', lunch: 'Lunch', dinner: 'Dinner', snack: 'Snacks' };

// ---- What the page says ----

const day = (key = today()) => ask('/nutrition/logs', { dateKey: key });
const eatenOn = async (key) => sum((await day(key)).logs, (log) => log.calories);
const BADGE = /^([\d,]+) of ([\d,]+) calories eaten$/;
/** The cover says so many calories. */
const shows = (calories, goal = 1900, timeout = 12_000) => until(`${count(calories)} of ${count(goal)} on the cover`, () => has(`${count(calories)} of ${count(goal)} calories eaten`), timeout);
const sent = (path, method = 'POST') => writes.filter(([how, at]) => how === method && at === path);
/** The phone and the server hold the same food, each entry once. */
async function agree(calories) {
  await until(`${count(calories)} on the server`, async () => Math.round(await eatenOn(today())) === Math.round(calories), 30_000);
  const { logs } = await day();
  equal(new Set(logs.map((log) => log.id)).size, logs.length, 'entries, each once');
  await sleep(2500);
  await shows(calories);
}

async function nutrition(world = 'full', notes) {
  await open(world, notes);
  await tap(isTab('Nutrition'));
  await find('Add food');
  await find(BADGE);
  await sleep(1200);
}
/** One stroke up or down beside the cards: a busy phone can take a stroke that starts on a button for a tap. */
const pull = async (by) => {
  await shell(stroke(view.width - 7, by < 0 ? view.height * 0.72 : view.height * 0.3, view.width - 7, (by < 0 ? view.height * 0.72 : view.height * 0.3) + by, 8));
  await sleep(500);
};
async function toTop() {
  for (let look = 0; look < 14; look++) {
    const date = await has(/Choose another day$/);
    if (date && inDp(date).top > 88) return sleep(300);
    await pull(date ? 90 : 300);
  }
  throw new Error('The top of the page does not come');
}
/** Scrolls until it stands between `top` and the bar. */
async function reveal(query, { top = 130, up = false } = {}) {
  const floor = view.height - 104;
  let way = up ? 1 : -1;
  let last = '';
  for (let look = 0; look < 34; look++) {
    const node = await has(query, look ? 0 : 1500);
    const at = node && inDp(node);
    if (at && at.y > top && at.bottom < floor) return phone.settled(query);
    if (at) await pull(at.bottom >= floor ? -Math.max(60, Math.min(260, at.bottom - floor + 40)) : Math.max(60, Math.min(260, top - at.y + 40)));
    else {
      await pull(way * 230);
      // At an end of the page nothing moves any more: the other way then.
      const now = (await phone.nodes()).map((one) => one.box.join()).join(' ');
      if (now === last) way = -way;
      last = now;
    }
  }
  throw new Error(`Not on this page: ${query}`);
}
/** Closes a sheet by its button; the dimmed page behind it has the same name. */
const closeSheet = () => tap('Close', { last: true });

/** What only prepares a part, tried once more when a busy phone scrolls on or the driver drops out. */
const prepare = (task) => task().catch(async (error) => {
  console.log(`${error.message}; once more`);
  await restart();
  await task();
});
const wear = (look) => prepare(() => setLook(look));
/** A step that starts at the top of Nutrition, whatever the one before left behind. */
const step = (name, task) => part(name, async () => {
  if (!(await has('Weigh in')) && !(await has('Weighed in'))) {
    if (await has(isTab('Nutrition'))) await tap(isTab('Nutrition'));
    await sleep(800);
  }
  await toTop();
  await task();
});

/** A card of Eat again, brought into the middle of the screen. */
async function again(name) {
  const card = (node) => new RegExp(`^(Add|Added) ${name}, `).test(node.desc);
  const first = await reveal((node) => /^(Add|Added) .+ calories, /.test(node.desc), { top: 100 });
  const { y } = inDp(first);
  for (let look = 0; look < 16; look++) {
    const node = await has(card);
    const at = node && inDp(node);
    if (at && at.left >= 4 && at.right <= view.width - 4) return phone.settled(card);
    // From wherever the row was left, to its start, and then along it.
    const [from, to] = look < 4 ? [0.35, 0.85] : [0.75, 0.35];
    await shell(stroke(view.width * from, y, view.width * to, y, 8));
    await sleep(700);
  }
  throw new Error(`Not in Eat again: ${name}`);
}
const twiceAtOnce = ({ x, y }) => shell(`input tap ${Math.round(x)} ${Math.round(y)} & input tap ${Math.round(x)} ${Math.round(y)}; wait`);

// ---- Food ----

async function food() {
  await setScreen(780, 1688, 320);
  await signIn();
  await nutrition();

  await step('opens with what is left, the week and the macros', async () => {
    await shows(1030);
    await find('870');
    await find('kcal left');
    await find('54%');
    await find('Protein, 40 of 140 grams, 100 g left');
    await find('Carbs, 140 of 210 grams, 70 g left');
    await find('Fat, 18 of 60 grams, 42 g left');
    const { nutritionTrend } = await ask('/analytics', { range: '30d', cadence: 'all', dateKey: today() });
    const sinceMonday = (new Date(`${today()}T12:00:00Z`).getUTCDay() + 6) % 7;
    for (let ago = sinceMonday; ago > 0; ago--) {
      const { calories } = nutritionTrend.find((one) => one.dateKey === dayKey(-ago));
      await find(`${weekday(dayKey(-ago))}, ${shortDate(dayKey(-ago))}, ${calories ? `${count(calories)} calories, ${calories > 1900 ? 'over your goal' : 'goal kept'}` : 'nothing logged'}`);
    }
    await find('Today, 1,030 calories, so far');
    await shot('opened');
  });

  await step('a food with two servings', async () => {
    writes.length = 0;
    await tap('Add food');
    await find('Quick add');
    await phone.fill('Search foods', 'Eggs on toast');
    await phone.key('KEYCODE_ENTER');
    await sleep(600);
    await tap('Eggs on toast', { last: true });
    for (let press = 0; press < 4; press++) await tap('More servings');
    await find('820 kcal · 1 plate');
    await shot('two-servings');
    await tap(`Add to ${mealNow()}`);
    await until('the food on the server', () => sent('/nutrition/logs').length === 1);
    await closeSheet();
    await gone('Quick add');
    await shows(1850);
    await agree(1850);
    equal(sent('/nutrition/logs').length, 1, 'times it was sent');
    equal(sent('/nutrition/logs')[0][2].servingLabel, '2 × 1 plate', 'its servings');
    equal(sent('/nutrition/logs')[0][2].calories, 820, 'its calories');
    await find('50');
    await find('97%');
    await shot('nearly-full');
  });

  await step('a saved meal goes over the goal', async () => {
    writes.length = 0;
    await tap(await again('Workday breakfast').then(() => /^Add Workday breakfast, /));
    await find(/^Add Workday breakfast, 560 calories, 2 foods$/);
    await shot('meal-again', 300);
    await toTop();
    await shows(2410);
    await agree(2410);
    equal(sent('/nutrition/logs').length, 2, 'foods that were sent');
    check(sent('/nutrition/logs').every(([, , log]) => log.mealType === 'breakfast'), 'a breakfast goes to breakfast');
    await find('510');
    await find('kcal over');
    await find('127%');
    await find('Today, 2,410 calories, over your goal');
    await shot('over');
  });

  await nutrition();
  await step('a favorite, tapped twice at once, is added once', async () => {
    await twiceAtOnce(await again('Protein shake'));
    await shot('favorite-tick', 100);
    await toTop();
    await shows(1210);
    await agree(1210);
    equal(sent('/nutrition/logs').length, 1, 'times it was sent');
  });

  await step('everything from yesterday, once, and then it is done', async () => {
    writes.length = 0;
    const before = await day(dayKey(-1));
    const total = sum(before.logs, (log) => log.calories);
    await again('Same as yesterday');
    const card = await find(`Add Same as yesterday, ${count(total)} calories, ${before.logs.length} foods`);
    await twiceAtOnce(card);
    await find(`Added Same as yesterday, ${count(total)} calories, ${before.logs.length} foods`);
    await shot('yesterday-done');
    await sleep(2000);
    await tap(/^Added Same as yesterday/);
    await toTop();
    await shows(1210 + total);
    await agree(1210 + total);
    equal(writes.filter(([, path]) => path === '/nutrition/logs/copy-yesterday').length, 1, 'copies the server was asked for');
    equal((await day()).logs.length, 3 + before.logs.length, 'entries of the day');
  });

  await nutrition();
  await step('a meal opens to its foods, and one of them is deleted', async () => {
    await reveal(/^Breakfast, 420 calories$/);
    await shot('meals');
    await tap(/^Breakfast, 420 calories$/);
    await reveal('Delete Oats and banana');
    await find('P 20 · C 70 · F 9');
    await shot('meal-open');
    await tap('Delete Oats and banana');
    await find('Delete Oats and banana?');
    await tap(/^cancel$/i);
    await gone('Delete Oats and banana?');
    await tap('Delete Oats and banana');
    await tap(/^delete$/i);
    await find('Breakfast, nothing yet');
    await toTop();
    await shows(610);
    await agree(610);
    equal(writes.filter(([method]) => method === 'DELETE').length, 1, 'deletes that were sent');
    await reveal('Add to Dinner');
    await tap('Add to Dinner');
    await find('Add food');
    await find('Quick add');
    await tap(/^Quick add Protein shake$/);
    await closeSheet();
    await reveal(/^Dinner, 180 calories$/);
    check(true, 'the + of a meal adds to that meal');
  });

  await nutrition();
  await step('another day and back', async () => {
    const key = dayKey(-1);
    const eaten = await eatenOn(key);
    const label = `${weekday(key)}, ${shortDate(key)}`;
    const inWeek = weekday(today()) !== 'Mon';
    if (inWeek) await tap((node) => node.desc.startsWith(`${label}, `) && node.clickable);
    else {
      await tap(/Choose another day$/);
      await tap(`${label}, ${key.slice(0, 4)}`);
    }
    await shows(eaten);
    const logged = await until('its meals', async () => (await has('Loading')) ? null : day(key));
    await shot('yesterday');
    const lunch = logged.logs.filter((log) => log.mealType === 'lunch');
    await reveal(`Lunch, ${count(sum(lunch, (log) => log.calories))} calories`);
    await again('Same as the day before');
    await toTop();
    await tap(/Choose another day$/);
    await find('Jump to Today');
    await shot('calendar');
    await tap('Jump to Today');
    await shows(1030);
    check(true, 'the calendar leads back to today');

    // Months ago, before the days the page already knows.
    await tap(/Choose another day$/);
    await find('Jump to Today');
    for (let month = 0; month < 5; month++) { await tap('Previous month'); await sleep(300); }
    const old = dayKey(-150);
    await tap((node) => node.desc === `${weekday(old)}, ${shortDate(old)}, ${old.slice(0, 4)}` || (node.clickable && /^\w{3}, \w{3} 15, \d{4}$/.test(node.desc)));
    await shows(0);
    await find('1,900');
    await shot('months-ago');
    await tap(/Choose another day$/);
    await tap('Jump to Today');
    await shows(1030);
  });

  await step('the targets', async () => {
    await tap('Edit daily targets');
    await find('Save targets');
    await shot('targets');
    await phone.focus(async () => (await phone.nodes()).find((node) => node.type.endsWith('EditText') && node.desc === 'Calories (kcal)'));
    await sleep(400);
    await shell(`input keyevent KEYCODE_MOVE_END ${'67 '.repeat(6)}`);
    await phone.type('1000', { over: true });
    await phone.back();
    await until('the keyboard gone', async () => !(await keyboard()));
    await tap('Save targets');
    await shows(1030, 1000);
    await find('kcal over');
    equal((await ask('/nutrition/targets')).target.calories, 1000, 'the goal on the server');
    equal((await ask('/nutrition/targets')).target.waterMl, 2500, 'the water goal beside it');
  });
}

// ---- Water, weight and the graphs ----

const waterSays = async (ml, goal = 2500) => until(`${count(ml)} of ${count(goal)} ml`, () => has(`${count(ml)} of ${count(goal)} millilitres of water`));
const field = (node) => node.type.endsWith('EditText') && node.desc.startsWith('Weight in ');
const weighing = async () => (await find(field)).text;
const graph = (name) => (node) => node.desc.startsWith(`${name}, `) && inDp(node).bottom - inDp(node).top > 150;
const CALORIES = 'Calories a day';
const weighedToday = async () => (await day()).weightLog;

/** Another calorie goal, as if set on another device. */
async function aimFor(calories) {
  await localRequest({ method: 'PUT', path: '/api/nutrition/targets', query: {}, body: { calories, protein: 140, carbs: 210, fat: 60, waterMl: 2500 } });
  await restart();
  await tap(isTab('Nutrition'));
  await shows(Math.round(await eatenOn(today())), calories);
}

/** A finger runs along a graph. Returns the units read on the way. */
async function along(name) {
  const box = inDp(await reveal(graph(name), { top: 200 }));
  const y = (box.top + box.bottom) / 2;
  const x = (part_) => box.left + 14 + (box.right - box.left - 70) * part_;
  await finger('DOWN', x(0.9), y);
  const seen = [];
  for (const place of [0.8, 0.65, 0.5, 0.35]) {
    await finger('MOVE', x(place), y);
    await sleep(350);
    seen.push((await phone.nodes()).find((node) => /^(kcal, |kg average, |lb average, )/.test(node.text))?.text);
  }
  return { seen, lift: () => finger('UP', x(0.35), y) };
}

/** Frames drawn and late ones while `task` runs, from Android's own count. */
async function drawn(task) {
  await shell(`dumpsys gfxinfo ${APP} reset > /dev/null`);
  await task();
  const text = await shell(`dumpsys gfxinfo ${APP}`);
  const number = (pattern) => Number(text.match(pattern)?.[1] ?? 0);
  return { frames: number(/Total frames rendered: (\d+)/), late: number(/Janky frames: (\d+)/), p50: number(/50th percentile: (\d+)ms/), p90: number(/90th percentile: (\d+)ms/) };
}

async function water() {
  await setScreen(780, 1688, 320);
  await signIn();
  await nutrition();

  await step('water, a glass and a half more, another amount, and back', async () => {
    await reveal('Other amount of water');
    await waterSays(1000);
    await find('1,500 ml to go');
    await shot('water');
    await tap('Add 250 ml of water');
    await waterSays(1250);
    await tap('Add 100 ml of water');
    await waterSays(1350);
    await tap('Add 500 ml of water');
    await waterSays(1850);
    await shot('water-more', 1200);
    await tap('Undo 500 ml of water');
    await waterSays(1350);
    await tap('Undo 100 ml of water');
    await waterSays(1250);
    await reveal('Other amount of water');
    await tap('Other amount of water');
    await find(/^Jug/);
    await phone.focus(async () => (await phone.nodes()).find((node) => node.type.endsWith('EditText') && node.desc === 'Amount (ml)'));
    await phone.type('1330');
    await shot('water-other');
    await phone.back();
    await until('the keyboard gone', async () => !(await keyboard()));
    await tap('Add 1330 ml');
    await waterSays(2580);
    await find('Goal reached');
    await shot('water-full', 1500);
    await until('the water on the server', async () => (await day()).summary.waterMl === 2580, 20_000);
    await sleep(2500);
    await waterSays(2580);
    equal((await day()).waterLogs.length, 6, 'entries on the server');
    check(!(await has(/^Undo 1 L/)), 'Undo names the last amount');
  });

  await step('the waves move only while they are seen', async () => {
    await reveal('Add 250 ml of water');
    await sleep(1500);
    const seen = await drawn(() => sleep(3000));
    await toTop();
    const away = await drawn(() => sleep(3000));
    await reveal('Add 250 ml of water');
    await tap(isTab('Plans'));
    await sleep(2000);
    const other = await drawn(() => sleep(3000));
    await tap(isTab('Nutrition'));
    await sleep(1500);
    const back = await drawn(() => sleep(3000));
    note(`frames in 3 s: ${seen.frames} in sight, ${away.frames} at the top of the page, ${other.frames} on another tab, ${back.frames} back again`);
    check(seen.frames > 45 && back.frames > 45, 'they move in sight');
    check(away.frames < 15 && other.frames < 15, 'nothing is drawn while they are out of sight');
  });

  await step('scrolling past the water costs no more than past a still one', async () => {
    const scrolling = async () => {
      await toTop();
      return drawn(async () => {
        for (let round = 0; round < 4; round++) {
          // In one go: a pause would let the waves start again and count what they draw by themselves.
          const [down, up] = [[640, 240], [240, 640]].map(([from, to]) => stroke(view.width - 7, from, view.width - 7, to, 14));
          await shell([down, down, down, up, up, up].join('; '));
        }
      });
    };
    // In turns and each on a fresh app, so that neither has the better moment.
    const rounds = { 1: [], 0: [] };
    let rests;
    for (const scale of [1, 0, 1, 0]) {
      await shell(`settings put global transition_animation_scale ${scale}`);
      await restart();
      await tap(isTab('Nutrition'));
      await find(BADGE);
      await sleep(1500);
      await reveal('Add 250 ml of water');
      await sleep(1000);
      if (!scale && !rests) {
        rests = await drawn(() => sleep(3000));
        await shot('water-still');
      }
      rounds[scale].push(await scrolling());
    }
    await shell('settings put global transition_animation_scale 1');
    const best = (list) => list.reduce((a, b) => (b.p50 < a.p50 ? b : a));
    const [moving, still] = [best(rounds[1]), best(rounds[0])];
    note(`half of the frames under, with waves ${rounds[1].map((one) => one.p50).join(' and ')} ms, without ${rounds[0].map((one) => one.p50).join(' and ')} ms`);
    const tell = ({ frames, late, p50, p90 }) => `${frames} frames, ${late} late, half under ${p50} ms, 90% under ${p90} ms`;
    note(`with waves: ${tell(moving)}`);
    note(`with the phone's animations off: ${tell(still)}; ${rests.frames} frames in 3 s at rest`);
    check(rests.frames < 15, 'with animations off the waves rest');
    check(moving.p50 <= still.p50 * 1.25 + 4, 'a frame with waves takes no longer than one without');
    await restart();
    await tap(isTab('Nutrition'));
    await find(BADGE);
  });

}

async function graphs() {
  await setScreen(780, 1688, 320);
  await signIn();
  await nutrition();
  const weighIns = (await ask('/body/weight', { range: '90d' })).weightLogs;
  const last = weighIns.at(-1).weightKg;
  await step('a weigh-in by steps, taken back, and one that is typed', async () => {
    equal(await weighing(), last.toFixed(1), 'it starts from the last weigh-in');
    await tap('Less weight');
    await tap('Less weight');
    await tap('More weight');
    equal(await weighing(), (last - 0.1).toFixed(1), 'after two steps down and one up');
    await shot('weigh-in');
    await tap('Save weigh-in');
    await find('Weighed in');
    await until('the weigh-in on the server', async () => Math.abs(((await weighedToday())?.weightKg ?? 0) - (last - 0.1)) < 0.001);
    await shot('weighed-in');
    await tap('Undo this weigh-in');
    await find('Weigh in');
    await until('it is gone from the server', async () => !(await weighedToday()));
    equal(await weighing(), (last - 0.1).toFixed(1), 'the number stays to be corrected');
    await phone.focus(async () => (await phone.nodes()).find(field));
    await until('the keyboard', keyboard);
    await sleep(900);
    await shell(`input keyevent KEYCODE_MOVE_END ${'67 '.repeat(7)}`);
    await phone.type('72.4', { over: true });
    const keys = await keyboard();
    check(inDp(await find(field)).bottom <= keys + 1, 'the field is above the keyboard');
    await shot('weigh-in-typed', 0);
    await phone.key('KEYCODE_ENTER');
    await find('Weighed in');
    await until('the typed one on the server', async () => (await weighedToday())?.weightKg === 72.4);
    equal(sent('/body/weight').length, 2, 'weigh-ins that were sent');
    equal(writes.filter(([method, path]) => method === 'DELETE' && path.startsWith('/body/weight/')).length, 1, 'removals that were sent');
    // A correction, and Undo brings the first one back.
    await tap('More weight');
    await tap('Save weigh-in');
    await until('the correction on the server', async () => (await weighedToday())?.weightKg === 72.5);
    await tap('Undo this weigh-in');
    await until('the first one again', async () => (await weighedToday())?.weightKg === 72.4);
    equal(await weighing(), '72.4', 'what the row shows');
  });

  await nutrition();
  await step('calories: this week, a finger, and every range', async () => {
    await reveal(graph(CALORIES), { top: 200 });
    const { nutritionTrend } = await ask('/analytics', { range: '90d', cadence: 'all', dateKey: today() });
    const week = nutritionTrend.slice(-8, -1).filter((one) => one.calories > 0);
    await find(count(sum(week, (one) => one.calories) / week.length));
    await find('kcal a day, this week');
    // In this world they are the same, so one line names both.
    await find(/^Your goal, you burn 1,\d00$/);
    await shot('calories-30');
    const { seen, lift } = await along(CALORIES);
    note(`the finger read ${seen.join(' | ')}`);
    check(new Set(seen).size === 4 && seen.every((text) => text?.startsWith('kcal, ')), 'four different days under the finger');
    const key = nutritionTrend.find((one) => seen.at(-1) === `kcal, ${shortDate(one.dateKey)}`);
    await find(count(key.calories));
    await shot('calories-finger', 0);
    await lift();
    await find('kcal a day, this week');
    for (const [name, spoken] of [['90 days', '90 days'], ['All time', 'All time'], ['30 days', '30 days']]) {
      // Not through the bar that lies above the page.
      await reveal(name);
      await tap(name);
      await find((node) => node.desc.startsWith(`${CALORIES}, ${spoken}.`));
      check((await find(name)).checked, `${name} is chosen`);
      await shot(`calories-${spoken.split(' ')[0].toLowerCase()}`);
    }
  });

  await step('what you burn, as a goal', async () => {
    await aimFor(1500);
    await reveal(graph(CALORIES), { top: 200 });
    await find('Your goal');
    await find('What you burn');
    await shot('calories-two-lines');
    const tile = await reveal(/^You burn about [\d,]+ a day$/);
    note(tile.text);
    const button = await find(/^Use [\d,]+ calories as your goal$/);
    const suggested = Number(button.desc.match(/[\d,]+/)[0].replaceAll(',', ''));
    await tap(/^Use [\d,]+ calories as your goal$/);
    await find('Goal set');
    await until('the goal on the server', async () => (await ask('/nutrition/targets')).target.calories === suggested);
    equal((await ask('/nutrition/targets')).target.protein, 140, 'the protein goal beside it');
    await shot('burn-as-goal');
  });

  await nutrition();
  await step('weight: a target below, above and at the weight', async () => {
    await reveal(graph(CALORIES), { top: 200 });
    await tap((node) => node.desc === 'Weight' && node.clickable);
    await find('kg, 7-day average');
    await shot('weight-no-target');
    const { seen, lift } = await along('Weight');
    note(`the finger read ${seen.join(' | ')}`);
    check(new Set(seen).size === 4 && seen.every((text) => text?.startsWith('kg average, ')), 'four different days under the finger');
    await shot('weight-finger', 0);
    await lift();
    const aim = async (kg, from) => {
      await reveal(/^(Set a target weight|Target .+ Edit)$/);
      await tap(/^(Set a target weight|Target .+ Edit)$/);
      await find('Save target');
      for (const [name, text] of [['Target weight (kg)', kg], ['Starting weight (kg)', from]]) {
        await phone.focus(async () => (await phone.nodes()).find((node) => node.type.endsWith('EditText') && node.desc === name));
        await sleep(400);
        await shell(`input keyevent KEYCODE_MOVE_END ${'67 '.repeat(8)}`);
        await phone.type(text, { over: true });
      }
      await phone.back();
      await until('the keyboard gone', async () => !(await keyboard()));
      await shot(`target-sheet-${kg}`);
      await tap('Save target');
      await gone('Save target');
    };
    await aim('70.0', '78');
    await reveal(graph('Weight'), { top: 200 });
    const sentence = await find(/kg to go, around /);
    note(sentence.text);
    await shot('weight-target-below');
    await aim('76', '72');
    await reveal(graph('Weight'), { top: 200 });
    await find(/^[\d.]+ kg to go$/);
    check(!(await has(/around/)), 'no date when the weight goes the other way');
    await shot('weight-target-above');
    await aim('72.5', '72.5');
    await reveal(graph('Weight'), { top: 200 });
    await find('Holding your target');
    await shot('weight-target-at');
    await aim('70.0', '78');
    for (const [name, spoken] of [['90 days', '90 days'], ['All time', 'All time'], ['30 days', '30 days']]) {
      await reveal(name);
      await tap(name);
      await find((node) => node.desc.startsWith(`Weight, ${spoken}.`));
      await shot(`weight-${spoken.split(' ')[0].toLowerCase()}`);
    }
    await reveal(/^Target 70 kg/);
    await find(/^\d+% from 78 kg · −[\d.]+ kg a week$/);
    await tap((node) => node.desc === 'Calories' && node.clickable);
    await reveal(/^You burn about/);
    await find(/loses 0\.5 kg a week/);
    await shot('burn-with-target');
  });

  await step('in pounds', async () => {
    await localRequest({ method: 'PUT', path: '/api/preferences', query: {}, body: { weightUnit: 'lb' } });
    await restart();
    await tap(isTab('Nutrition'));
    await find(BADGE);
    await until('pounds', async () => (await weighing()) === (last * 2.20462262185).toFixed(1));
    const before = Number(await weighing());
    await tap('Less weight');
    equal(await weighing(), (before - 0.1).toFixed(1), 'a step is a tenth of a pound');
    await shot('weigh-in-lb');
    await tap('Save weigh-in');
    await until('kilograms on the server', async () => Math.abs(((await weighedToday())?.weightKg ?? 0) * 2.20462262185 - (before - 0.1)) < 0.01);
    await reveal(graph(CALORIES), { top: 200 });
    await tap((node) => node.desc === 'Weight' && node.clickable);
    await find('lb, 7-day average');
    await shot('weight-lb');
  });
}

// ---- Without a connection ----

async function offline() {
  await setScreen(780, 1688, 320);
  await signIn();
  await nutrition();
  // Once with a connection, so that everything is on the phone.
  await again('Same as yesterday');
  await toTop();
  const before = await day(dayKey(-1));
  const fromYesterday = sum(before.logs, (log) => log.calories);
  let total = 1030;

  await step('food added and deleted offline counts at once', async () => {
    writes.length = 0;
    await disconnect();
    await sleep(800);
    await tap(await again('Protein shake').then(() => /^Add Protein shake, /));
    total += 180;
    await toTop();
    await shows(total);
    await tap(await again('Big lunch').then(() => /^Add Big lunch, /));
    total += 770;
    await toTop();
    await shows(total);
    await twiceAtOnce(await again('Same as yesterday'));
    total += fromYesterday;
    await find(/^Added Same as yesterday/);
    await toTop();
    await shows(total);
    await shot('offline-food');
    await reveal(/^Lunch, /);
    await tap(/^Lunch, /);
    await reveal('Delete Chicken wrap');
    await tap('Delete Chicken wrap');
    await tap(/^delete$/i);
    await gone('Delete Chicken wrap?');
    total -= 560;
    await reveal('Delete Rice and lentils');
    await tap('Delete Rice and lentils');
    await tap(/^delete$/i);
    await gone('Delete Rice and lentils?');
    total -= 610;
    await toTop();
    await shows(total);
    equal(writes.length, 0, 'writes that reached the server');
  });

  await step('a food from the list, offline', async () => {
    await tap('Add food');
    await find('Quick add');
    await tap('Quick add Eggs on toast');
    await sleep(900);
    await closeSheet();
    total += 410;
    await shows(total);
  });

  await step('water and weight offline', async () => {
    await reveal('Add 500 ml of water');
    await tap('Add 500 ml of water');
    await waterSays(1500);
    await tap('Add 250 ml of water');
    await waterSays(1750);
    await tap('Undo 250 ml of water');
    await waterSays(1500);
    await toTop();
    await tap('More weight');
    await tap('Save weigh-in');
    await find('Weighed in');
    await tap('Undo this weigh-in');
    await find('Weigh in');
    check(!(await has(/^(ok|cancel|delete)$/i)), 'nothing was asked');
    await tap('More weight');
    await tap('Save weigh-in');
    await find('Weighed in');
    await shot('offline-weighed');
  });

  await step('another day offline, and still there after the app was killed', async () => {
    const key = dayKey(-1);
    if (weekday(today()) !== 'Mon') {
      await tap((node) => node.desc.startsWith(`${weekday(key)}, ${shortDate(key)}, `) && node.clickable);
      await shows(fromYesterday);
      await shot('offline-yesterday');
      await tap((node) => node.desc.startsWith('Today, ') && node.desc.includes('calories') && node.clickable);
      await shows(total);
    }
    await restart();
    await tap(isTab('Nutrition'));
    await shows(total, 1900, 30_000);
    await find('Weighed in');
    await reveal('Add 500 ml of water');
    await waterSays(1500);
    equal(writes.length, 0, 'writes that reached the server');
  });

  await step('back online, the server holds exactly the same', async () => {
    const weight = Number(await toTop().then(weighing));
    await connect();
    await phone.key('KEYCODE_HOME');
    await sleep(1500);
    await launch();
    await until('everything sent', async () => Math.round(await eatenOn(today())) === Math.round(total) && (await weighedToday()), 90_000);
    await sleep(5000);
    const { logs, summary, weightLog } = await day();
    note(`sent: ${writes.map(([method, path]) => `${method} ${path.replace(/[0-9a-f-]{36}/, 'id')}`).join(', ')}`);
    // The shake, the apple of the lunch whose wrap was deleted, yesterday's food and the eggs; the lentils of before are gone.
    equal(logs.length, 1 + 1 + 1 + before.logs.length + 1, 'entries of the day');
    equal(sent('/nutrition/logs').length, 3 + before.logs.length, 'foods that were sent');
    equal(new Set(logs.map((log) => log.id)).size, logs.length, 'entries, each once');
    check(!logs.some((log) => log.name === 'Rice and lentils' && log.calories === 610), 'the deleted one is gone');
    equal(summary.waterMl, 1500, 'water');
    equal(sent('/nutrition/water').length, 1, 'waters that were sent');
    equal(sent('/body/weight').length, 1, 'weigh-ins that were sent');
    check(Math.abs(weightLog.weightKg - weight) < 0.001, `the weight is ${weight}`);
    await shows(total);
    await find('Weighed in');
    await shot('synced');
    // The server could have copied yesterday itself; the card knows that it is all here.
    await again('Same as yesterday');
    await find(/^Added Same as yesterday/);
    await sleep(1500);
    equal((await day()).logs.length, logs.length, 'entries after looking again');
  });

  await step('a slow server never doubles or loses a tap', async () => {
    await nutrition();
    slow.ms = 1500;
    await twiceAtOnce(await again('Protein shake'));
    await toTop();
    await shows(1210, 1900, 4000);
    await again('Same as yesterday');
    await tap(/^Add Same as yesterday/);
    await toTop();
    await shows(1210 + fromYesterday, 1900, 20_000);
    slow.ms = 0;
    await agree(1210 + fromYesterday);
    equal((await day()).logs.length, 3 + before.logs.length, 'entries of the day');
  });
}

// ---- How it looks ----

/** The states of the approved pictures, in their order. */
async function pictures(name, { all = true } = {}) {
  await toTop();
  await shot(`${name}_nutrition`);
  if (all) {
    const over = (await ask('/analytics', { range: '30d', cadence: 'all', dateKey: today() })).nutritionTrend.slice(-7, -1).filter((one) => one.calories > 1900).at(-1);
    const node = over && await has((one) => one.desc.startsWith(`${weekday(over.dateKey)}, ${shortDate(over.dateKey)}, `) && one.clickable);
    if (node) {
      await phone.tapAt(node.x, node.y);
      await sleep(1800);
      await shot(`${name}_past`);
      await tap((one) => one.desc.startsWith('Today, ') && one.desc.includes('calories') && one.clickable);
      await sleep(1500);
    }
  }
  // With large text the meals are taller than the screen, and Snacks pushes Breakfast off the top.
  await reveal(/^Snacks, /);
  await reveal(/^Breakfast, /, { up: true });
  await tap(/^Breakfast, /);
  await sleep(600);
  await shot(`${name}_meal`);
  await reveal('Other amount of water');
  await sleep(1200);
  await shot(`${name}_water`);
  const foot = await reveal(/^(You burn about|What you burn$)/);
  check(foot, 'the tile under the calories');
  await shot(`${name}_graph`);
  await reveal((node) => node.desc === 'Weight' && node.clickable);
  await tap((node) => node.desc === 'Weight' && node.clickable);
  await reveal(/^(Set a target weight|Target .+ Edit)$/);
  await shot(`${name}_weight`);
  await reveal((node) => node.desc === 'Calories' && node.clickable);
  await tap((node) => node.desc === 'Calories' && node.clickable);
}

/** A target of 70 kg, kept on the phone for every picture after it. */
const aimAt70 = () => prepare(async () => {
  await nutrition();
  await reveal(graph(CALORIES), { top: 200 });
  await tap((node) => node.desc === 'Weight' && node.clickable);
  if ((await reveal(/^(Set a target weight|Target .+ Edit)$/)).desc.startsWith('Target')) return;
  await tap('Set a target weight');
  await find('Save target');
  await phone.focus(async () => (await phone.nodes()).find((node) => node.type.endsWith('EditText') && node.desc === 'Target weight (kg)'));
  // The hint is 70, which the driver cannot tell from a typed one.
  await phone.type('70.0');
  await phone.back();
  await until('the keyboard gone', async () => !(await keyboard()));
  await tap('Save target');
  await gone('Save target');
});

const looks = (you) => async () => {
  await setScreen(780, 1688, 320);
  await signIn();
  await aimAt70();
  for (const dark of [true, false]) {
    const name = `390_${you ? 'materialyou' : 'plain'}_${dark ? 'dark' : 'light'}`;
    await part(name, async () => {
      await wear({ dark, you });
      await nutrition();
      await pictures(name);
      await localRequest({ method: 'POST', path: '/api/nutrition/logs', query: {}, body: { dateKey: today(), mealType: 'dinner', name: 'Feast', calories: 1064, protein: 66, carbs: 125, fat: 49 } });
      await restart();
      await tap(isTab('Nutrition'));
      await shows(2094);
      await sleep(1200);
      await shot(`${name}_over`);
      await aimFor(1500);
      await reveal(graph(CALORIES), { top: 200 });
      await shot(`${name}_two-lines`);
    });
  }
};

async function begin() {
  await setScreen(780, 1688, 320);
  await signIn();
  await wear({ dark: true, you: true });
  await aimAt70();
}

async function sizes() {
  await begin();
  for (const [name, ...size] of [['small-360x640', 720, 1280, 320], ['narrow-320x640', 640, 1280, 320], ['large-411x914', 1080, 2400, 420]]) {
    await part(name, async () => {
      await setScreen(...size);
      await nutrition();
      await pictures(name);
    });
  }
}

async function text() {
  await begin();
  await part('text at 1.3, on a small phone and a normal one', async () => {
    await shell('settings put system font_scale 1.3');
    await sleep(2500);
    for (const [name, ...size] of [['small-360x640_font-1.3', 720, 1280, 320], ['390_font-1.3', 780, 1688, 320]]) {
      await setScreen(...size);
      await nutrition();
      await pictures(name, { all: false });
    }
    await shell('settings put system font_scale 1.0');
    await sleep(2000);
  });
}

async function fresh() {
  await setScreen(780, 1688, 320);
  await signIn();
  await wear({ dark: true, you: true });
  await part('a new account', async () => {
    // Not even today's food, and no target chosen.
    await open('empty');
    const { logs, waterLogs } = await day();
    for (const log of logs) await localRequest({ method: 'DELETE', path: `/api/nutrition/logs/${log.id}`, query: {} });
    for (const log of waterLogs) await localRequest({ method: 'DELETE', path: `/api/nutrition/water/${log.id}`, query: {} });
    writes.length = 0;
    await restart();
    await tap(isTab('Nutrition'));
    await shows(0);
    await sleep(1000);
    await shot('new_nutrition');
    const empty = await find(field);
    check(!empty.text || empty.text === empty.hint, 'no weight is made up for somebody who never weighed in');
    await reveal('Saved meals');
    await reveal(/^Snacks, nothing yet$/);
    await shot('new_meals');
    await reveal('Other amount of water');
    await waterSays(0);
    await shot('new_water');
    await reveal('No full day logged yet');
    await reveal(/^Not enough data yet, 0 of 10 days logged$/);
    await shot('new_graph');
    await tap((node) => node.desc === 'Weight' && node.clickable);
    await find('No weigh-in yet');
    await shot('new_weight');
    await toTop();
    await tap('More weight');
    equal(await weighing(), '70.0', 'the first step');
    await tap('Save weigh-in');
    await find('Weighed in');
    await until('the first weigh-in on the server', weighedToday);
    await reveal(graph('Weight'), { top: 200 });
    await find('first weigh-in');
    await shot('new_first-weight');
    await reveal('Set a target weight');
    await shot('new_first-weight-target');
  });
}

await run({ food, water, graphs, offline, you: looks(true), plain: looks(false), sizes, text, fresh });

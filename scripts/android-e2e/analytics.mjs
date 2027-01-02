// Analytics on the emulator, one part per emulator: `map` chooses days and weeks by tap, slide and calendar,
// `graphs` puts a finger on both graphs in every range and holds them against Today, `page` reads how it
// went, the collections and what was written, `worlds` are the accounts with little in them. `you`, `plain`,
// `sizes` and `text` take the pictures. Every number is compared with what the server answers.
import { localRequest } from './backend.mjs';
import { check, connect, disconnect, equal, finger, inDp, isTab, note, open, openTile, restart, reveal as revealOnToday, run, setLook, setScreen, signIn, step as part, stroke, until, view } from './driver.mjs';
import * as phone from './phone.mjs';
import { WRITTEN, ask, dayKey, slow, today } from './world.mjs';

const { find, gone, has, launch, shell, shot, sleep, tap } = phone;

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const WEEKDAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const count = (value) => Math.round(Math.abs(value)).toLocaleString('en-US');
const signed = (value) => (Math.round(value) === 0 ? '0' : `${value > 0 ? '+' : '−'}${count(value)}`);
const sum = (list, of) => list.reduce((total, one) => total + of(one), 0);
const mean = (list) => (list.length ? sum(list, (value) => value) / list.length : null);
const percent = (rate) => (rate === null ? '—' : `${rate >= 100 ? 100 : Math.min(99, Math.round(rate))}%`);
const shortDate = (key) => `${MONTHS[Number(key.slice(5, 7)) - 1]} ${Number(key.slice(8))}`;
const weekday = (key) => WEEKDAYS[new Date(`${key}T12:00:00Z`).getUTCDay()];
const fullDate = (key) => `${weekday(key)}, ${shortDate(key)}`;
const plus = (key, days) => new Date(Date.parse(`${key}T12:00:00Z`) + days * 86_400_000).toISOString().slice(0, 10);
const mondayOf = (key) => plus(key, -((new Date(`${key}T12:00:00Z`).getUTCDay() + 6) % 7));

/** What the server says, as the page asks it. */
const figures = (range = '90d', { collectionId, dateKey = today() } = {}) => ask('/analytics', { range, dateKey, ...(collectionId ? { collectionId } : {}) });
const rates = (points) => points.flatMap((point) => (point.completionRate === null ? [] : [point.completionRate]));

// ---- Moving around ----

async function analytics(world = 'full', notes) {
  await open(world, notes);
  await show();
}
async function show() {
  await openTile('Analytics');
  await find('90-day consistency');
  await find(MAP);
  await sleep(1200);
}
/** One stroke up or down beside the cards: a busy phone can take a stroke that starts on a button for a tap. */
const pull = async (by) => {
  const from = by < 0 ? view.height * 0.72 : view.height * 0.3;
  await shell(stroke(view.width - 6, from, view.width - 6, from + by, 8));
  await sleep(500);
};
const TITLE = (node) => node.text === 'Analytics' && node.y < view.height * view.scale * 0.5;
async function toTop() {
  for (let look = 0; look < 16; look++) {
    const title = await has(TITLE);
    if (title && inDp(title).top > 20) return sleep(300);
    await pull(title ? 90 : 300);
  }
  throw new Error('The top of the page does not come');
}
/** Scrolls until it stands between `top` and the bar. */
async function reveal(query, { top = 90 } = {}) {
  const floor = view.height - 104;
  let way = -1;
  let last = '';
  for (let look = 0; look < 40; look++) {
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
/** What only prepares a part, tried once more when a busy phone scrolls on or the driver drops out. */
const prepare = (task) => task().catch(async (error) => {
  console.log(`${error.message}; once more`);
  await restart();
  await task();
});
const wear = (look) => prepare(() => setLook(look));
/** A step that starts at the top of Analytics, whatever the one before left behind. */
const step = (name, task) => part(name, async () => {
  if (!(await has(/^(Pick a day or week|In your words|How it went|Momentum)$/))) await openTile('Analytics');
  await toTop();
  await task();
});
/** Brought clear of the bar, and tapped. */
const press = async (query) => { await reveal(query); await tap(query); };
const chooseTab = (name) => tap((node) => node.desc === name && node.clickable && !isTab(name)(node));
/** All the time on a graph is in its description, so a part of it is enough to know the rest. */
const graph = (start) => (node) => node.desc.startsWith(start) && inDp(node).bottom - inDp(node).top > 150;

// ---- The map ----

const MAP = /^Consistency heatmap, /;
/** Where a day is on the map, in dp, as the map lays itself out. */
async function placeOf(key) {
  const box = inDp(await find(MAP));
  const first = dayKey(-89);
  const offset = (new Date(`${first}T12:00:00Z`).getUTCDay() + 6) % 7;
  const columns = Math.ceil((offset + 90) / 7);
  const size = Math.min(22, (box.right - box.left - 18 - (columns - 1) * 3) / columns);
  const slot = offset + Math.round((Date.parse(key) - Date.parse(first)) / 86_400_000);
  return { x: box.left + 18 + Math.floor(slot / 7) * (size + 3) + size / 2, y: box.top + (slot % 7) * (size + 3) + size / 2 };
}
async function tapDay(key) {
  // Of a map that is partly off the screen the phone reports only the rest.
  await toTop();
  const { x, y } = await placeOf(key);
  await phone.tapAt(x * view.scale, y * view.scale);
}
const counts = (points) => [
  `${count(sum(points, (point) => point.doneCount))} done`, `${count(sum(points, (point) => point.semiDoneCount))} semi`, `${count(sum(points, (point) => point.notDoneCount))} missed`,
];
const worth = (points) => `${signed(sum(points, (point) => point.delta))} point${Math.abs(sum(points, (point) => point.delta)) === 1 ? '' : 's'}`;
const scoreOf = (points) => percent(sum(points, (point) => point.totalWeight) ? (sum(points, (point) => point.earnedWeight) * 100) / sum(points, (point) => point.totalWeight) : null);

/** The card says what the server says about these days. */
async function says(name, points, { food, weights, mode = 'day' } = {}) {
  await reveal(name);
  for (const words of [worth(points), ...counts(points)]) await find(words);
  await until(`${scoreOf(points)} on the badge`, () => has(scoreOf(points)));
  if (food) {
    const eaten = mean(food.filter((day) => day.calories > 0).map((day) => day.calories));
    const weight = weights.at(-1)?.weightKg;
    const words = [eaten === null ? null : `${mode === 'week' ? 'Average ' : ''}${count(eaten)} kcal`, weight === undefined ? null : `${Number(weight.toFixed(1))} kg`].filter(Boolean).join(', ');
    if (words) await reveal(words);
  }
  check(true, `${name}: ${scoreOf(points)}, ${worth(points)}, ${counts(points).join(', ')}`);
}
const within = (answer, from, to) => {
  const inside = (key) => key >= from && key <= to;
  return { points: answer.points.filter((point) => inside(point.periodKey)), food: answer.nutritionTrend.filter((day) => inside(day.dateKey)), weights: answer.weightSeries.filter((day) => inside(day.dateKey)) };
};
const saysDay = async (answer, key, name = fullDate(key)) => {
  const { points, food, weights } = within(answer, key, key);
  await says(name, points, { food, weights });
};
const saysWeek = async (answer, key, name) => {
  const monday = mondayOf(key);
  const { points, food, weights } = within(answer, monday, plus(monday, 6));
  await says(name ?? (monday === mondayOf(today()) ? 'This week' : `${shortDate(monday)} to ${shortDate(plus(monday, 6))}`), points, { food, weights, mode: 'week' });
};
/** The three facts, held against the server's numbers for everything or one collection. */
async function facts(collectionId) {
  const { points, heatmap } = await figures('90d', { collectionId });
  const [average, lately, before] = [points, points.slice(-30), points.slice(-60, -30)].map((days) => mean(rates(days)));
  const change = Math.round(lately) - Math.round(before);
  await find(`Average: ${percent(average)}, ${change ? `${signed(change)} this month` : 'no change'}`);
  const { streakDays, bestStreakDays } = collectionId
    ? (await ask('/collections', { dateKey: today(), range: 'all' })).collections.find((one) => one.id === collectionId)
    : await ask('/widget/summary', { dateKey: today() });
  await find(`Streak: ${count(streakDays)} day${streakDays === 1 ? '' : 's'}, ${!bestStreakDays ? 'none yet' : streakDays >= bestStreakDays ? 'your best yet' : `best was ${count(bestStreakDays)}`}`);
  await find(`Perfect days: ${rates(points).filter((rate) => rate >= 100).length}, in 90 days`);
  await find(`${heatmap.filter((cell) => cell.level > 0).length} of 90 days with progress`);
  check(true, `the facts: ${percent(average)}, ${streakDays} days`);
}
/** A weekday of the calendar sheet. */
const sheetDay = (key) => (node) => node.desc.startsWith(`${weekday(key).slice(0, 3)}, ${shortDate(key)}, ${key.slice(0, 4)}`) && node.clickable;

async function map() {
  await setScreen(780, 1688, 320);
  await signIn();
  await analytics('full', { note: 'A good day: everything before lunch.', written: true });
  const all = await figures();

  await step('opens with the map and three facts', async () => {
    await facts();
    await shot('opened');
  });

  await step('a tap on a day, and again to let it go', async () => {
    const key = dayKey(-12);
    await tapDay(key);
    await saysDay(all, key);
    await find(WRITTEN.find(([ago]) => ago === 12)[1]);
    await shot('day');
    await tapDay(key);
    await find(/^Average: /);
    await tapDay(today());
    await saysDay(all, today(), 'Today');
    await find('3 open');
    await find('A good day: everything before lunch.');
    await press('Close this day');
    await find(/^Average: /);
  });

  await step('a finger slides over the map, and the page stays still', async () => {
    const keys = [40, 33, 26, 19, 12].map((ago) => dayKey(-ago));
    const before = inDp(await find(MAP));
    const from = await placeOf(dayKey(-47));
    await finger('DOWN', from.x, from.y);
    await finger('MOVE', from.x + 9, from.y + 1);
    for (const key of keys) {
      const { x, y } = await placeOf(key);
      await finger('MOVE', x, y);
      await find(fullDate(key));
    }
    // Further down on the map: also its rows follow.
    const last = plus(mondayOf(keys.at(-1)), 2);
    const end = await placeOf(last);
    await finger('MOVE', end.x, end.y);
    await find(fullDate(last));
    await shot('sliding', 0);
    await finger('UP', end.x, end.y);
    await sleep(600);
    equal(inDp(await find(MAP)).top, before.top, 'where the map stands');
    await saysDay(all, last);
    await press('Close this day');
  });

  await step('a finger that goes up over the map scrolls the page', async () => {
    const at = await placeOf(dayKey(-40));
    const top = inDp(await find(MAP)).top;
    await shell(stroke(at.x, at.y + 60, at.x, at.y - 140, 10));
    await sleep(700);
    const node = await has(MAP);
    check(!node || inDp(node).top < top - 40, 'the page went up');
    check(!(await has('Close this day')), 'no day was chosen');
  });

  await step('the whole week, its days, and back to one', async () => {
    const key = dayKey(-12);
    await tapDay(key);
    await press('Whole week');
    await saysWeek(all, key);
    const monday = mondayOf(key);
    for (let index = 0; index < 7; index++) {
      const day = plus(monday, index);
      await find(`${weekday(day).slice(0, 3)}, ${shortDate(day)}, ${percent(all.points.find((point) => point.periodKey === day).completionRate)}`);
    }
    for (const [ago, text] of WRITTEN) if (mondayOf(dayKey(-ago)) === monday) await find(text);
    await reveal(`${all.heatmap.filter((cell) => cell.level > 0).length} of 90 days with progress`);
    await shot('week');
    const other = plus(monday, 2);
    await tap((node) => node.desc.startsWith(`${weekday(other).slice(0, 3)}, ${shortDate(other)}, `));
    await saysDay(all, other);
    await press('Whole week');
    await press('Just the day');
    await saysDay(all, other);
    await tapDay(today());
    await press('Whole week');
    await saysWeek(all, today(), 'This week');
    await press('Close this week');
  });

  await step('a note older than the newest ones comes from the server', async () => {
    const key = dayKey(-58);
    check(!all.dailyNotes.some((one) => one.dateKey === key), 'it is not among the first answers');
    await tapDay(key);
    await saysDay(all, key);
    await find('Wrote everything down for once.');
    await press('Close this day');
  });

  await step('the calendar: a day, a week, and far before the map', async () => {
    const key = dayKey(-3);
    await press('Pick a day or week');
    await find('Jump to Today');
    await shot('calendar');
    if (!(await has(sheetDay(key)))) await tap('Previous month');
    await tap(sheetDay(key));
    await saysDay(all, key);
    await find('Grateful for: Soup from the neighbours');

    await press('Pick a day or week');
    await tap('Week');
    await tap(/^Inspect /);
    await saysWeek(all, key);
    await shot('calendar-week');

    const old = dayKey(-140);
    await press('Pick a day or week');
    await tap('Day');
    for (let month = 0; month < 7 && !(await has(sheetDay(old))); month++) { await tap('Previous month'); await sleep(300); }
    await tap(sheetDay(old));
    const then = await figures('30d', { dateKey: plus(old, 1) });
    await saysDay(then, old);
    await find('The first weeks are the hardest.');
    check(!then.points.every((point) => point.periodKey >= dayKey(-89)), 'it is older than the map');
    await shot('calendar-old');
    await press('Whole week');
    const monday = mondayOf(old);
    await saysWeek(await figures('30d', { dateKey: plus(monday, 7) }), old);

    await press('Pick a day or week');
    await tap('Jump to Today');
    await find('This week');
    await press('Just the day');
    await find('Today');
    await press('Close this day');
  });

  await step('pounds, and without Nutrition no food or weight', async () => {
    const key = dayKey(-12);
    const { weights: [weighed], food: [{ calories }] } = within(all, key, key);
    await localRequest({ method: 'PUT', path: '/api/preferences', query: {}, body: { weightUnit: 'lb' } });
    await restart();
    await show();
    await tapDay(key);
    await find(fullDate(key));
    if (weighed) await find(new RegExp(`${Number((weighed.weightKg * 2.20462262185).toFixed(1))} lb$`));
    await localRequest({ method: 'PUT', path: '/api/preferences', query: {}, body: { weightUnit: 'kg', nutritionEnabled: false } });
    await restart();
    await show();
    await tapDay(key);
    await find(fullDate(key));
    await sleep(800);
    check(!(await has(/ kcal| kg$| lb$/)), `nothing of its ${calories} calories`);
    await shot('no-nutrition');
    await reveal('In your words');
    check(!(await has(/^(Calories|Weight)$/)), 'and no graph of them');
  });
}

// ---- The graphs ----

const RANGES = [['7 days', '7d', 'in 7 days'], ['90 days', '90d', 'in 90 days'], ['All time', 'all', 'all time'], ['30 days', '30d', 'in 30 days']];

async function graphs() {
  await setScreen(780, 1688, 320);
  await signIn();
  await open('full');

  const onToday = {};
  await part('the index of Today in every range', async () => {
    for (const [spoken] of RANGES) {
      await tap(spoken);
      await sleep(1500);
      // The big number, not those of the paper.
      onToday[spoken] = (await phone.nodes()).filter((node) => /^[\d,]+$/.test(node.text)).sort((a, b) => b.box[3] - b.box[1] - (a.box[3] - a.box[1]))[0].text;
    }
    note(Object.entries(onToday).map(([spoken, figure]) => `${spoken}: ${figure}`).join(', '));
    await show();
  });

  await step('Momentum: the same numbers as on Today, in every range', async () => {
    const recent = (await figures()).points;
    const week = signed(sum(recent.slice(-7), (point) => point.delta));
    for (const [spoken, range, words] of RANGES) {
      await reveal(spoken, { top: 200 });
      await tap(spoken);
      const { points } = await figures(range);
      const figure = count(points.at(-1).index);
      const node = await find(graph(`Momentum, ${spoken}. ${figure}, `));
      equal(figure, onToday[spoken], `${spoken} on Today and here`);
      check((await find(spoken)).checked, `${spoken} is chosen`);
      await find(`${week} since last week`);
      // The pace is that of the last weeks, so it says the same in every range.
      await reveal(`${signed(points.at(-1).index - 100)} ${words}`);
      const [, left, , goal] = node.desc.match(/([\d,]+) more( to reach| to) ([\d,]+)/);
      equal(Number(left.replaceAll(',', '')) + Number(figure.replaceAll(',', '')), Number(goal.replaceAll(',', '')), 'what is left and the index make the target');
      note(`${spoken}: ${figure}, ${node.desc.split('. ').at(-1)} ${(await find(/every week lately$|^Flat lately$/)).text}`);
      await reveal(graph('Momentum, '), { top: 200 });
      await shot(`momentum-${range}`);
    }
  });

  await step('a finger on Momentum', async () => {
    const { points } = await figures('30d');
    const box = inDp(await reveal(graph('Momentum, '), { top: 200 }));
    const y = (box.top + box.bottom) / 2;
    const width = box.right - box.left;
    await finger('DOWN', box.left + width * 0.5, y);
    const seen = [];
    for (const place of [0.44, 0.34, 0.24, 0.14]) {
      await finger('MOVE', box.left + width * place, y);
      await sleep(350);
      const nodes = await phone.nodes();
      const point = points.find((one) => nodes.some((node) => node.text === shortDate(one.periodKey) && inDp(node).top < box.top + 20 && inDp(node).top > box.top - 110));
      check(point, 'a day beside the big number');
      await find(count(point.index));
      await find(point.completionRate === null ? 'nothing scored' : point.delta ? `${signed(point.delta)} that day` : 'no change that day');
      seen.push(point.periodKey);
    }
    await shot('momentum-finger', 0);
    await finger('UP', box.left + width * 0.14, y);
    equal(new Set(seen).size, 4, 'different days under the finger');
    await find('momentum');
  });

  await step('weekdays: the best, one under the finger, and what costs the most', async () => {
    await reveal((node) => node.desc === 'Weekdays' && node.clickable, { top: 60 });
    await chooseTab('Weekdays');
    for (const [spoken, range] of RANGES) {
      await reveal(spoken, { top: 200 });
      await tap(spoken);
      const { weekdayPattern, points, summary } = await figures(range);
      const scored = weekdayPattern.filter((day) => day.avgCompletionRate !== null);
      const best = scored.reduce((top, day) => (day.avgCompletionRate > top.avgCompletionRate ? day : top));
      const hardest = scored.reduce((low, day) => (day.avgCompletionRate < low.avgCompletionRate ? day : low));
      const name = (day) => WEEKDAYS[day.weekday];
      await find(graph(`Weekdays, ${spoken}. ${weekdayPattern.map((day) => `${name(day)} ${percent(day.avgCompletionRate)}`).join(', ')}. ${percent(summary.avgCompletionRate)} on average.`));
      await find(name(best));
      await find('your best day');
      const costs = WEEKDAYS.map((word, index) => {
        const days = points.filter((point) => point.completionRate !== null && new Date(point.periodKey).getUTCDay() === index);
        return { word, points: days.length ? Math.round(sum(days, (point) => point.totalWeight - point.delta) / days.length) : 0 };
      });
      const most = costs.reduce((top, day) => (day.points > top.points ? day : top));
      await reveal(`${most.word} costs you the most`);
      await reveal(`About ${count(most.points)} points every ${most.word}`);
      const box = inDp(await reveal(graph('Weekdays, '), { top: 200 }));
      await shot(`weekdays-${range}`);
      if (range !== '30d') continue;
      const bar = (day) => box.left + 14 + ((box.right - box.left - 68) / 7) * (weekdayPattern.indexOf(day) + 0.5);
      await phone.tapAt(bar(hardest) * view.scale, (box.bottom - 60) * view.scale);
      await find(`${name(hardest)}, ${hardest.sampleDays} days`);
      await find('your hardest day');
      await find(percent(hardest.avgCompletionRate));
      await shot('weekdays-hardest');
      await finger('DOWN', bar(hardest), box.bottom - 60);
      const seen = [];
      for (const day of weekdayPattern) {
        await finger('MOVE', bar(day), box.bottom - 60);
        await sleep(300);
        seen.push((await find((node) => /^\w+day(, \d+ days?)?$/.test(node.text) && inDp(node).top < box.top + 20 && inDp(node).top > box.top - 110)).text.split(',')[0]);
      }
      await finger('UP', bar(weekdayPattern.at(-1)), box.bottom - 60);
      await sleep(400);
      equal(new Set(seen).size, 7, 'weekdays under the finger');
      await find('your best day');
    }
    await reveal((node) => node.desc === 'Momentum' && node.clickable, { top: 60 });
    await chooseTab('Momentum');
  });

  await step('an answer without a connection counts, as on Today', async () => {
    await tap(isTab('Today'));
    // Clear of the bar, which would take the tap.
    await revealOnToday('Vocabulary cards: done');
    await disconnect();
    await sleep(600);
    await tap('Vocabulary cards: done');
    await until('663 on Today', () => has('663'));
    await openTile('Analytics');
    await reveal(graph('Momentum, 30 days. 663, '), { top: 200 });
    await shot('momentum-offline');
    await connect();
    await phone.key('KEYCODE_HOME');
    await sleep(1500);
    await launch();
    await until('the answer on the server', async () => (await figures('30d')).points.at(-1).index === 663, 90_000);
    await sleep(4000);
    await find(graph('Momentum, 30 days. 663, '));
    check(!(await has(graph('Momentum, 30 days. 668, '))), 'it does not count twice');
  });
}

// ---- The rest of the page ----

const collectionsOf = async (range) => (await figures(range)).collectionSummaries;
const streakOf = async (id) => (await ask('/collections', { dateKey: today(), range: 'all' })).collections.find((one) => one.id === id).streakDays;
async function rowOf(one) {
  const streak = await streakOf(one.id);
  return `${one.name}, ${percent(one.avgCompletionRate)}, ${signed(one.netDelta)} point${Math.abs(one.netDelta) === 1 ? '' : 's'}, ${one.goalCount} goals${streak ? `, ${streak} day streak` : ''}`;
}
const cadenceRow = (name, data) => `${name}, ${data.completionRate === null ? 'nothing scored' : percent(data.completionRate)}, ${countsText(data)}`;
const countsText = (data) => [`${count(data.doneCount)} done`, `${count(data.semiDoneCount)} semi`, `${count(data.notDoneCount)} missed`, data.pendingCount ? `${count(data.pendingCount)} open` : null, `${signed(data.delta)} point${Math.abs(data.delta) === 1 ? '' : 's'}`].filter(Boolean).join(', ');
const SHARES = /^(\d+)% done, (\d+)% semi, (\d+)% missed$/;
/** How it went says what the server says; rounding may move one percent, so that they add up to 100. */
async function went(answer) {
  const node = await until('the shares', async () => {
    const found = await has(SHARES);
    const [done, semi, missed] = found?.desc.match(SHARES).slice(1).map(Number) ?? [];
    const { donePercent, semiDonePercent, notDonePercent } = answer.outcomeDistribution;
    return found && [[done, donePercent], [semi, semiDonePercent], [missed, notDonePercent]].every(([shown, exact]) => Math.abs(shown - exact) < 1) && found;
  });
  equal(sum(node.desc.match(SHARES).slice(1).map(Number), (value) => value), 100, 'percent in all');
  for (const [name, cadence] of [['Daily', 'daily'], ['Weekly', 'weekly'], ['Monthly', 'monthly']]) await reveal(cadenceRow(name, answer.summary.cadenceBreakdown[cadence]));
  check(true, node.desc);
}

async function restOfPage() {
  await setScreen(780, 1688, 320);
  await signIn();
  await analytics('full', { note: 'A good day: everything before lunch.', gratitude: 'Good sleep', written: true });

  await step('how it went, in every range, with the numbers behind it', async () => {
    for (const [spoken, range] of RANGES) {
      await reveal('How it went', { top: 60 });
      await reveal(spoken);
      await tap(spoken, { last: true });
      await went(await figures(range));
    }
    const { summary } = await figures('30d');
    const text = countsText(summary.cadenceBreakdown.daily);
    await reveal(cadenceRow('Daily', summary.cadenceBreakdown.daily));
    await tap(/^Daily, /);
    await until('the numbers under the bar', async () => (await phone.nodes()).some((node) => node.text === text));
    await shot('went');
    await tap(/^Daily, /);
  });

  await step('a collection opens its own view, and All goals brings all back', async () => {
    const [feel, study] = await collectionsOf('30d');
    await reveal(await rowOf(study));
    await shot('collections');
    await tap(await rowOf(feel));
    await until('the top of the page', async () => { const title = await has(TITLE); return title && inDp(title).top > 20; });
    await facts(feel.id);
    await shot('collection');
    const answer = await figures('30d', { collectionId: feel.id });
    await reveal(graph(`Momentum, 30 days. ${count(answer.points.at(-1).index)}, `), { top: 200 });
    await shot('collection-momentum');
    await reveal('How it went', { top: 60 });
    await went(answer);
    await reveal('In your words');
    check(!(await has('Collections')), 'no list of collections in one of them');
    await toTop();
    const key = dayKey(-12);
    await tapDay(key);
    await saysDay(await figures('90d', { collectionId: feel.id }), key);
    await chooseTab('Language study');
    await saysDay(await figures('90d', { collectionId: study.id }), key);
    await press('Close this day');
    await facts(study.id);
    await chooseTab('All goals');
    await facts();
  });

  await step('what was written, with its score, and a tap to its day', async () => {
    const { points, dailyNotes } = await figures();
    const scoreOn = (key) => percent(points.find((point) => point.periodKey === key)?.completionRate ?? null);
    await reveal(`Today, ${scoreOn(today())}, A good day: everything before lunch., Grateful for: Good sleep`);
    for (const [ago, text, thanks] of WRITTEN.slice(0, 4)) {
      await reveal([fullDate(dayKey(-ago)), scoreOn(dayKey(-ago)), text, thanks && `Grateful for: ${thanks}`].filter(Boolean).join(', '));
    }
    await shot('words');
    await reveal(`Show ${dailyNotes.length - 5} more`);
    await tap(`Show ${dailyNotes.length - 5} more`);
    const last = WRITTEN.find(([ago]) => dayKey(-ago) === dailyNotes.at(-1).dateKey);
    await reveal(new RegExp(`${last[1]}$`));
    await reveal('Show less');
    await tap('Show less');
    await reveal(/Left the phone in the kitchen\. It works\.$/);
    await tap(/Left the phone in the kitchen\. It works\.$/);
    await until('the top of the page', () => has('Close this day'));
    await sleep(900);
    await saysDay(await figures(), dayKey(-6));
    check(inDp(await find('Close this day')).bottom < view.height - 104, 'the day is in sight');
    await shot('words-day');
  });

  await step('all time also holds what was written before the map', async () => {
    await analytics('full', { written: [1, 58, 140] });
    await reveal(/Wrote everything down for once\.$/);
    check(!(await has(/The first weeks are the hardest\.$/)), 'nothing from before the 90 days yet');
    await reveal('How it went', { top: 60 });
    await tap('All time', { last: true });
    const { points } = await figures('all');
    const key = dayKey(-140);
    const row = `${fullDate(key)}, ${percent(points.find((point) => point.periodKey === key).completionRate)}, The first weeks are the hardest.`;
    await reveal(row);
    await tap(row);
    await until('the top of the page', () => has('Close this day'));
    await saysDay(await figures('30d', { dateKey: plus(key, 1) }), key);
  });

  await step('a collection that is deleted leaves all goals', async () => {
    await analytics();
    const [feel] = await collectionsOf('30d');
    await chooseTab('Feel better');
    await facts(feel.id);
    await localRequest({ method: 'DELETE', path: `/api/collections/${feel.id}`, query: {} });
    await tap(isTab('Plans'));
    await sleep(1500);
    await openTile('Analytics');
    await gone('Feel better');
    await facts();
    check(!(await has(/not found/i)), 'and no error');
    await shot('collection-deleted');
  });

  await step('a slow server: what is there stays until the rest has come', async () => {
    await analytics();
    const { id } = (await collectionsOf('30d'))[1];
    const [before, after] = await Promise.all(['30d', '7d'].map((range) => figures(range, { collectionId: id })));
    await chooseTab('Language study');
    const old = graph(`Momentum, 30 days. ${count(before.points.at(-1).index)}, `);
    await reveal(old, { top: 200 });
    // A range of it that the phone has never seen.
    await reveal('7 days', { top: 200 });
    slow.ms = 2500;
    await tap('7 days');
    await sleep(500);
    check(await has(old), 'the graph of before');
    await find(graph(`Momentum, 7 days. ${count(after.points.at(-1).index)}, `));
    slow.ms = 0;
  });
}

// ---- Accounts with little in them ----

async function worlds() {
  await setScreen(780, 1688, 320);
  await signIn();
  await wear({ dark: true, you: true });

  await step('a new account', async () => {
    await analytics('empty');
    await find('0 of 90 days with progress');
    await find('Average: —, no score yet');
    await find('Streak: 0 days, none yet');
    await find('Perfect days: 0, in 90 days');
    check(!(await has('All goals')), 'no words to choose from without collections');
    await shot('new');
    await tapDay(dayKey(-10));
    await find('Nothing scored');
    await shot('new-day');
    await press('Close this day');
    await reveal('Nothing scored in 30 days');
    await shot('new-graph');
    await chooseTab('Weekdays');
    await find('weekdays');
    await reveal('All time');
    await tap('All time');
    await reveal('Nothing scored yet');
    await reveal('Nothing scored in these days');
    await reveal('What you write on Today is kept here');
    await shot('new-end');
  });

  await step('the first day', async () => {
    await analytics('firstDay', { note: 'It begins.' });
    const { points } = await figures();
    await find(`Average: ${percent(points.at(-1).completionRate)}, from 1 day`);
    await shot('first');
    await reveal(graph(`Momentum, 30 days. ${count(points.at(-1).index)}, `), { top: 200 });
    await find(`${signed(points.at(-1).delta)} so far`);
    await shot('first-momentum');
    await reveal('All time');
    await tap('All time');
    await reveal(graph('Momentum, All time. '), { top: 200 });
    await shot('first-momentum-all');
    await reveal('A pace shows after 4 scored days');
    await reveal((node) => node.desc === 'Weekdays' && node.clickable, { top: 60 });
    await chooseTab('Weekdays');
    await find('the only day so far');
    await reveal('One weekday so far');
    await reveal(graph('Weekdays, '), { top: 200 });
    await shot('first-weekdays');
    await reveal(/It begins\.$/);
    await shot('first-end');
  });

  await step('a past, and nothing since', async () => {
    await analytics('stopped');
    await shot('stopped');
    await reveal('Nothing scored in 30 days');
    await reveal('90 days');
    await tap('90 days');
    await reveal(graph('Momentum, 90 days. '), { top: 200 });
    await shot('stopped-90');
  });

  for (const world of ['below', 'huge']) {
    await step(`the world "${world}"`, async () => {
      await analytics(world);
      await shot(world);
      const { points } = await figures('30d');
      await reveal(graph(`Momentum, 30 days. ${points.at(-1).index < 0 ? '−' : ''}${count(points.at(-1).index)}, `), { top: 200 });
      await shot(`${world}-momentum`);
      await reveal('All time');
      await tap('All time');
      await sleep(1500);
      await reveal(graph('Momentum, All time. '), { top: 200 });
      await shot(`${world}-momentum-all`);
    });
  }
}

// ---- How it looks ----

/** The states of the approved pictures, in their order. */
async function pictures(name, { all = true } = {}) {
  await toTop();
  await shot(`${name}_analytics`);
  await tapDay(dayKey(-12));
  await find(fullDate(dayKey(-12)));
  await shot(`${name}_day`);
  if (all) {
    await reveal('Whole week');
    await press('Whole week');
    await sleep(900);
    await shot(`${name}_week`);
    await reveal('Just the day');
  }
  await toTop();
  await reveal(/^Close this (day|week)$/);
  await tap(/^Close this (day|week)$/);
  await reveal(/every week lately$/);
  await shot(`${name}_trend`);
  await reveal((node) => node.desc === 'Weekdays' && node.clickable, { top: 50 });
  await chooseTab('Weekdays');
  await reveal(/^About .+ points every /);
  await shot(`${name}_weekdays`);
  await reveal(/^Monthly, /);
  await shot(`${name}_went`);
  await reveal(/^Language study, .+ streak$/);
  await shot(`${name}_collections`);
  await reveal(/Left the phone in the kitchen\. It works\.$/);
  await shot(`${name}_words`);
  await reveal((node) => node.desc === 'Momentum' && node.clickable, { top: 50 });
  await chooseTab('Momentum');
  if (!all) return;
  await toTop();
  await chooseTab('Feel better');
  await sleep(1800);
  await shot(`${name}_one`);
  await reveal(/every week lately$/);
  await shot(`${name}_one-trend`);
  await toTop();
  await chooseTab('All goals');
  await sleep(900);
}
const FULL = ['full', { note: 'A good day: everything before lunch.', written: true }];

const looks = (you) => async () => {
  await setScreen(780, 1688, 320);
  await signIn();
  for (const dark of [true, false]) {
    const name = `390_${you ? 'materialyou' : 'plain'}_${dark ? 'dark' : 'light'}`;
    await part(name, async () => {
      await wear({ dark, you });
      await analytics(...FULL);
      await pictures(name);
      await press('Pick a day or week');
      await find('Jump to Today');
      await shot(`${name}_date`);
      await tap('Close calendar');
    });
  }
};

async function sizes() {
  await setScreen(780, 1688, 320);
  await signIn();
  await wear({ dark: true, you: true });
  for (const [name, ...size] of [['small-360x640', 720, 1280, 320], ['narrow-320x640', 640, 1280, 320], ['large-411x914', 1080, 2400, 420]]) {
    await part(name, async () => {
      await setScreen(...size);
      await analytics(...FULL);
      await pictures(name);
    });
  }
}

async function text() {
  await setScreen(780, 1688, 320);
  await signIn();
  await wear({ dark: true, you: true });
  await part('text at 1.3, on two small phones and a normal one', async () => {
    await shell('settings put system font_scale 1.3');
    await sleep(2500);
    for (const [name, ...size] of [['small-360x640_font-1.3', 720, 1280, 320], ['narrow-320x640_font-1.3', 640, 1280, 320], ['390_font-1.3', 780, 1688, 320]]) {
      await setScreen(...size);
      await analytics(...FULL);
      await pictures(name, { all: name.startsWith('390') });
    }
    await shell('settings put system font_scale 1.0');
    await sleep(2000);
  });
}

await run({ map, graphs, page: restOfPage, worlds, you: looks(true), plain: looks(false), sizes, text });

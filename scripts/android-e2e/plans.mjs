// Plans on the emulator, one part per emulator: `press` slides and presses everything and checks what the
// phone shows and sends, `looks` takes the pictures of every theme, `sizes` those of other phones.
import {
  check, connect, disconnect, equal, finger, inDp, isTab, keyboard, lift, note, open, run, setLook, setScreen, signIn, step as part, stroke, toEnd, toTop, until, view,
} from './driver.mjs';
import * as phone from './phone.mjs';
import { ask, today, writes, wrote } from './world.mjs';

const { find, gone, has, shell, shot, sleep, tap } = phone;

const cover = (name) => (node) => node.desc.startsWith(`${name}, `) && /, \d+ goals?(,|$)/.test(node.desc);
const says = async (name, words) => until(`${name}: ${words}`, async () => (await has(cover(name)))?.desc.includes(words));
const edit = (title) => `Edit ${title}`;
const answerOf = (title) => (node) => node.desc === `Answer ${title}` || node.desc.startsWith(`Answer ${title}, `);
const tab = (name) => new RegExp(`^${name}, \\d+$`);
/** In sight: the pages beside the one in front are on the phone too. */
const inSight = (query) => until(`${query} in sight`, async () => {
  const node = await has(query);
  return node && inDp(node).left >= -1 && inDp(node).right <= view.width + 1 && node;
});

async function plans(world, notes) {
  await open(world, notes);
  await tap(isTab('Plans'));
  await find(tab('Daily'));
  await sleep(1200);
}
/** A step that starts on Plans with all goals of the day, whatever the one before left behind. */
const step = (name, task) => part(name, async () => {
  if (!(await has(cover('All goals')))) await plans('plans');
  await task();
});
/** One stroke across the covers, or across the goals. */
const slideCovers = (way) => slide(way, 200);
const slide = async (way, y) => {
  const [from, to] = way === 'left' ? [view.width - 40, 60] : [60, view.width - 40];
  await shell(stroke(from, y, to, y, 8));
  await sleep(1200);
};
/** Somewhere on the goals, clear of the add button. */
const listRow = async () => inDp(await find((node) => node.desc.startsWith('Edit ') && node.box[0] >= 0 && node.box[2] <= view.width * view.scale + 1)).y;

async function press() {
  await setScreen(780, 1688, 320);
  await signIn();
  await plans('plans');

  await step('opens with all goals, what is done and the goals of the day', async () => {
    await find('All goals, 13 goals, 3 of 5 done today');
    for (const name of ['Daily, 5', 'Weekly, 3', 'Monthly, 2', 'Once, 3']) await find(name);
    await find(edit('Read 20 pages'));
    await find('10:00 PM');
    await find('Language study');
    const order = (await phone.nodes()).filter((node) => node.desc.startsWith('Edit ') && node.box[0] >= 0 && inDp(node).left < view.width).sort((a, b) => a.y - b.y).map((node) => node.desc.slice(5));
    equal(order.slice(0, 2).join(', '), 'Read 20 pages, No phone after 10 PM', 'the goals worth most');
    await shot('opened');
    await lift('Archived 1');
    await tap('Archived 1');
    await find(edit('Cold shower'));
    await toEnd();
    await shot('archived');
    await toTop();
  });

  await step('the words, a swipe and a drag of the words turn the page', async () => {
    await tap(tab('Weekly'));
    await inSight(edit('Mock exam'));
    await says('All goals', '2 of 3 done this week');
    await shot('weekly');
    await slide('left', await listRow());
    await inSight(edit('Finish a book'));
    await says('All goals', '2 of 2 done this month');
    await shot('monthly');
    await slide('right', await listRow());
    await inSight(edit('Mock exam'));
    const [weekly, monthly] = [inDp(await find(tab('Weekly'))), inDp(await find(tab('Monthly')))];
    await finger('DOWN', weekly.x, weekly.y);
    for (let place = 1; place <= 3; place++) await finger('MOVE', weekly.x + ((monthly.x - weekly.x) * place) / 6, weekly.y);
    await shot('between', 200);
    for (let place = 4; place <= 6; place++) await finger('MOVE', weekly.x + ((monthly.x - weekly.x) * place) / 6, weekly.y);
    await finger('UP', monthly.x, weekly.y);
    await inSight(edit('Finish a book'));
    check(true, 'dragging the words turns the page');
  });

  await step('one-day goals keep Done, Semi and Miss', async () => {
    await tap(tab('Once'));
    await inSight(edit('Water the plants'));
    await find('Tomorrow');
    await says('All goals', '1 of 3 done');
    await shot('once');
    writes.length = 0;
    await lift(answerOf('Buy a birthday present'));
    await tap(answerOf('Buy a birthday present'));
    await lift('Status for Buy a birthday present');
    await shot('once-answers');
    const { box } = await find('Status for Buy a birthday present');
    await tap((node) => node.desc === 'Done' && node.y > box[1] && node.y < box[3]);
    await says('All goals', '2 of 3 done');
    await until('the answer on the server', () => wrote('/checkins').length === 1, 20_000);
    equal(wrote('/checkins')[0][2].periodKey, today(), 'its day');
    await gone('Status for Buy a birthday present');
    await find('Answer Buy a birthday present, Done');
    await lift('Past 2');
    await tap('Past 2');
    await toEnd();
    await find('Answer Renew the library card, Miss');
    await find('Answer Send the signed form, Done');
    await shot('once-past');
    await toTop();
  });

  await step('a collection slides to the front, and a tap opens its page', async () => {
    await tap(tab('Daily'));
    await inSight(edit('Journal'));
    await slideCovers('left');
    await find('Daily, 2');
    await says('Feel better', '4 goals');
    await says('Feel better', 'Day 35 of 95');
    await inSight(edit('Morning stretch'));
    check(!(await has(edit('Journal'))), 'only its own goals');
    await shot('feel-better');
    await slideCovers('left');
    await says('Language study', '2 of 2 done today');
    await shot('language-study');
    await tap(cover('Language study'));
    await find('Delete collection');
    check(true, 'the cover in front opens its page');
    await shot('collection-page');
    await phone.back();
    await find(tab('Daily'));
    await tap(cover('Feel better'));
    await find('Daily, 2');
    await inSight(edit('Morning stretch'));
    check(true, 'a tap on a cover beside it only brings it to the front');
  });

  await step('a new goal goes into the collection in front, and its priority follows the finger', async () => {
    await plans('plans');
    await slideCovers('left');
    await find('Daily, 2');
    writes.length = 0;
    await tap((node) => node.desc === 'New goal' && node.clickable);
    await find('Add goal');
    await phone.focus(async () => (await phone.nodes()).find((node) => node.type.endsWith('EditText')));
    await phone.type('Evening walk');
    await phone.back();
    await until('the keyboard gone', async () => !(await keyboard()));
    const choice = (name) => (node) => node.desc === name && node.type.endsWith('RadioButton');
    const medium = async () => (await phone.nodes()).find((node) => node.desc === 'Medium' && node.y < view.height * 0.85 * view.scale);
    for (let look = 0; look < 6 && !(await medium()); look++) { await shell(stroke(view.width / 2, 600, view.width / 2, 420, 8)); await sleep(700); }
    await sleep(600);
    const [from, to] = [inDp(await find('Medium')), inDp(await find('High'))];
    await shot('priority');
    await finger('DOWN', from.x, from.y);
    for (let place = 1; place <= 3; place++) await finger('MOVE', from.x + ((to.x - from.x) * place) / 6, from.y);
    await shot('priority-dragged', 200);
    for (let place = 4; place <= 6; place++) await finger('MOVE', from.x + ((to.x - from.x) * place) / 6, from.y);
    await finger('UP', to.x, from.y);
    await sleep(700);
    const high = await has(choice('High'), 0);
    if (high) check(high.checked, 'the finger left it on High');
    await shot('priority-high');
    await tap('Add goal');
    await gone('Add goal');
    const sent = await until('the goal on the server', () => wrote('/goals')[0]);
    equal(sent[2].weight, 8, 'its weight');
    const { collections } = await ask('/collections', { dateKey: today(), range: 'all' });
    equal(sent[2].collectionId, collections.find((one) => one.name === 'Feel better').id, 'its collection');
    await find('Daily, 3');
    await find(edit('Evening walk'));
    await shot('goal-added');
  });

  await step('a new collection comes to the front, without red among its colors', async () => {
    for (let look = 0; look < 4 && !(await has('New collection')); look++) await slideCovers('left');
    await slideCovers('left');
    await shot('new-at-the-end');
    await tap('New collection');
    await find('Create collection');
    const colors = (await phone.nodes()).filter((node) => /^Color \d$/.test(node.desc)).length;
    equal(colors, 6, 'colors to choose from');
    await shot('new-collection');
    await phone.focus(async () => (await phone.nodes()).find((node) => node.type.endsWith('EditText')));
    await phone.type('Garden');
    await phone.back();
    await sleep(500);
    await tap('Color 5');
    await tap('Create collection');
    await gone('Create collection');
    await says('Garden', '0 goals');
    await find('No daily goals in Garden yet');
    await find('Daily, 0');
    await shot('collection-added');
  });

  await step('an answer given offline on Today counts here too', async () => {
    await plans('plans');
    await tap(isTab('Today'));
    await disconnect();
    await sleep(800);
    await tap('Morning stretch: done');
    await sleep(800);
    await tap(isTab('Plans'));
    await says('All goals', '4 of 5 done today');
    await sleep(2500);
    await says('All goals', '4 of 5 done today');
    await shot('offline');
    await connect();
  });

  await step('quick strokes never leave a page or a cover between two', async () => {
    await plans('plans');
    for (let round = 0; round < 5; round++) {
      const y = await listRow();
      await shell(`${stroke(view.width - 40, y, 60, y, 6)}; ${stroke(60, y, view.width - 40, y, 6)}`);
      await sleep(1300);
      const shown = (await phone.nodes()).filter((node) => node.desc.startsWith('Edit ') && node.clickable);
      const edges = [...new Set(shown.map((node) => Math.round(inDp(node).left)))];
      note(`rows begin at ${edges.join(', ')} dp`);
      check(edges.some((edge) => edge === 16), 'a page stands in its place');
      if (!(await has('All goals, 13 goals, 3 of 5 done today'))) { await tap(tab('Daily')); await sleep(900); }
    }
  });
}

async function pictures(name) {
  await shot(`${name}_all`);
  await toEnd();
  await shot(`${name}_all-end`);
  await toTop();
  await tap(tab('Once'));
  await sleep(1200);
  await shot(`${name}_once`);
  await tap(tab('Daily'));
  await sleep(900);
  await slideCovers('left');
  await shot(`${name}_collection`);
  await slideCovers('left');
  await slideCovers('left');
  await shot(`${name}_new`);
}

async function looks() {
  await setScreen(780, 1688, 320);
  await signIn();
  for (const you of [true, false]) {
    for (const dark of [true, false]) {
      const name = `390_${you ? 'materialyou' : 'plain'}_${dark ? 'dark' : 'light'}`;
      await part(name, async () => {
        await setLook({ dark, you });
        await plans('plans');
        await pictures(name);
      });
    }
  }
  await part('without a single goal', async () => {
    await setLook({ dark: true, you: true });
    await plans('empty');
    await find('No daily goals yet');
    await shot('empty_dark');
  });
}

async function sizes() {
  await setScreen(780, 1688, 320);
  await signIn();
  await setLook({ dark: true, you: true });
  for (const [name, ...size] of [['small-360x640', 720, 1280, 320], ['narrow-320x640', 640, 1280, 320], ['large-411x914', 1080, 2400, 420]]) {
    await part(name, async () => {
      await setScreen(...size);
      await plans('plans');
      await pictures(name);
    });
  }
  await part('text at 1.3, on a small phone and a normal one', async () => {
    await shell('settings put system font_scale 1.3');
    await sleep(2500);
    for (const [name, ...size] of [['small-360x640_font-1.3', 720, 1280, 320], ['390_font-1.3', 780, 1688, 320]]) {
      await setScreen(...size);
      await plans('plans');
      await pictures(name);
    }
  });
}

await run({ press, looks, sizes });

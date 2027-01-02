// The bottom bar on the emulator with the tabs people can choose, on narrow phones and with large text:
// every name must fit its tab, and the pill must stand on the chosen one.
import { PILL_ROW, check, inDp, isTab, note, open, page, pillOn, reveal, run, setLook, setScreen, signIn, step, until, view } from './driver.mjs';
import * as phone from './phone.mjs';

const { find, shell, shot, sleep, tap } = phone;

const SWITCHES = ['Gym Tracker', 'Nutrition Tracker', 'Walk Tracker', 'Screen Time', 'Vault', 'Assistant', 'Documents'];
/** Switches that are on, and the tabs they give. */
const CHOICES = {
  three: [[], ['Today', 'Plans', 'Analytics']],
  'walk-phone': [['Walk Tracker', 'Screen Time'], ['Today', 'Plans', 'Walk', 'Phone', 'Analytics']],
  'vault-files': [['Vault', 'Documents'], ['Today', 'Plans', 'Vault', 'Files', 'Analytics']],
  'nutrition-chat': [['Nutrition Tracker', 'Assistant'], ['Today', 'Plans', 'Nutrition', 'Chat', 'Analytics']],
  'gym-nutrition': [['Gym Tracker', 'Nutrition Tracker'], ['Today', 'Plans', 'Gym', 'Nutrition', 'Analytics']],
};

async function choose(on) {
  await page('profile', 'Sign in on a computer');
  for (const name of SWITCHES) {
    const toggle = (node) => node.desc === name && node.type.endsWith('Switch');
    const node = await reveal(toggle, { top: 90, bottom: view.height - 40 });
    if (node.checked === on.includes(name)) continue;
    await tap(toggle);
    await until(`${name} switched`, async () => (await find(toggle)).checked === on.includes(name));
  }
  await phone.back();
  await find(isTab('Plans'));
  await sleep(800);
}

/** Every name inside its own tab, whole. */
async function fits(tabs) {
  const nodes = await phone.nodes();
  for (const name of tabs) {
    const tab = nodes.find(isTab(name));
    check(tab, `${name} is in the bar`);
    const word = nodes.filter((node) => node.text === name && node.y > tab.box[1] && node.y < tab.box[3]).at(-1);
    const [room, width] = [tab, word].map((node) => inDp(node).right - inDp(node).left);
    check(width <= room - 1, `${name} is ${width.toFixed(0)} wide in ${room.toFixed(0)}`);
  }
}

async function tabs() {
  await setScreen(780, 1688, 320);
  await signIn();
  await setLook({ dark: true, you: true });
  await open('full');
  for (const [name, [on, shown]] of Object.entries(CHOICES)) {
    await step(name, async () => {
      await setScreen(780, 1688, 320);
      await choose(on);
      await fits(shown);
      for (const tab of shown.slice(1, 2).concat(shown.at(-1), 'Today')) {
        await tap(isTab(tab));
        await sleep(1200);
        await pillOn(tab);
      }
      await shot(`${name}_390`);
      for (const [size, scale] of [[[720, 1280, 320], 1], [[720, 1280, 320], 1.3], [[640, 1280, 320], 1.3]]) {
        await shell(`settings put system font_scale ${scale}`);
        await setScreen(...size);
        await sleep(1800);
        await find(isTab('Plans'), { timeout: 40_000 });
        await sleep(1000);
        await fits(shown);
        await shot(`${name}_${size[0] / 2}_text-${scale}`);
      }
      await shell('settings put system font_scale 1.0');
      await sleep(1500);
      note(`the pill is looked for ${PILL_ROW} dp under a tab's top`);
    });
  }
}

await run({ tabs });

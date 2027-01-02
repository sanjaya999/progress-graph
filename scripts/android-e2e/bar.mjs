// The bottom bar on the emulator with tabs people can choose, on narrow phones and with large text: every
// name must fit its tab, and the pill must stand on the chosen one.
import { PILL_ROW, check, editBar, inDp, isTab, note, open, pillOn, run, setLook, setScreen, signIn, step } from './driver.mjs';
import * as phone from './phone.mjs';

const { find, shell, shot, sleep, tap } = phone;

/** What is chosen on All, and the tabs it gives. */
const CHOICES = {
  three: [[], ['Today', 'Plans', 'All']],
  'walk-phone': [['Walk', 'Screen time'], ['Today', 'Plans', 'Walk', 'Phone', 'All']],
  'vault-files': [['Vault', 'Documents'], ['Today', 'Plans', 'Vault', 'Files', 'All']],
  'analytics-assistant': [['Analytics', 'Assistant'], ['Today', 'Plans', 'Analytics', 'Assistant', 'All']],
  'gym-nutrition': [['Gym', 'Nutrition'], ['Today', 'Plans', 'Gym', 'Nutrition', 'All']],
};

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
  for (const [name, [chosen, shown]] of Object.entries(CHOICES)) {
    await step(name, async () => {
      await setScreen(780, 1688, 320);
      await editBar(chosen);
      await fits(shown);
      // Not the Vault, which would ask for the phone's lock.
      for (const tab of shown.slice(1).filter((one) => one !== 'Vault').concat('Today')) {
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

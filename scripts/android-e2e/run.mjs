import * as phone from './phone.mjs';
import { writeFileSync } from 'node:fs';

await phone.adb('root');
await phone.adb('wait-for-device');
await phone.shell('wm size 720x1600; wm density 280');
await phone.startDriver();
phone.installApp(process.env.APK);
await phone.launch();
await phone.sleep(15_000);
await phone.shot('start');
console.log(await phone.outline());
writeFileSync(`${phone.OUT}/accounts.txt`, 'none\n');
if (!(await phone.pid())) throw new Error('The app is not running');

// Exercise the pre-OTA and current JS handlers without loading native modules.
import { readFileSync } from 'node:fs';
import { stripTypeScriptTypes } from 'node:module';
import assert from 'node:assert/strict';
import vm from 'node:vm';

async function deliver(path, state, requests) {
  const source = readFileSync(path, 'utf8');
  const start = source.indexOf('export async function handlePush(');
  const end = source.indexOf('export async function handleFetch(');
  assert.ok(start >= 0 && end > start);
  const handler = stripTypeScriptTypes(source.slice(start, end).replace('export ', ''));
  let notices = 0;
  const push = vm.runInNewContext(handler + '\nhandlePush', {
    AppState: { currentState: state },
    isForeground: () => state === 'active',
    backgroundEngine: async () => requests && ({ refreshLinks: async () => requests }),
    postLinkNotice: async () => { notices++; },
  });
  await push({ data: { t: 'link' } });
  return notices;
}

const current = 'apps/mobile/src/lib/social/background.ts';
assert.equal(await deliver(process.argv[2], 'background', [{}]), 0);
assert.equal(await deliver(current, 'active', [{}]), 0);
assert.equal(await deliver(current, 'background', null), 0);
assert.equal(await deliver(current, 'background', []), 0);
assert.equal(await deliver(current, 'background', [{}]), 1);

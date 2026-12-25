import assert from 'node:assert/strict';
import { describe, test } from 'node:test';

import { createPhone, createWorld, Refusal } from './socialWorld.ts';
import type { Phone } from './socialWorld.ts';

const chatOf = (phone: Phone, id: string) => phone.engine.chats().find((chat) => chat.id === id);
const texts = (phone: Phone, id: string) => phone.engine.thread(id).messages.map((message) => message.text);

/** Two friends with a chat both have open on their phones. */
async function pair() {
  const world = await createWorld('asha', 'bo');
  const { asha, bo } = world.phones;
  const id = await asha.engine.actions.openDirect('bo');
  asha.engine.openThread(id);
  await asha.engine.actions.send(id, { text: 'hello there' });
  await world.clock.pass(3_000);
  bo.engine.openThread(id);
  await world.clock.pass(1_000);
  return { ...world, asha, bo, id };
}

describe('messages', () => {
  test('arrive readable, and only ciphertext is stored anywhere', async () => {
    const { asha, bo, id, server } = await pair();
    assert.deepEqual(texts(bo, id), ['hello there']);
    assert.equal(chatOf(bo, id)?.preview, 'hello there');
    assert.equal(chatOf(bo, id)?.unread, 1);
    assert.equal(chatOf(asha, id)?.preview, 'You: hello there');
    for (const dump of [server.dump(), asha.store.dump(), bo.store.dump()]) assert.ok(!dump.includes('hello there'));
  });

  test('go from sent to delivered to seen', async () => {
    const { asha, bo, id, clock } = await pair();
    const state = () => asha.engine.thread(id).messages[0].state;
    assert.equal(state(), 'delivered');
    bo.engine.actions.setActiveChat(id);
    await clock.pass(1_000);
    assert.equal(state(), 'seen');
    assert.equal(chatOf(bo, id)?.unread, 0);
  });

  test('a lost reply does not send twice', async () => {
    const { asha, bo, id, clock, server } = await pair();
    let lost = 0;
    server.afterEach((name) => {
      if (name === 'sendMessage' && lost++ === 0) throw new Refusal(0);
    });
    await asha.engine.actions.send(id, { text: 'once' });
    await clock.pass(10_000);
    assert.ok(lost > 1);
    assert.deepEqual(texts(asha, id), ['once', 'hello there']);
    assert.deepEqual(texts(bo, id), ['once', 'hello there']);
  });

  test('written offline survive a restart and go out in order', async () => {
    const { asha, bo, id, clock, server } = await pair();
    server.offline();
    await asha.engine.actions.send(id, { text: 'written on the bus' });
    await asha.engine.actions.send(id, { text: 'two' });
    await clock.pass(1_000);
    assert.deepEqual(asha.engine.thread(id).messages.map((message) => message.state), ['sending', 'sending', 'delivered']);
    assert.ok(!asha.store.dump().includes('written on the bus'));

    const again = await asha.restart();
    again.engine.openThread(id);
    await clock.pass(1_000);
    assert.deepEqual(texts(again, id), ['two', 'written on the bus', 'hello there']);
    server.online();
    await clock.pass(120_000);
    assert.deepEqual(texts(bo, id), ['two', 'written on the bus', 'hello there']);
    assert.equal(again.engine.thread(id).messages[0].state, 'delivered');
  });

  test('a refused one can be sent again or thrown away', async () => {
    const { asha, id, clock, server } = await pair();
    server.beforeEach((name) => {
      if (name === 'sendMessage') throw new Refusal(403, 'not_friends');
    });
    await asha.engine.actions.send(id, { text: 'blocked' });
    await clock.pass(1_000);
    const failed = asha.engine.thread(id).messages[0];
    assert.equal(failed.state, 'failed');
    assert.equal(failed.error, 'not_friends');
    server.online();
    asha.engine.actions.retry(failed.id);
    await clock.pass(1_000);
    assert.notEqual(asha.engine.thread(id).messages[0].state, 'failed');

    server.beforeEach((name) => {
      if (name === 'sendMessage') throw new Refusal(403);
    });
    await asha.engine.actions.send(id, { text: 'no' });
    await clock.pass(1_000);
    asha.engine.actions.discard(asha.engine.thread(id).messages[0].id);
    await clock.pass(100);
    assert.equal(texts(asha, id)[0], 'blocked');
  });

  test('missed while the socket was down arrive on reconnect', async () => {
    const { asha, bo, id, clock, server } = await pair();
    server.beforeEach((_name, userId) => {
      if (userId === 'bo') throw new Refusal(0);
    });
    server.dropSockets();
    await clock.pass(5_000);
    for (const text of ['a', 'b', 'c']) await asha.engine.actions.send(id, { text });
    await clock.pass(5_000);
    assert.deepEqual(texts(bo, id), ['hello there']);
    server.online();
    await clock.pass(120_000);
    assert.deepEqual(texts(bo, id), ['c', 'b', 'a', 'hello there']);
  });

  test('change, disappear and get reactions on both sides', async () => {
    const { asha, bo, id, clock } = await pair();
    const [message] = asha.engine.thread(id).messages;
    await asha.engine.actions.edit(message.id, 'hello again');
    await bo.engine.actions.toggleReaction(message.id, '👍');
    await clock.pass(500);
    const [changed] = bo.engine.thread(id).messages;
    assert.equal(changed.text, 'hello again');
    assert.equal(changed.edited, true);
    assert.deepEqual(asha.engine.thread(id).messages[0].reactions, [{ emoji: '👍', userIds: ['bo'], mine: false }]);
    await bo.engine.actions.toggleReaction(message.id, '👍');
    await clock.pass(500);
    assert.deepEqual(asha.engine.thread(id).messages[0].reactions, []);
    await asha.engine.actions.remove(message.id);
    await clock.pass(500);
    assert.equal(bo.engine.thread(id).messages[0].deleted, true);
    assert.equal(bo.engine.thread(id).messages[0].text, '');
  });

  test('older ones load page by page', async () => {
    const { asha, id, clock, server } = await pair();
    for (let i = 1; i <= 90; i++) await asha.engine.actions.send(id, { text: `n${i}` });
    await clock.pass(5_000);
    const code = await asha.engine.actions.newRecoveryCode();
    const fresh = await createPhone({ server, clock }, 'asha');
    await fresh.engine.actions.recover(code);
    fresh.engine.openThread(id);
    await clock.pass(3_000);
    const thread = () => fresh.engine.thread(id);
    assert.equal(thread().messages[0].text, 'n90');
    assert.ok(thread().hasMore);
    for (let i = 0; i < 10 && thread().hasMore; i++) {
      thread().loadMore();
      await clock.pass(100);
    }
    assert.equal(thread().hasMore, false);
    const expected = ['hello there', ...Array.from({ length: 90 }, (_, i) => `n${i + 1}`)].reverse();
    assert.deepEqual(texts(fresh, id), expected);
  });

  test('carry files, uploaded before the message', async () => {
    const { asha, bo, id, clock } = await pair();
    await asha.engine.actions.send(id, { text: '', attachments: [{ uri: 'file:///p.jpg', kind: 'photo', mime: 'image/jpeg' }] });
    await clock.pass(1_000);
    assert.equal(asha.uploads.length, 1);
    const [message] = bo.engine.thread(id).messages;
    assert.equal(message.media[0].kind, 'photo');
    assert.equal(chatOf(bo, id)?.preview, 'Photo');
    assert.match(await bo.engine.mediaUri(message.media[0]), /^opened:/);
    // The sender keeps its own copy instead of downloading it.
    assert.match(asha.engine.thread(id).messages[0].media[0].localUri ?? '', /^cache\//);
  });
});

describe('keys', () => {
  test('a new identity moves the epoch, and the change is visible until accepted', async () => {
    const { asha, bo, id, clock, server } = await pair();
    const fresh = await createPhone({ server, clock }, 'bo');
    assert.equal(fresh.engine.status().state, 'locked');
    const { recoveryCode } = await fresh.engine.actions.startOver();
    assert.ok(recoveryCode.length > 20);
    await clock.pass(3_000);
    // The phone with the old key hears about it and lets go of that key.
    assert.equal(bo.engine.status().state, 'locked');
    assert.equal(bo.seed.value, null);

    await asha.engine.actions.send(id, { text: 'new key' });
    await clock.pass(3_000);
    assert.equal(server.rooms.get(id)?.epoch, 2);
    fresh.engine.openThread(id);
    await clock.pass(3_000);
    const [latest, first] = fresh.engine.thread(id).messages;
    assert.equal(latest.text, 'new key');
    assert.equal(first.locked, true);
    assert.equal(chatOf(asha, id)?.others[0].keyChanged, true);
    await asha.engine.actions.trustKey('bo');
    await clock.pass(100);
    assert.equal(chatOf(asha, id)?.others[0].keyChanged, false);
  });

  test('the recovery code brings the old messages back', async () => {
    const { asha, id, clock, server } = await pair();
    const code = await asha.engine.actions.newRecoveryCode();
    const fresh = await createPhone({ server, clock }, 'asha');
    await assert.rejects(fresh.engine.actions.recover('0000-0000-0000-0000-0000-0000-0000'));
    await fresh.engine.actions.recover(code);
    assert.equal(fresh.engine.status().state, 'ready');
    fresh.engine.openThread(id);
    await clock.pass(3_000);
    assert.deepEqual(texts(fresh, id), ['hello there']);
    // Everything there before the phone was set up is old news.
    assert.deepEqual(fresh.notices, []);
  });

  test('someone removed from a group cannot read on, and someone added cannot read back', async () => {
    const { phones, clock, server } = await createWorld('asha', 'bo', 'cy');
    const { asha, bo, cy } = phones;
    const id = await asha.engine.actions.createGroup('Runners', ['bo']);
    await asha.engine.actions.send(id, { text: 'before cy' });
    await clock.pass(2_000);
    assert.equal(chatOf(bo, id)?.title, 'Runners');
    await asha.engine.actions.addMembers(id, ['cy']);
    await asha.engine.actions.send(id, { text: 'hi cy' });
    await clock.pass(3_000);
    cy.engine.openThread(id);
    await clock.pass(1_000);
    assert.ok(texts(cy, id).includes('hi cy'));
    assert.ok(!texts(cy, id).includes('before cy'));
    assert.equal(chatOf(cy, id)?.title, 'Runners');

    await asha.engine.actions.removeMember(id, 'bo');
    await asha.engine.actions.send(id, { text: 'without bo' });
    await clock.pass(3_000);
    assert.equal(chatOf(bo, id), undefined);
    assert.ok(server.rooms.get(id)!.keys.every((key) => key.userId !== 'bo' || key.epoch < 3));
    assert.ok(texts(cy, id).includes('without bo'));
  });

  test('a stale epoch is fetched again and the message goes out once', async () => {
    const { asha, bo, id, clock, server } = await pair();
    // Asha's phone hears nothing while Bo moves the key.
    server.beforeEach((_name, userId) => {
      if (userId === 'asha') throw new Refusal(0);
    });
    server.dropSockets();
    await clock.pass(3_000);
    server.rooms.get(id)!.needsRotation = true;
    await bo.engine.refresh();
    await bo.engine.actions.send(id, { text: 'moved' });
    await clock.pass(5_000);
    assert.equal(server.rooms.get(id)!.epoch, 2);
    server.online();
    await asha.engine.actions.send(id, { text: 'after' });
    await clock.pass(60_000);
    assert.deepEqual(texts(bo, id), ['after', 'moved', 'hello there']);
    assert.equal(server.rooms.get(id)!.messages.filter((message) => message.senderId === 'asha').length, 2);
  });
});

describe('notifications', () => {
  test('one for a chat nobody is looking at, none for the open or a muted one', async () => {
    const { asha, bo, id, clock } = await pair();
    assert.deepEqual(bo.notices, [{ conversationId: id, title: 'Asha', body: 'hello there' }]);
    bo.engine.actions.setActiveChat(id);
    await asha.engine.actions.send(id, { text: 'seen at once' });
    await clock.pass(1_000);
    assert.equal(bo.notices.length, 1);
    bo.engine.actions.setActiveChat(null);
    await bo.engine.actions.setMuted(id, true);
    await asha.engine.actions.send(id, { text: 'muted' });
    await clock.pass(1_000);
    assert.equal(bo.notices.length, 1);
    assert.equal(asha.notices.length, 0);
  });

  test('a background check finds, decrypts and announces what is new', async () => {
    const { asha, bo, id, clock } = await pair();
    bo.engine.setForeground(false);
    await asha.engine.actions.send(id, { text: 'while away' });
    await clock.pass(1_000);
    assert.equal(bo.notices.length, 1);
    await bo.engine.check();
    await clock.pass(100);
    assert.equal(bo.notices.at(-1)?.body, 'hello there\nwhile away');
  });
});

describe('status', () => {
  test('a server without these routes means off, without a socket', async () => {
    const world = await createWorld('asha');
    world.server.beforeEach(() => {
      throw new Refusal(404);
    });
    const phone = await createPhone(world, 'asha');
    assert.equal(phone.engine.status().state, 'off');
    const before = world.server.requests.length;
    await world.clock.pass(600_000);
    assert.ok(!world.server.requests.slice(before).includes('asha live'));
  });

  test('opens without a connection from what the phone holds', async () => {
    const { bo, id, clock, server } = await pair();
    server.offline();
    const again = await bo.restart();
    assert.equal(again.engine.status().state, 'ready');
    again.engine.openThread(id);
    await clock.pass(100);
    assert.deepEqual(texts(again, id), ['hello there']);
  });
});

import assert from 'node:assert/strict';
import { describe, test } from 'node:test';

import { createPhone, createWorld, random, Refusal } from './socialWorld.ts';
import type { Phone } from './socialWorld.ts';

const { createIdentity, encryptCallSignal, identityFromSeed } = await import('@progress-graph/core');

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

  test('count as unread even when a later one overtakes them', async () => {
    const { asha, bo, id, clock, server } = await pair();
    const room = server.rooms.get(id)!;
    // Written without an event, as when it falls between a list being read and the socket opening.
    room.messages.push({ ...room.messages[0], id: 'overtaken', seq: 2, rev: ++room.rev });
    await asha.engine.actions.send(id, { text: 'last' });
    await clock.pass(3_000);
    assert.equal(chatOf(bo, id)?.unread, 3);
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

  test('a link to a GIF is drawn from its own address, and nothing is uploaded', async () => {
    const { asha, bo, id, clock, server } = await pair();
    const link = 'https://media.giphy.com/media/JIX9t2j0ZTN9S/giphy.gif';
    const asked: string[] = [];
    server.beforeEach((name) => void asked.push(name));
    await asha.engine.actions.send(id, { text: link });
    await clock.pass(3_000);
    for (const [who, line] of [[asha, 'You: GIF'], [bo, 'GIF']] as const) {
      const [shown] = who.engine.thread(id).messages;
      assert.equal(shown.text, '');
      assert.deepEqual(shown.media.map(({ kind, link: from }) => [kind, from]), [['gif', link]]);
      assert.equal(await who.engine.mediaUri(shown.media[0]), link);
      assert.equal(chatOf(who, id)?.preview, line);
    }
    assert.deepEqual(asked.filter((name) => /media|upload/i.test(name)), []);

    const { id: gif, sender } = bo.engine.thread(id).messages[0];
    await bo.engine.actions.send(id, { text: 'haha', replyTo: { id: gif, senderId: sender.id, text: '', media: 'gif' } });
    await clock.pass(3_000);
    const quote = asha.engine.thread(id).messages[0].replyTo;
    assert.deepEqual([quote?.text, quote?.media], ['', 'gif']);
  });

  test('a page of a GIF is sent as its file, and what follows does not overtake it', async () => {
    const { asha, bo, id, clock } = await pair();
    const { send } = asha.engine.actions;
    await Promise.all([send(id, { text: 'https://tenor.com/view/hello-gif-2071601017406156725' }), send(id, { text: 'haha' })]);
    await clock.pass(3_000);
    await send(id, { text: 'https://tenor.com/view/gone-gif-2071601017406156726' });
    await clock.pass(3_000);
    assert.deepEqual(bo.engine.thread(id).messages.map(({ text, media }) => media[0]?.link ?? text).slice(0, 3), [
      'https://tenor.com/view/gone-gif-2071601017406156726', 'haha', 'https://media.tenor.com/HL_OJkbU77UAAAAC/hello.gif',
    ]);
  });

  test('a GIF on another site goes as a link when it cannot be sent as a file', async () => {
    const { asha, bo, id, clock, server } = await pair();
    const asked: string[] = [];
    server.beforeEach((name) => void asked.push(name));
    for (const name of ['huge', 'blocked']) {
      const link = `https://cdn.discordapp.com/attachments/1/2/${name}.gif?ex=1`;
      await asha.engine.actions.send(id, { text: link });
      await clock.pass(3_000);
      assert.equal(bo.engine.thread(id).messages[0].text, link);
    }
    assert.equal(asked.includes('startMedia'), false);
    await asha.engine.actions.send(id, { text: 'https://cdn.discordapp.com/attachments/1/2/cat.gif?ex=1' });
    await clock.pass(3_000);
    assert.equal(asked.includes('startMedia'), true);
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

  test('one that could not be stored is asked for again', async () => {
    const { asha, bo, id, clock } = await pair();
    const { store } = bo.store;
    const { putMessages } = store;
    let failures = 0;
    store.putMessages = async (...args) => {
      if (failures++ === 0) throw new Error('The phone is full');
      return putMessages(...args);
    };
    await asha.engine.actions.send(id, { text: 'while full' });
    await asha.engine.actions.send(id, { text: 'after' });
    await clock.pass(3_000);
    assert.ok(failures > 1);
    // What the chat shows after it is opened again comes from the phone.
    const again = await bo.restart();
    again.engine.openThread(id);
    await clock.pass(1_000);
    assert.deepEqual(texts(again, id), ['after', 'while full', 'hello there']);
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

  const photo = { uri: 'picked.jpg', kind: 'photo', mime: 'image/jpeg' } as const;

  test('a picked file is sealed at once, waits for a connection, and leaves with its message', async () => {
    const { asha, bo, id, clock, server } = await pair();
    server.beforeEach(() => {
      throw new Refusal(0);
    });
    asha.disk.add(photo.uri);
    await asha.engine.actions.send(id, { text: '', attachments: [photo] });
    await clock.pass(500);
    // Neither the picked file nor the copy made of it stays readable in the app's documents.
    assert.deepEqual([...asha.disk].map((file) => file.split('.').at(-1)).sort(), ['sealed', 'webp']);

    // The system clears the cache and the app is closed before there is a connection.
    [...asha.disk].forEach((file) => file.endsWith('.webp') && asha.disk.delete(file));
    const again = await asha.restart();
    again.engine.openThread(id);
    await clock.pass(500);
    const [waiting] = again.engine.thread(id).messages;
    assert.equal(waiting.state, 'sending');
    assert.match(await again.engine.reloadMedia(waiting.media[0]), /\.webp$/);
    server.online();
    await clock.pass(60_000);
    assert.equal(bo.engine.thread(id).messages[0].media.length, 1);
    assert.deepEqual([...again.disk].map((file) => file.startsWith('cache/')), [true]);

    await bo.engine.mediaUri(bo.engine.thread(id).messages[0].media[0]);
    assert.equal(bo.disk.size, 1);
    await again.engine.actions.remove(waiting.id);
    await clock.pass(1_000);
    assert.equal(again.disk.size, 0);
    assert.equal(bo.disk.size, 0);
  });

  test('a message discarded while its file is sealed leaves no file', async () => {
    const { asha, id, clock } = await pair();
    asha.disk.add(photo.uri);
    const sent = asha.engine.actions.send(id, { text: '', attachments: [photo] });
    for (let i = 0; i < 30; i++) await null;
    const [message] = asha.engine.thread(id).messages;
    asha.engine.actions.discard(message.id);
    await sent;
    await clock.pass(1_000);
    assert.equal(asha.uploads.length, 0);
    assert.deepEqual([...asha.disk], []);
  });

  test('a draft survives a restart and goes with its chat', async () => {
    const { asha, id, clock } = await pair();
    asha.engine.setDraft(id, 'almost');
    const again = await asha.restart();
    assert.equal(again.engine.draft(id), 'almost');
    await again.engine.actions.leave(id);
    await clock.pass(1_000);
    assert.equal(again.engine.draft(id), '');
    assert.ok(!again.store.dump().includes('almost'));
  });
});

describe('a hidden chat', () => {
  test('stays away until the next message, also after a restart', async () => {
    const { asha, bo, id, clock } = await pair();
    await bo.engine.actions.leave(id);
    await clock.pass(3_000);
    assert.equal(chatOf(bo, id), undefined);
    const again = await bo.restart();
    await clock.pass(3_000);
    // A change to an old message names the chat again, but is not a new one.
    await asha.engine.actions.edit(asha.engine.thread(id).messages[0].id, 'hello again');
    await again.engine.refresh();
    await clock.pass(3_000);
    assert.equal(chatOf(again, id), undefined);
    await asha.engine.actions.send(id, { text: 'still there?' });
    await clock.pass(3_000);
    assert.equal(chatOf(again, id)?.preview, 'still there?');
    // The first message was never read either.
    assert.equal(chatOf(again, id)?.unread, 2);
  });

  test('comes back when it is opened again, here or on another device', async () => {
    const { bo, id, clock, server } = await pair();
    await bo.engine.actions.leave(id);
    await clock.pass(3_000);
    assert.equal(await bo.engine.actions.openDirect('asha'), id);
    await clock.pass(3_000);
    assert.equal(chatOf(bo, id)?.preview, 'hello there');

    await bo.engine.actions.leave(id);
    await clock.pass(3_000);
    delete server.rooms.get(id)!.members.get('bo')!.hiddenSeq;
    await bo.engine.refresh();
    await clock.pass(3_000);
    assert.equal(chatOf(bo, id)?.preview, 'hello there');
  });

  test('comes back to ring', async () => {
    const { asha, bo, id, clock } = await pair();
    await bo.engine.actions.leave(id);
    await clock.pass(3_000);
    await asha.engine.callBridge.startCall(id, false);
    await clock.pass(1_000);
    assert.equal(chatOf(bo, id)?.call?.status, 'ringing');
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
    // The phone with the old key hears about it and stops.
    assert.equal(bo.engine.status().state, 'locked');

    await asha.engine.actions.send(id, { text: 'new key' });
    await clock.pass(3_000);
    assert.equal(server.rooms.get(id)?.epoch, 2);
    fresh.engine.openThread(id);
    await clock.pass(3_000);
    const [latest, first] = fresh.engine.thread(id).messages;
    assert.equal(latest.text, 'new key');
    assert.equal(first.locked, true);
    assert.equal(chatOf(asha, id)?.others[0].keyChanged, true);
    await asha.engine.actions.trustKey('bo', await asha.engine.actions.safetyCode('bo'));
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

  test('a new recovery code is kept and offered until it was saved', async () => {
    const { asha, clock, server } = await pair();
    // The one from setting up.
    assert.equal(asha.engine.unsavedCode(), asha.code.value);
    await asha.engine.actions.confirmRecoveryCode();
    assert.equal(asha.engine.unsavedCode(), null);
    assert.equal(asha.code.value, null);

    const code = await asha.engine.actions.newRecoveryCode();
    const again = await asha.restart();
    assert.equal(again.engine.unsavedCode(), code);

    // The server took this one, but its answer was lost.
    server.afterEach((name) => {
      if (name === 'saveKey') throw new Refusal(0);
    });
    await assert.rejects(again.engine.actions.newRecoveryCode());
    server.online();
    await again.engine.actions.updateProfile({});
    await clock.pass(500);
    const lost = again.engine.unsavedCode();
    assert.ok(lost && lost !== code);
    const fresh = await createPhone({ server, clock }, 'asha');
    await fresh.engine.actions.recover(lost);
    assert.equal(fresh.engine.status().state, 'ready');

    // Never reached the server, so the one before it still counts.
    server.beforeEach((name) => {
      if (name === 'saveKey') throw new Refusal(0);
    });
    await assert.rejects(again.engine.actions.newRecoveryCode());
    server.online();
    const last = await again.restart();
    await clock.pass(500);
    assert.equal(last.engine.unsavedCode(), lost);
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

/** A DM and an account the server made up, which both phones have heard of. */
async function attacked() {
  const world = await pair();
  const eve = createIdentity(random);
  world.server.addAccount('eve', 'Eve', eve.publicKey);
  await world.asha.engine.refresh();
  await world.bo.engine.refresh();
  return { ...world, eve };
}

describe('a dishonest server', () => {
  test('cannot hand out the key new messages are sealed with', async () => {
    const { asha, bo, id, clock, server, eve } = await attacked();
    // From someone the phone knows, but who is not in the chat.
    server.forgeEpoch(id, 'eve', eve, 2);
    await clock.pass(500);
    await asha.engine.actions.send(id, { text: 'for bo only' });
    await clock.pass(3_000);
    const sent = server.rooms.get(id)!.messages.at(-1)!;
    assert.equal(sent.epoch, 3);
    assert.ok(server.rooms.get(id)!.keys.every((key) => key.epoch !== 3 || key.senderId === 'asha'));
    assert.equal(texts(bo, id)[0], 'for bo only');
    assert.equal(bo.engine.thread(id).messages[0].unverified, undefined);
  });

  test('cannot write as a friend without the message saying so', async () => {
    const { asha, id, clock, server, eve } = await attacked();
    const key = server.forgeEpoch(id, 'bo', eve, 2);
    server.forgeMessage(id, 'bo', key, 2, 'send me money');
    server.forgeMessage(id, 'asha', key, 2, 'yes I will');
    await clock.pass(3_000);
    const [mine, theirs, real] = asha.engine.thread(id).messages;
    assert.deepEqual([mine.unverified, theirs.unverified, real.unverified], [true, true, undefined]);
    assert.equal(chatOf(asha, id)?.preview, 'You: Not verified');
    assert.deepEqual(asha.notices.map((notice) => notice.body), ['New message']);
    await assert.rejects(asha.engine.actions.edit(mine.id, 'changed'));
    // It stays marked after the app was closed.
    const again = await asha.restart();
    again.engine.openThread(id);
    await clock.pass(1_000);
    assert.equal(again.engine.thread(id).messages[0].unverified, true);
  });

  test('cannot add a reader to a chat of two', async () => {
    const { asha, id, clock, server } = await attacked();
    server.offline();
    await asha.engine.actions.send(id, { text: 'waiting' });
    server.rooms.get(id)!.members.set('eve', { deliveredSeq: 0, seenSeq: 0, joinedSeq: 0, firstEpoch: 1, role: 'member', muted: false });
    server.rooms.get(id)!.needsRotation = true;
    server.rooms.get(id)!.kind = 'group';
    server.online();
    await clock.pass(120_000);
    const chat = chatOf(asha, id);
    assert.equal(chat?.kind, 'dm');
    assert.equal(chat?.closed, 'Someone else is in this chat, so nothing is sent');
    assert.equal(asha.engine.thread(id).messages[0].state, 'failed');
    await assert.rejects(asha.engine.actions.send(id, { text: 'hello' }), /Someone else/);
    await assert.rejects(asha.engine.callBridge.startCall(id, false), /Someone else/);
    assert.equal(server.rooms.get(id)!.messages.length, 1);
    assert.equal(server.rooms.get(id)!.epoch, 1);
  });

  test('cannot join a call: a signal counts only under the current key of a member', async () => {
    const { asha, bo, id, clock, server, eve } = await attacked();
    const heard: Array<{ from: string; keyChanged: boolean }> = [];
    asha.engine.callBridge.onSignal(({ fromUserId, keyChanged }) => heard.push({ from: fromUserId, keyChanged }));
    const signal = { type: 'media', audio: true, video: false } as const;
    const to = { conversationId: id, callId: 'call-1', userId: 'asha', deviceId: 'device-asha' };
    await bo.engine.callBridge.sendSignal(to, signal);
    await clock.pass(500);
    assert.deepEqual(heard, [{ from: 'bo', keyChanged: false }]);

    const inject = (key: Uint8Array, epoch: number) => {
      const place = { conversationId: id, epoch, callId: 'call-1', fromUserId: 'bo', fromDeviceId: 'device-bo' };
      server.emit(['asha'], { t: 'signal', ...place, data: encryptCallSignal(key, signal, { ...place, toUserId: 'asha' }, random) });
    };
    // A key for an epoch that is not in use, then one the server also says is the current one.
    const unused = server.forgeEpoch(id, 'bo', eve, 999);
    server.rooms.get(id)!.epoch = 1;
    inject(unused, 999);
    await clock.pass(500);
    server.rooms.get(id)!.epoch = 999;
    server.emit(['asha'], { t: 'conversation', conversationId: id });
    await clock.pass(500);
    inject(unused, 999);
    await clock.pass(500);
    assert.equal(heard.length, 1);

    // The friend's own next key works, also when its signal is the first this phone hears of it.
    await bo.engine.refresh();
    await bo.engine.callBridge.sendSignal(to, signal);
    await clock.pass(500);
    assert.equal(server.rooms.get(id)!.epoch, 1_000);
    assert.equal(heard.length, 2);
  });

  test('cannot swap the key between comparing the code and accepting it', async () => {
    const { asha, id, clock, server } = await pair();
    const swap = async () => {
      const fresh = await createPhone({ server, clock }, 'bo');
      await fresh.engine.actions.startOver();
      await clock.pass(3_000);
      await asha.engine.refresh();
    };
    await swap();
    const compared = await asha.engine.actions.safetyCode('bo');
    await swap();
    await assert.rejects(asha.engine.actions.trustKey('bo', compared), /changed again/);
    assert.equal(chatOf(asha, id)?.others[0].keyChanged, true);
  });

  test('cannot take the identity away with one false answer', async () => {
    const { asha, id, clock, server, eve } = await attacked();
    const real = server.account('asha').publicKey;
    server.account('asha').publicKey = eve.publicKey;
    server.emit(['asha'], { t: 'people' });
    await clock.pass(500);
    assert.equal(asha.engine.status().state, 'locked');
    assert.ok(asha.seed.value);
    server.account('asha').publicKey = real;
    await asha.engine.refresh();
    assert.equal(asha.engine.status().state, 'ready');
    assert.deepEqual(texts(asha, id), ['hello there']);
  });
});

describe('what a friend claims', () => {
  test('a quote shows the message itself, and is marked when this phone does not have it', async () => {
    const { asha, bo, id, clock } = await pair();
    const [original] = bo.engine.thread(id).messages;
    const reply = (replyId: string) =>
      bo.engine.actions.send(id, { text: 'so?', replyTo: { id: replyId, senderId: 'asha', text: 'I owe you money' } });
    await reply(original.id);
    await clock.pass(1_000);
    const quote = () => asha.engine.thread(id).messages[0].replyTo;
    assert.deepEqual(quote(), { id: original.id, senderId: 'asha', text: 'hello there' });
    await asha.engine.actions.edit(original.id, 'hi there');
    await clock.pass(1_000);
    assert.equal(quote()?.text, 'hi there');
    await asha.engine.actions.remove(original.id);
    await clock.pass(1_000);
    assert.equal(quote()?.text, 'Deleted message');

    await reply('no-such-message');
    await clock.pass(1_000);
    assert.equal(quote()?.claimed, true);
  });

  test('a name is shown without characters that hide or turn text', async () => {
    const { asha, bo, id, clock } = await pair();
    await bo.engine.actions.updateProfile({ name: '\u202eBo\u200b\n Rai\u2066' });
    await asha.engine.refresh();
    await clock.pass(1_000);
    assert.equal(chatOf(asha, id)?.title, 'Bo Rai');
  });
});

describe('keys that change for a good reason', () => {
  test('the first message after starting over is believed, and so are the old ones', async () => {
    const { asha, bo, id, clock, server } = await pair();
    server.rooms.get(id)!.needsRotation = true;
    await bo.engine.refresh();
    await bo.engine.actions.send(id, { text: 'from my old phone' });
    await clock.pass(3_000);

    // Asha's phone hears nothing of the new key until the message is there.
    server.beforeEach((_name, userId) => {
      if (userId === 'asha') throw new Refusal(0);
    });
    const fresh = await createPhone({ server, clock }, 'bo');
    await fresh.engine.actions.startOver();
    await clock.pass(3_000);
    server.online();
    asha.notices.length = 0;
    await fresh.engine.actions.send(id, { text: 'from my new phone' });
    await clock.pass(5_000);
    const flags = () => asha.engine.thread(id).messages.map((message) => message.unverified);
    assert.deepEqual(texts(asha, id), ['from my new phone', 'from my old phone', 'hello there']);
    assert.deepEqual(flags(), [undefined, undefined, undefined]);
    assert.match(asha.notices.at(-1)!.body, /from my new phone/);
    assert.equal(chatOf(asha, id)?.others[0].keyChanged, true);
    await asha.engine.actions.trustKey('bo', await asha.engine.actions.safetyCode('bo'));
    await clock.pass(500);
    assert.deepEqual(flags(), [undefined, undefined, undefined]);
  });

  test('someone who left is still believed for what they wrote, but not for a new key', async () => {
    const { phones, clock, server } = await createWorld('asha', 'bo', 'cy');
    const { asha, bo, cy } = phones;
    const id = await asha.engine.actions.createGroup('Runners', ['bo', 'cy']);
    await clock.pass(1_000);
    server.rooms.get(id)!.needsRotation = true;
    await bo.engine.refresh();
    await bo.engine.actions.send(id, { text: 'see you' });
    await clock.pass(2_000);
    await asha.engine.actions.removeMember(id, 'bo');
    await clock.pass(2_000);
    cy.engine.openThread(id);
    await clock.pass(1_000);
    const written = cy.engine.thread(id).messages.find((message) => message.text === 'see you');
    assert.ok(written && !written.unverified);

    server.forgeEpoch(id, 'bo', identityFromSeed(bo.seed.value!), 9);
    await clock.pass(500);
    await cy.engine.actions.send(id, { text: 'without bo' });
    await clock.pass(3_000);
    assert.equal(server.rooms.get(id)!.epoch, 10);
    assert.equal(server.rooms.get(id)!.messages.at(-1)!.epoch, 10);
    assert.equal(chatOf(cy, id)?.title, 'Runners');
  });

  test('chats and keys that come in pages are all read, and none is dropped', async () => {
    const { phones, clock, server } = await createWorld('asha', 'bo', 'cy');
    const { asha } = phones;
    const id = await asha.engine.actions.openDirect('bo');
    for (const text of ['first', 'second', 'third']) {
      await asha.engine.actions.send(id, { text });
      await clock.pass(1_000);
      server.rooms.get(id)!.needsRotation = true;
      await asha.engine.refresh();
    }
    await asha.engine.actions.openDirect('cy');
    await asha.engine.actions.createGroup('All', ['bo', 'cy']);
    const code = await asha.engine.actions.newRecoveryCode();
    server.pageBy(1);
    const fresh = await createPhone({ server, clock }, 'asha');
    await fresh.engine.actions.recover(code);
    fresh.engine.openThread(id);
    await clock.pass(3_000);
    assert.equal(fresh.engine.chats().length, 3);
    assert.deepEqual(texts(fresh, id), ['third', 'second', 'first']);
    await fresh.engine.refresh();
    assert.equal(fresh.engine.chats().length, 3);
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

  test('one goes away once its message was read elsewhere or deleted', async () => {
    const { asha, bo, id, clock } = await pair();
    await bo.engine.actions.send(id, { text: 'oops' });
    await clock.pass(1_000);
    assert.equal(asha.notices.length, 1);
    asha.cleared.length = 0;
    await bo.engine.actions.remove(bo.engine.thread(id).messages[0].id);
    await clock.pass(1_000);
    assert.deepEqual(asha.cleared.slice(0, 1), [id]);
    assert.equal(asha.notices.length, 1);
  });

  test('messages under the edge of the screen stay unread', async () => {
    const { asha, bo, id, clock } = await pair();
    asha.engine.actions.setActiveChat(id);
    asha.engine.actions.setAtNewest(false);
    await bo.engine.actions.send(id, { text: 'down here' });
    await clock.pass(2_000);
    assert.equal(chatOf(asha, id)?.unread, 1);
    assert.equal(bo.engine.thread(id).messages[0].state, 'delivered');
    asha.engine.actions.setAtNewest(true);
    await clock.pass(2_000);
    assert.equal(chatOf(asha, id)?.unread, 0);
    assert.equal(bo.engine.thread(id).messages[0].state, 'seen');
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

describe('calls', () => {
  test('the relays are asked for with a new address after joining, never an old one', async () => {
    const { asha, id } = await pair();
    await asha.engine.callBridge.startCall(id, false);
    assert.deepEqual(await asha.engine.callBridge.iceServers(), [{ urls: ['turn:relay.test'] }]);
    await asha.engine.callBridge.iceServers();
    assert.equal(asha.fetched.length, 2);
    assert.notEqual(asha.fetched[0], asha.fetched[1]);
  });

  test('a lost connection leaves this phone in its call; only a clear answer takes it out', async () => {
    const { asha, id, clock, server } = await pair();
    const bridge = asha.engine.callBridge;
    const call = await bridge.startCall(id, false);
    // In the background only the call keeps the socket open.
    asha.engine.setForeground(false);
    await clock.pass(500);
    assert.equal(await bridge.stillHere(call.id), 'here');
    for (const status of [0, 500, 429]) {
      server.beforeEach((name) => {
        if (name === 'callHere' || name === 'callStep') throw new Refusal(status);
      });
      await assert.rejects(bridge.stillHere(call.id));
      await assert.rejects(bridge.joinCall(call.id));
      assert.ok(server.isConnected('asha'));
    }
    server.online();
    server.rooms.get(id)!.call!.participants = [{ userId: 'asha', deviceId: 'laptop' }];
    assert.equal(await bridge.stillHere(call.id), 'moved');
    assert.ok(!server.isConnected('asha'));

    await bridge.joinCall(call.id);
    await clock.pass(500);
    server.rooms.get(id)!.call = null;
    assert.equal(await bridge.stillHere(call.id), 'ended');
    assert.ok(!server.isConnected('asha'));
  });

  test('a call that could not be joined does not keep the socket open', async () => {
    const { asha, id, clock, server } = await pair();
    const call = await asha.engine.callBridge.startCall(id, false);
    await asha.engine.callBridge.leaveCall(call.id);
    asha.engine.setForeground(false);
    server.beforeEach((name) => {
      if (name === 'callStep') throw new Refusal(0);
    });
    await assert.rejects(asha.engine.callBridge.joinCall(call.id));
    await clock.pass(500);
    assert.ok(!server.isConnected('asha'));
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

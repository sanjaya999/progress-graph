/**
 * Names as others may see them. They come from the server as someone typed them, so characters that
 * draw nothing or turn the text around are taken out before a name reaches a screen or a notification.
 */
import type { Conversation, SocialPerson } from '@progress-graph/core';

import type { SocialApi } from './api';

/** Controls, direction marks, fillers and joiners that show as nothing. */
const HIDDEN: ReadonlyArray<readonly [number, number]> = [
  [0x00, 0x1f],
  [0x7f, 0x9f],
  [0xad, 0xad],
  [0x34f, 0x34f],
  [0x61c, 0x61c],
  [0x115f, 0x1160],
  [0x17b4, 0x17b5],
  [0x180b, 0x180f],
  [0x200b, 0x200b],
  [0x200e, 0x200f],
  [0x202a, 0x202e],
  [0x2060, 0x206f],
  [0x3164, 0x3164],
  [0xd800, 0xdfff],
  [0xfeff, 0xfeff],
  [0xffa0, 0xffa0],
  [0xfff0, 0xfffb],
  [0xe0100, 0xe01ef],
];
const SPACES = [0x09, 0x0a, 0x0b, 0x0c, 0x0d, 0x85, 0x2028, 0x2029];
const BLACK_FLAG = 0x1f3f4;
/** Scripts that need joiners, and emoji made of several, all start above Latin, Greek and Cyrillic. */
const JOINED_FROM = 0x600;
const MAX_CHARACTERS = 120;

const isJoiner = (code: number) => code === 0x200c || code === 0x200d;
const isTag = (code: number) => code >= 0xe0000 && code <= 0xe007f;

export function cleanName(name: string): string {
  const codes = Array.from(name.slice(0, MAX_CHARACTERS * 2), (char) => char.codePointAt(0)!);
  let out = '';
  let last = 0;
  /** Inside a flag such as Scotland's, which is written with tag characters. */
  let inFlag = false;
  codes.forEach((code, index) => {
    if (isTag(code)) {
      if (!inFlag) return;
    } else if (SPACES.includes(code)) {
      code = 0x20;
    } else if (isJoiner(code)) {
      if (last < JOINED_FROM || isJoiner(last) || (codes[index + 1] ?? 0) < JOINED_FROM) return;
    } else if (HIDDEN.some(([from, to]) => code >= from && code <= to)) {
      return;
    }
    inFlag = code === BLACK_FLAG || (inFlag && isTag(code));
    last = code;
    out += String.fromCodePoint(code);
  });
  return out.replace(/ {2,}/g, ' ').trim();
}

const cleanPerson = <P extends SocialPerson>(person: P): P => ({ ...person, name: cleanName(person.name) || person.username || 'Someone' });

const cleanMembers = (conversation: Conversation): Conversation => ({
  ...conversation,
  members: conversation.members.map((member) => ({ ...member, person: cleanPerson(member.person) })),
});

/** The routes, with every name in their replies cleaned. */
export function withCleanNames(api: SocialApi): SocialApi {
  const cleaned: Partial<SocialApi> = {
    async me() {
      const me = await api.me();
      return { ...me, profile: me.profile && cleanPerson(me.profile), suggested: { ...me.suggested, name: cleanName(me.suggested.name) } };
    },
    async person(username) {
      const found = await api.person(username);
      return { ...found, person: cleanPerson(found.person) };
    },
    async friends() {
      const list = await api.friends();
      return { friends: list.friends.map(cleanPerson), incoming: list.incoming.map(cleanPerson), outgoing: list.outgoing.map(cleanPerson) };
    },
    blocks: async () => (await api.blocks()).map(cleanPerson),
    async conversations(before) {
      const page = await api.conversations(before);
      return { ...page, conversations: page.conversations.map(cleanMembers) };
    },
    conversation: async (id) => cleanMembers(await api.conversation(id)),
    createConversation: async (body) => cleanMembers(await api.createConversation(body)),
  };
  return new Proxy(api, { get: (target, name) => Reflect.get(name in cleaned ? cleaned : target, name) });
}

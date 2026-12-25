/**
 * Conversation keys and the keys of people. A person's first public key is pinned; everything that
 * trusts a key compares it with the pin, because a dishonest server could hand out another.
 */
import {
  createConversationKey,
  DecryptError,
  decryptTitle,
  encryptTitle,
  openConversationKey,
  sealConversationKey,
  utf8Decode,
  utf8Encode,
} from '@progress-graph/core';
import type { Conversation, EpochInput, Identity, KeyEnvelope, RandomBytes, SocialPerson } from '@progress-graph/core';

import { fromBase64, NONCE_BYTES, open, seal, toBase64 } from '../vaultCrypto';
import type { SocialApi } from './api';
import type { SocialStore, StoredPerson } from './store';

/** Seals small values for this phone's own storage. */
export function createSealer(storeKey: Uint8Array, random: RandomBytes) {
  return {
    seal: (value: unknown) => toBase64(seal(storeKey, utf8Encode(JSON.stringify(value)), random(NONCE_BYTES))),
    /** Null for anything this phone did not write. */
    open(sealed: string): unknown {
      try {
        return JSON.parse(utf8Decode(open(storeKey, fromBase64(sealed)))) as unknown;
      } catch {
        return null;
      }
    },
  };
}

export type Sealer = ReturnType<typeof createSealer>;

interface EpochKey {
  key: Uint8Array;
  senderId: string;
  senderPublicKey: string;
}

/** Sealed with its place, so a row moved to another conversation is refused. */
interface StoredKey {
  c: string;
  e: number;
  k: string;
  s: string;
  p: string;
}

export interface KeyringDeps {
  userId: string;
  api: Pick<SocialApi, 'keys'>;
  store: Pick<SocialStore, 'putKey' | 'key' | 'putPeople'>;
  sealer: Sealer;
  random: RandomBytes;
  identity(): Identity | null;
  now(): number;
  yieldNow(): Promise<void>;
}

/** How long an epoch the server had no envelope for is left alone. */
const MISSING_MS = 60_000;

export function createKeyring(deps: KeyringDeps) {
  const { userId, store, random } = deps;
  const people = new Map<string, StoredPerson>();
  const keys = new Map<string, EpochKey>();
  /** Sealed keys fetched but not opened: each opening costs tens of milliseconds on Hermes. */
  const envelopes = new Map<string, KeyEnvelope>();
  const missing = new Map<string, number>();
  const fetching = new Map<string, Promise<void>>();
  const at = (conversationId: string, epoch: number) => `${conversationId}:${epoch}`;

  const pinOf = (id: string) => people.get(id)?.pinnedKey ?? null;

  function remember(seen: readonly SocialPerson[]): void {
    const changed: StoredPerson[] = [];
    for (const person of seen) {
      const known = people.get(person.id);
      const next = { person, pinnedKey: known?.pinnedKey ?? person.publicKey };
      if (known && JSON.stringify(known) === JSON.stringify(next)) continue;
      people.set(person.id, next);
      changed.push(next);
    }
    if (changed.length) void store.putPeople(changed).catch(() => {});
  }

  function hold(conversationId: string, epoch: number, entry: EpochKey): EpochKey {
    keys.set(at(conversationId, epoch), entry);
    const row: StoredKey = { c: conversationId, e: epoch, k: toBase64(entry.key), s: entry.senderId, p: entry.senderPublicKey };
    void store.putKey(conversationId, epoch, deps.sealer.seal(row)).catch(() => {});
    return entry;
  }

  function openEnvelope(conversationId: string, epoch: number): EpochKey | null {
    const envelope = envelopes.get(at(conversationId, epoch));
    const identity = deps.identity();
    if (!envelope || !identity || envelope.recipientPublicKey !== identity.publicKey) return null;
    envelopes.delete(at(conversationId, epoch));
    try {
      const key = openConversationKey(envelope.sealed, identity.privateKey, {
        conversationId,
        epoch,
        senderId: envelope.senderId,
        senderPublicKey: envelope.senderPublicKey,
        recipientId: userId,
        recipientPublicKey: identity.publicKey,
      });
      return hold(conversationId, epoch, { key, senderId: envelope.senderId, senderPublicKey: envelope.senderPublicKey });
    } catch {
      return null;
    }
  }

  function fetchKeys(conversationId: string): Promise<void> {
    const current = fetching.get(conversationId);
    if (current) return current;
    const run = deps.api
      .keys(conversationId)
      .then((list) => {
        for (const envelope of list) {
          const place = at(conversationId, envelope.epoch);
          if (!keys.has(place)) envelopes.set(place, envelope);
        }
      })
      .finally(() => fetching.delete(conversationId));
    fetching.set(conversationId, run);
    return run;
  }

  async function find(conversationId: string, epoch: number, fetch: boolean): Promise<EpochKey | null> {
    const place = at(conversationId, epoch);
    const held = keys.get(place);
    if (held) return held;
    const sealed = await store.key(conversationId, epoch);
    const row = sealed ? (deps.sealer.open(sealed) as StoredKey | null) : null;
    if (row && row.c === conversationId && row.e === epoch) {
      const entry = { key: fromBase64(row.k), senderId: row.s, senderPublicKey: row.p };
      keys.set(place, entry);
      return entry;
    }
    const opened = openEnvelope(conversationId, epoch);
    if (opened || !fetch || !deps.identity()) return opened;
    if (deps.now() - (missing.get(place) ?? -Infinity) < MISSING_MS) return null;
    await fetchKeys(conversationId);
    const fetched = openEnvelope(conversationId, epoch);
    if (!fetched) missing.set(place, deps.now());
    return fetched;
  }

  /**
   * Whether new messages may be sealed with this key: it must come from this account or from a key
   * known for its sender. Otherwise the server could have made the key itself.
   */
  function isTrusted(entry: EpochKey): boolean {
    if (entry.senderId === userId) return entry.senderPublicKey === deps.identity()?.publicKey;
    const sender = people.get(entry.senderId);
    return !!sender && (entry.senderPublicKey === sender.pinnedKey || entry.senderPublicKey === sender.person.publicKey);
  }

  return {
    restore(stored: readonly StoredPerson[]) {
      stored.forEach((row) => people.set(row.person.id, row));
    },
    remember,
    person: (id: string): SocialPerson | null => people.get(id)?.person ?? null,

    /** Their key is not the one this phone first saw. */
    keyChanged(person: SocialPerson): boolean {
      const pin = pinOf(person.id);
      return pin !== null && person.publicKey !== null && person.publicKey !== pin;
    },

    async trust(id: string): Promise<void> {
      const row = people.get(id);
      if (!row) return;
      const next = { ...row, pinnedKey: row.person.publicKey };
      people.set(id, next);
      await store.putPeople([next]);
    },

    /** The key for reading, or null when this account has none for that epoch. */
    async key(conversationId: string, epoch: number): Promise<Uint8Array | null> {
      return (await find(conversationId, epoch, true).catch(() => null))?.key ?? null;
    },

    /** The key for sealing new messages, or null when the epoch has to move first. Rejects without a connection. */
    async sendingKey(conversationId: string, epoch: number): Promise<Uint8Array | null> {
      const entry = await find(conversationId, epoch, true);
      return entry && isTrusted(entry) ? entry.key : null;
    },

    /** Forgets that keys were missing, after the conversation changed. */
    expectNew(conversationId: string) {
      for (const place of missing.keys()) if (place.startsWith(`${conversationId}:`)) missing.delete(place);
    },

    /** `strict` rejects when the key could not be fetched, for a caller about to seal the name again. */
    async title(conversation: Conversation, strict = false): Promise<string | null> {
      const { id, titleCiphertext, titleEpoch } = conversation;
      if (!titleCiphertext || !titleEpoch) return null;
      const entry = await find(id, titleEpoch, true).catch((error: unknown) => {
        if (strict) throw error;
        return null;
      });
      if (!entry) return null;
      try {
        return decryptTitle(entry.key, titleCiphertext, id, titleEpoch);
      } catch {
        return null;
      }
    },

    /** A whole new epoch sealed to `members`, the caller included. */
    async sealEpoch(
      conversationId: string,
      epoch: number,
      members: readonly SocialPerson[],
      title: string | null,
    ): Promise<{ input: EpochInput; key: Uint8Array }> {
      const identity = deps.identity();
      if (!identity) throw new DecryptError();
      const key = createConversationKey(random);
      const envelopeList: EpochInput['envelopes'] = [];
      for (const member of members) {
        // This phone's own key, whatever the server claims it is.
        const recipientPublicKey = member.id === userId ? identity.publicKey : member.publicKey;
        if (!recipientPublicKey) throw new Error(`${member.name} hasn’t finished setting up messages yet.`);
        const sealed = sealConversationKey(
          key,
          identity.privateKey,
          { conversationId, epoch, senderId: userId, senderPublicKey: identity.publicKey, recipientId: member.id, recipientPublicKey },
          random,
        );
        envelopeList.push({ userId: member.id, recipientPublicKey, sealed });
        await deps.yieldNow();
      }
      const titleCiphertext = title === null ? null : encryptTitle(key, title, conversationId, epoch, random);
      return { input: { epoch, envelopes: envelopeList, titleCiphertext }, key };
    },

    /** Keeps a key this phone made, once the server accepted it. */
    adopt(conversationId: string, epoch: number, key: Uint8Array) {
      const identity = deps.identity();
      if (identity) hold(conversationId, epoch, { key, senderId: userId, senderPublicKey: identity.publicKey });
    },

    forget(conversationId: string) {
      for (const map of [keys, envelopes, missing]) {
        for (const place of map.keys()) if (place.startsWith(`${conversationId}:`)) map.delete(place);
      }
    },
  };
}

export type Keyring = ReturnType<typeof createKeyring>;

import { describe, expect, it } from 'vitest';
import { createIdentity, openDeviceSeed, sealDeviceSeed, createLinkKey, prepareDeviceScan, scannedDevice } from '../social';

const id = 'a'.repeat(32);
const { publicKey } = createLinkKey(n => new Uint8Array(n).fill(7));
const value = `progressgraph:signin?v=1&i=${id}&k=${publicKey}`;
const info = { name: 'Computer', publicKey, expiresAt: new Date(Date.now()+120000).toISOString() };

describe('phone approval', () => {
  it('accepts only the exact versioned format and refuses substituted keys', async () => {
    for (const input of ['other', value + '&secret=a', value + '&i=other', value.replace('v=1', 'v=2')]) {
      expect(scannedDevice(input)).toBeNull();
    }
    const other = createLinkKey(n => new Uint8Array(n).fill(9));
    expect(await prepareDeviceScan(value, async () => ({ ...info, publicKey: other.publicKey }))).toBeNull();
  });
  it('scanning never approves, cancellation is final and double taps have one effect', async () => {
    for (const decision of [false, true]) {
      const sent: boolean[] = [];
      const scan = await prepareDeviceScan(value, async () => info);
      expect(sent).toHaveLength(0);
      const send = async (request: string, key: string | null) => {
        expect(request === id && (!key || key === publicKey)).toBe(true);
        sent.push(key !== null);
      };
      await Promise.all([scan!.decide(decision, send), scan!.decide(true, send)]);
      expect(sent).toEqual([decision]);
    }
  });
});

it('opens only for this request, account and recipient', () => {
  const random = (n: number) => crypto.getRandomValues(new Uint8Array(n));
  const owner = createIdentity(random);
  const link = createLinkKey(random);
  const packet = sealDeviceSeed(owner.seed, link.publicKey, id, 'owner', random);
  const seed = openDeviceSeed(packet, link, id, 'owner', owner.publicKey);
  expect(seed.every((b,i) => b === owner.seed[i])).toBe(true);
  expect(() => openDeviceSeed(packet, link, id, 'owner', createIdentity(random).publicKey)).toThrow();
  expect(() => openDeviceSeed(packet, link, 'other', 'owner', owner.publicKey)).toThrow();
});

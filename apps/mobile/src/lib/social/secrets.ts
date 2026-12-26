/**
 * What must never leave SecureStore (Android Keystore, iOS Keychain, this device only): the
 * account's identity seed, the key its messages are sealed under here, and this device's id.
 */
import { createId } from '@progress-graph/core';
import * as Crypto from 'expo-crypto';
import * as SecureStore from 'expo-secure-store';

import { fromBase64, KEY_BYTES, toBase64 } from '../vaultCrypto';

/** Readable while the phone is locked: a push has to be decrypted then. */
const OPTIONS: SecureStore.SecureStoreOptions = {
  keychainAccessible: SecureStore.AFTER_FIRST_UNLOCK_THIS_DEVICE_ONLY,
};
const DEVICE_KEY = 'pg.social.device';

/** Hermes has no Web Crypto. */
export const random = (length: number): Uint8Array => Crypto.getRandomBytes(length);

/** An account id as part of a key or file name. */
export const safeName = (id: string) => id.replace(/[^A-Za-z0-9_-]/g, '_');

const seedKey = (userId: string) => `pg.social.seed.${safeName(userId)}`;
const codeKey = (userId: string) => `pg.social.code.${safeName(userId)}`;
const storeKeyName = (userId: string) => `pg.social.store.${safeName(userId)}`;

export async function readSeed(userId: string): Promise<Uint8Array | null> {
  const stored = await SecureStore.getItemAsync(seedKey(userId), OPTIONS);
  return stored ? fromBase64(stored) : null;
}

export const writeSeed = (userId: string, seed: Uint8Array) =>
  SecureStore.setItemAsync(seedKey(userId), toBase64(seed), OPTIONS);

export const clearSeed = (userId: string) => SecureStore.deleteItemAsync(seedKey(userId), OPTIONS);

/** A new recovery code, until the person has saved it. */
export const readCode = (userId: string) => SecureStore.getItemAsync(codeKey(userId), OPTIONS);
export const writeCode = (userId: string, code: string) => SecureStore.setItemAsync(codeKey(userId), code, OPTIONS);
export const clearCode = (userId: string) => SecureStore.deleteItemAsync(codeKey(userId), OPTIONS);

/** `isNew` when nothing sealed earlier can be opened, so what the phone holds has to go. */
export async function openStoreKey(userId: string): Promise<{ key: Uint8Array; isNew: boolean }> {
  const stored = await SecureStore.getItemAsync(storeKeyName(userId), OPTIONS);
  if (stored) return { key: fromBase64(stored), isNew: false };
  const key = random(KEY_BYTES);
  await SecureStore.setItemAsync(storeKeyName(userId), toBase64(key), OPTIONS);
  return { key, isNew: true };
}

let device: Promise<string> | null = null;

/** Names this phone in calls and push. It is not tied to the hardware, and sign-out replaces it. */
export function deviceId(): Promise<string> {
  device ??= (async () => {
    const stored = await SecureStore.getItemAsync(DEVICE_KEY, OPTIONS);
    if (stored) return stored;
    const id = createId(random);
    await SecureStore.setItemAsync(DEVICE_KEY, id, OPTIONS);
    return id;
  })().catch((error: unknown) => {
    device = null;
    throw error;
  });
  return device;
}

export async function clearSecrets(userId: string): Promise<void> {
  device = null;
  await Promise.all([seedKey(userId), codeKey(userId), storeKeyName(userId), DEVICE_KEY].map((key) => SecureStore.deleteItemAsync(key, OPTIONS)));
}

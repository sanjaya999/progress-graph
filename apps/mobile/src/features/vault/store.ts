/**
 * The Vault on this phone: one sealed file for the records and one per photo, under
 * documentDirectory/vault, opened with a key kept in SecureStore (Android Keystore,
 * iOS Keychain, this device only). Nothing is sent anywhere. Unlocking asks for the
 * phone's fingerprint, face or screen lock; the vault locks again a minute after the
 * app leaves the screen, except while the gallery or the share sheet is open.
 */
import * as Crypto from 'expo-crypto';
import * as FileSystem from 'expo-file-system';
import { ImageManipulator, SaveFormat } from 'expo-image-manipulator';
import * as ImagePicker from 'expo-image-picker';
import * as LocalAuthentication from 'expo-local-authentication';
import * as SecureStore from 'expo-secure-store';
import { useSyncExternalStore } from 'react';
import { AppState } from 'react-native';

import { generateUuid } from '../../lib/uuid';
import { EMPTY_VAULT, cropRect, parseVault } from '../../lib/vault';
import type { Rect, VaultData } from '../../lib/vault';
import { KEY_BYTES, NONCE_BYTES, fromBase64, open, seal, toBase64, utf8Decode, utf8Encode } from '../../lib/vaultCrypto';

const KEY_NAME = 'pg.vaultKey';
const KEY_OPTIONS: SecureStore.SecureStoreOptions = { keychainAccessible: SecureStore.WHEN_UNLOCKED_THIS_DEVICE_ONLY };
const DIR = `${FileSystem.documentDirectory}vault/`;
const DATA_FILE = `${DIR}data.bin`;
const photoFile = (id: string) => `${DIR}${id}.bin`;

/** Time away from the screen before the vault locks. */
const RELOCK_MS = 60_000;
const PHOTO_SIDE = 1600;

export type VaultState =
  | { status: 'locked'; error?: string }
  | { status: 'unlocking' }
  | { status: 'open'; data: VaultData };

let state: VaultState = { status: 'locked' };
let key: Uint8Array | null = null;
const photos = new Map<string, string>();
const listeners = new Set<() => void>();

function set(next: VaultState) {
  state = next;
  for (const listener of listeners) listener();
}

let leftAt: number | null = null;
/** Pickers and the share sheet in use: leaving the app for them does not lock the vault. */
let holds = 0;
AppState.addEventListener('change', (next) => {
  if (next === 'active') {
    if (leftAt !== null && holds === 0 && Date.now() - leftAt > RELOCK_MS) lock();
    leftAt = null;
  } else if (leftAt === null) leftAt = Date.now();
});

export const getVault = () => state;

/** Runs `task`, which leaves the app for the system UI, without the vault locking meanwhile. */
export async function holding<T>(task: () => Promise<T>): Promise<T> {
  holds++;
  try {
    return await task();
  } finally {
    holds--;
  }
}

export function useVault(): VaultState {
  return useSyncExternalStore(
    (listener) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    () => state,
  );
}

export function lock() {
  key = null;
  photos.clear();
  set({ status: 'locked' });
}

const random = (bytes: number) => Crypto.getRandomBytes(bytes);

async function readSealed(uri: string): Promise<Uint8Array> {
  return open(key!, fromBase64(await FileSystem.readAsStringAsync(uri, { encoding: FileSystem.EncodingType.Base64 })));
}

async function writeSealed(uri: string, bytes: Uint8Array) {
  await FileSystem.makeDirectoryAsync(DIR, { intermediates: true }).catch(() => {});
  const tmp = `${uri}.tmp`;
  await FileSystem.writeAsStringAsync(tmp, toBase64(seal(key!, bytes, random(NONCE_BYTES))), {
    encoding: FileSystem.EncodingType.Base64,
  });
  // Replace in one step, so a crash mid-write never leaves half a vault.
  await FileSystem.moveAsync({ from: tmp, to: uri });
}

/** The phone's own lock, when it has one. A phone with no lock opens straight away. */
async function confirmOwner(): Promise<boolean> {
  const level = await LocalAuthentication.getEnrolledLevelAsync();
  if (level === LocalAuthentication.SecurityLevel.NONE) return true;
  const result = await LocalAuthentication.authenticateAsync({ promptMessage: 'Unlock Vault' });
  return result.success;
}

export async function unlock(): Promise<void> {
  if (state.status !== 'locked') return;
  set({ status: 'unlocking' });
  try {
    if (!(await confirmOwner())) return set({ status: 'locked' });
    const exists = (await FileSystem.getInfoAsync(DATA_FILE)).exists;
    const stored = await SecureStore.getItemAsync(KEY_NAME, KEY_OPTIONS);
    if (stored) key = fromBase64(stored);
    else if (exists) {
      return set({ status: 'locked', error: 'This vault’s key is missing on this phone, so it can’t be opened.' });
    } else {
      key = random(KEY_BYTES);
      await SecureStore.setItemAsync(KEY_NAME, toBase64(key), KEY_OPTIONS);
    }
    const data = exists ? parseVault(JSON.parse(utf8Decode(await readSealed(DATA_FILE)))) : EMPTY_VAULT;
    set({ status: 'open', data });
  } catch {
    key = null;
    set({ status: 'locked', error: 'Couldn’t open the vault. Try again.' });
  }
}

let writes = Promise.resolve();

/** What the vault's folder tells without the key: whether anything was ever kept, and how many photos there are. Never unlocks. */
export async function vaultFolder(): Promise<{ used: boolean; photos: number }> {
  const files = await FileSystem.readDirectoryAsync(DIR).catch((): string[] => []);
  const sealed = files.filter((name) => name.endsWith('.bin'));
  const used = sealed.includes('data.bin');
  return { used, photos: sealed.length - (used ? 1 : 0) };
}

/** Saves the whole vault; writes run one after another in call order. */
export function save(data: VaultData): Promise<void> {
  if (state.status !== 'open' || !key) return Promise.reject(new Error('Vault is locked'));
  set({ status: 'open', data });
  const bytes = utf8Encode(JSON.stringify(data));
  writes = writes.catch(() => {}).then(() => writeSealed(DATA_FILE, bytes));
  return writes;
}

/** A photo as a data URI, decrypted once per unlock. */
export async function photo(id: string): Promise<string> {
  const cached = photos.get(id);
  if (cached) return cached;
  const uri = `data:image/jpeg;base64,${toBase64(await readSealed(photoFile(id)))}`;
  photos.set(id, uri);
  return uri;
}

export async function deletePhotos(ids: string[]) {
  for (const id of ids) {
    photos.delete(id);
    await FileSystem.deleteAsync(photoFile(id), { idempotent: true }).catch(() => {});
  }
}

/**
 * Shrinks a photo to 1600 px on the long side, optionally cropped to `crop` (fractions of a
 * portrait photo), seals it and deletes the plain copies left in the cache. Returns its id.
 */
async function sealPhoto(source: string, crop: Rect | null): Promise<string> {
  const original = await ImageManipulator.manipulate(source).renderAsync();
  let saved: { uri: string; base64?: string } | null = null;
  try {
    let { width, height } = original;
    let context = ImageManipulator.manipulate(original);
    // The guide assumes a portrait photo; a sideways one keeps the whole frame.
    if (crop && height > width) {
      const area = cropRect(crop);
      context = context.crop({
        originX: Math.round(area.x * width),
        originY: Math.round(area.y * height),
        width: Math.round(area.w * width),
        height: Math.round(area.h * height),
      });
      width = Math.round(area.w * width);
      height = Math.round(area.h * height);
    }
    if (Math.max(width, height) > PHOTO_SIDE) {
      context = context.resize(width >= height ? { width: PHOTO_SIDE } : { height: PHOTO_SIDE });
    }
    const sized = await context.renderAsync();
    saved = await sized.saveAsync({ format: SaveFormat.JPEG, compress: 0.8, base64: true });
    sized.release();
    const id = generateUuid();
    await writeSealed(photoFile(id), fromBase64(saved.base64 ?? ''));
    photos.set(id, `data:image/jpeg;base64,${saved.base64}`);
    return id;
  } finally {
    original.release();
    for (const uri of [source, saved?.uri]) {
      if (uri?.startsWith(FileSystem.cacheDirectory ?? '\0')) await FileSystem.deleteAsync(uri, { idempotent: true }).catch(() => {});
    }
  }
}

/** A photo from the vault's own camera, cropped to the guide it was taken with. */
export const addCapturedPhoto = (uri: string, frame: Rect | null) => sealPhoto(uri, frame);

/** Picks one photo from the gallery. Null when cancelled. */
export async function addLibraryPhoto(): Promise<string | null> {
  const result = await holding(() => ImagePicker.launchImageLibraryAsync({ mediaTypes: ['images'], quality: 1 }));
  if (result.canceled || !result.assets[0]) return null;
  return sealPhoto(result.assets[0].uri, null);
}

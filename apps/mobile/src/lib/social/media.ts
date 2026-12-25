/**
 * Photos, GIFs and recordings on this phone: shrunk before they are encrypted, uploaded sealed, and
 * kept decrypted only in the app's own cache folder, which sign-out deletes.
 */
import { MEDIA_LIMITS, MEDIA_MAX_SEALED_BYTES } from '@progress-graph/core';
import type { MediaRef } from '@progress-graph/core';
import * as FileSystem from 'expo-file-system';
import { ImageManipulator, SaveFormat } from 'expo-image-manipulator';
import type { ImageRef } from 'expo-image-manipulator';

import { ApiError } from '../api';
import type { Attachment } from './contract';
import type { MediaPort, PreparedMedia } from './engine';
import { decodeBase64, encodeBase64, openMedia, sealMedia } from './mediaCrypto';
import type { Yield } from './mediaCrypto';
import { evictions, extensionOf, fitEdge, MEDIA_CACHE_BYTES, refuseFile, sentMime, squeeze } from './mediaPlan';
import type { CachedFile, PictureLimits } from './mediaPlan';
import { random, safeName } from './secrets';
import type { SocialStore } from './store';

const BASE64 = { encoding: FileSystem.EncodingType.Base64 };
const BLUR_EDGE = 24;
const BLUR_MAX_CHARS = 2_000;
const DOWNLOADS_AT_ONCE = 3;

/** Unsent files. Not in the cache, which the system may clear before they are sent. */
const outgoingDir = (userId: string) => `${FileSystem.documentDirectory}social/${safeName(userId)}/`;
const cacheDir = (userId: string) => `${FileSystem.cacheDirectory}social/${safeName(userId)}/`;

export async function deleteSocialFiles(userId: string): Promise<void> {
  await FileSystem.deleteAsync(outgoingDir(userId), { idempotent: true });
  await FileSystem.deleteAsync(cacheDir(userId), { idempotent: true });
}

const remove = (uri: string) => FileSystem.deleteAsync(uri, { idempotent: true }).catch(() => {});
const isRemote = (uri: string) => /^https?:/i.test(uri);

async function sizeOf(uri: string): Promise<number> {
  const info = await FileSystem.getInfoAsync(uri);
  if (!info.exists) throw new Error('This file is no longer on the phone.');
  return info.size;
}

interface Picture {
  uri: string;
  bytes: number;
  width: number;
  height: number;
  mime: 'image/webp' | 'image/jpeg';
}

/** Saves as WebP, or as JPEG where the phone cannot. Either way no metadata of the original remains. */
async function savePicture(image: ImageRef, quality: number): Promise<{ uri: string; mime: Picture['mime'] }> {
  try {
    const { uri } = await image.saveAsync({ format: SaveFormat.WEBP, compress: quality });
    return { uri, mime: 'image/webp' };
  } catch {
    const { uri } = await image.saveAsync({ format: SaveFormat.JPEG, compress: quality });
    return { uri, mime: 'image/jpeg' };
  }
}

/** Squeezes `source` into the limits. Its pixels are decoded once, turned the right way up. */
async function shrink(source: ImageRef, limits: PictureLimits): Promise<Picture> {
  let sized: { edge: number; image: ImageRef } | null = null;
  try {
    return await squeeze<Picture>(
      limits,
      async ({ edge, quality }) => {
        const { width, height } = fitEdge(source.width, source.height, edge);
        if (sized?.edge !== edge) {
          sized?.image.release();
          sized = null;
          sized = { edge, image: await ImageManipulator.manipulate(source).resize({ width, height }).renderAsync() };
        }
        const { uri, mime } = await savePicture(sized.image, quality);
        return { uri, mime, width, height, bytes: await sizeOf(uri) };
      },
      (picture) => void remove(picture.uri),
    );
  } finally {
    // Assigned inside the callback, which the compiler does not follow.
    (sized as { image: ImageRef } | null)?.image.release();
  }
}

/** A few hundred bytes, drawn blurred until the picture arrives. Never worth failing over. */
async function blurOf(source: ImageRef): Promise<string | undefined> {
  try {
    const image = await ImageManipulator.manipulate(source).resize(fitEdge(source.width, source.height, BLUR_EDGE)).renderAsync();
    try {
      const { uri, mime } = await savePicture(image, 0.4);
      const data = `data:${mime};base64,${await FileSystem.readAsStringAsync(uri, BASE64)}`;
      await remove(uri);
      return data.length <= BLUR_MAX_CHARS ? data : undefined;
    } finally {
      image.release();
    }
  } catch {
    return undefined;
  }
}

export interface OpenMedia extends MediaPort {
  /** After this nothing decrypted is written any more. */
  close(): void;
}

export async function createMedia(userId: string, store: SocialStore, yieldNow: Yield): Promise<OpenMedia> {
  const outgoing = outgoingDir(userId);
  const cache = cacheDir(userId);
  await FileSystem.makeDirectoryAsync(outgoing, { intermediates: true }).catch(() => {});

  let closed = false;
  const assertOpen = () => {
    if (closed) throw new Error('Signed out');
  };

  let index: Promise<Map<string, CachedFile>> | null = null;
  const files = () =>
    (index ??= store.files().then(
      (rows) => new Map(rows.map((row) => [row.id, row])),
      () => new Map<string, CachedFile>(),
    ));

  async function touch(file: CachedFile): Promise<string> {
    const used = { ...file, usedAt: Date.now() };
    (await files()).set(file.id, used);
    await store.putFile(used).catch(() => {});
    return `${cache}${file.name}`;
  }

  /** Records a file written to the cache and makes room for it. */
  async function record(id: string, name: string, bytes: number): Promise<string> {
    const uri = await touch({ id, name, bytes, usedAt: 0 });
    const held = await files();
    const old = evictions([...held.values()], MEDIA_CACHE_BYTES, id);
    for (const file of old) {
      held.delete(file.id);
      await remove(`${cache}${file.name}`);
    }
    if (old.length) await store.removeFiles(old.map((file) => file.id)).catch(() => {});
    return uri;
  }

  const makeCache = () => FileSystem.makeDirectoryAsync(cache, { intermediates: true }).catch(() => {});

  let running = 0;
  const waiting: Array<() => void> = [];
  async function inTurn<T>(task: () => Promise<T>): Promise<T> {
    if (running >= DOWNLOADS_AT_ONCE) await new Promise<void>((resolve) => waiting.push(resolve));
    running++;
    try {
      return await task();
    } finally {
      running--;
      waiting.shift()?.();
    }
  }

  async function download(media: MediaRef, address: () => Promise<string>): Promise<string> {
    assertOpen();
    await makeCache();
    const name = `${safeName(media.id)}.${extensionOf(media.mime)}`;
    const sealed = `${cache}${safeName(media.id)}.sealed`;
    try {
      const reply = await FileSystem.downloadAsync(await address(), sealed);
      if (reply.status !== 200) throw new ApiError(reply.status, 'This file could not be downloaded.');
      if ((await sizeOf(sealed)) > MEDIA_MAX_SEALED_BYTES) throw new Error('This file is too large.');
      const plain = await openMedia(await decodeBase64(await FileSystem.readAsStringAsync(sealed, BASE64), yieldNow), media.key, yieldNow);
      const text = await encodeBase64(plain, yieldNow);
      assertOpen();
      await FileSystem.writeAsStringAsync(`${cache}${name}`, text, BASE64);
      return await record(media.id, name, plain.length);
    } finally {
      await remove(sealed);
    }
  }

  const opening = new Map<string, Promise<string>>();

  async function find(media: MediaRef, address: () => Promise<string>): Promise<string> {
    const held = (await files()).get(media.id);
    if (held && (await FileSystem.getInfoAsync(`${cache}${held.name}`)).exists) return touch(held);
    return inTurn(() => download(media, address));
  }

  /** Copies what will be sent to `target` and describes it. */
  async function shape(attachment: Attachment, target: string): Promise<Omit<PreparedMedia, 'file' | 'sealedBytes'>> {
    if (attachment.kind === 'photo') {
      const source = await ImageManipulator.manipulate(attachment.uri).renderAsync();
      try {
        const picture = await shrink(source, MEDIA_LIMITS.photo);
        const plain = `${target}.${extensionOf(picture.mime)}`;
        await FileSystem.moveAsync({ from: picture.uri, to: plain });
        const { mime, bytes, width, height } = picture;
        return { plain, ref: { kind: 'photo', key: '', mime, bytes, width, height, blur: await blurOf(source) } };
      } finally {
        source.release();
      }
    }

    const { kind } = attachment;
    const mime = sentMime(kind, attachment.mime);
    const plain = `${target}.${extensionOf(mime)}`;
    if (isRemote(attachment.uri)) {
      const reply = await FileSystem.downloadAsync(attachment.uri, plain).catch(() => {
        throw new ApiError(0, 'Can’t reach the server.');
      });
      if (reply.status !== 200) throw new ApiError(reply.status, 'This GIF could not be downloaded.');
    } else {
      await sizeOf(attachment.uri);
      await FileSystem.copyAsync({ from: attachment.uri, to: plain });
    }
    const bytes = await sizeOf(plain);
    const refusal = refuseFile(kind, bytes, MEDIA_LIMITS[kind].maxBytes);
    if (refusal) {
      await remove(plain);
      throw new Error(refusal);
    }
    if (kind === 'voice') {
      const waveform = attachment.waveform?.slice(0, 48).map((level) => Math.min(31, Math.max(0, Math.round(level))));
      return { plain, ref: { kind, key: '', mime, bytes, seconds: attachment.seconds, waveform } };
    }

    // The manipulator reads a GIF's first frame.
    const frame = await ImageManipulator.manipulate(plain).renderAsync().catch(() => null);
    const width = frame?.width ?? attachment.width;
    const height = frame?.height ?? attachment.height;
    const blur = frame ? await blurOf(frame) : undefined;
    frame?.release();
    return { plain, ref: { kind, key: '', mime, bytes, width, height, blur } };
  }

  return {
    async check({ kind, uri }) {
      if (isRemote(uri)) return;
      const bytes = await sizeOf(uri);
      const refusal = kind === 'photo' ? null : refuseFile(kind, bytes, MEDIA_LIMITS[kind].maxBytes);
      if (refusal) throw new Error(refusal);
    },

    async prepare(attachment, name) {
      assertOpen();
      const target = `${outgoing}${safeName(name)}`;
      const { plain, ref } = await shape(attachment, target);
      const bytes = await decodeBase64(await FileSystem.readAsStringAsync(plain, BASE64), yieldNow);
      const { key, sealed } = await sealMedia(bytes, random, yieldNow);
      const file = `${target}.sealed`;
      await FileSystem.writeAsStringAsync(file, await encodeBase64(sealed, yieldNow), BASE64);
      return { file, sealedBytes: sealed.length, plain, ref: { ...ref, key } };
    },

    exists: async (file) => (await FileSystem.getInfoAsync(file)).exists,

    async upload(url, file, mime) {
      const reply = await FileSystem.uploadAsync(url, file, {
        httpMethod: 'PUT',
        uploadType: FileSystem.FileSystemUploadType.BINARY_CONTENT,
        headers: { 'Content-Type': mime },
      }).catch(() => {
        throw new ApiError(0, 'Can’t reach the server.');
      });
      if (reply.status >= 200 && reply.status < 300) return;
      // An address that ran out is replaced on the next try.
      throw new ApiError(reply.status === 401 || reply.status === 403 ? 503 : reply.status, 'This file could not be uploaded.');
    },

    async avatar(picture) {
      const source = await ImageManipulator.manipulate(picture.uri).renderAsync();
      let square: ImageRef | null = null;
      try {
        const side = Math.min(source.width, source.height);
        square = await ImageManipulator.manipulate(source)
          .crop({ originX: Math.floor((source.width - side) / 2), originY: Math.floor((source.height - side) / 2), width: side, height: side })
          .renderAsync();
        const { uri, mime, bytes } = await shrink(square, MEDIA_LIMITS.avatar);
        return { file: uri, mime, bytes };
      } finally {
        square?.release();
        source.release();
      }
    },

    async adopt(mediaId, plain, mime) {
      assertOpen();
      await makeCache();
      const name = `${safeName(mediaId)}.${extensionOf(mime)}`;
      const bytes = await sizeOf(plain);
      await FileSystem.moveAsync({ from: plain, to: `${cache}${name}` });
      return record(mediaId, name, bytes);
    },

    open(media, address) {
      const current = opening.get(media.id);
      if (current) return current;
      const run = find(media, address).finally(() => opening.delete(media.id));
      opening.set(media.id, run);
      return run;
    },

    async discard(list) {
      const own = [FileSystem.documentDirectory, FileSystem.cacheDirectory];
      for (const file of list) if (own.some((dir) => dir !== null && file.startsWith(dir))) await remove(file);
    },

    close() {
      closed = true;
    },
  };
}

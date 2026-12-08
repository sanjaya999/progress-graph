/** Picks photos for an assistant message and shrinks them to what the model needs. */
import { ASSISTANT_MAX_IMAGE_BYTES, base64Bytes } from '@progress-graph/core';
import type { AssistantImageInput } from '@progress-graph/core';
import { ImageManipulator, SaveFormat } from 'expo-image-manipulator';
import type { ImageRef } from 'expo-image-manipulator';
import * as ImagePicker from 'expo-image-picker';

/** A photo ready to send: `uri` shows it on screen, `image` is what the server receives. */
export interface ChatPhoto {
  uri: string;
  image: AssistantImageInput;
}

export type PhotoSource = 'library' | 'camera';

const LONGEST_SIDE = 1280;
/** Tried in order until the photo fits the server's size limit. */
const QUALITIES = [0.7, 0.5];

export class PhotoError extends Error {}

/**
 * Re-encodes as JPEG with the longest side at most 1280 px. The size comes from the
 * decoded image, so a rotated camera photo is measured the way it is shown. Re-encoding
 * also drops EXIF data such as location.
 */
async function prepare(uri: string): Promise<ChatPhoto> {
  const refs: ImageRef[] = [];
  try {
    const original = await ImageManipulator.manipulate(uri).renderAsync();
    refs.push(original);
    const { width, height } = original;
    let sized = original;
    if (Math.max(width, height) > LONGEST_SIDE) {
      sized = await ImageManipulator.manipulate(original)
        .resize(width >= height ? { width: LONGEST_SIDE } : { height: LONGEST_SIDE })
        .renderAsync();
      refs.push(sized);
    }
    for (const compress of QUALITIES) {
      const saved = await sized.saveAsync({ format: SaveFormat.JPEG, compress, base64: true });
      if (saved.base64 && base64Bytes(saved.base64) <= ASSISTANT_MAX_IMAGE_BYTES) {
        return { uri: saved.uri, image: { mediaType: 'image/jpeg', data: saved.base64 } };
      }
    }
    throw new PhotoError('This photo is too large to send.');
  } catch (error) {
    if (error instanceof PhotoError) throw error;
    throw new PhotoError('Couldn’t read this photo. Try another one.');
  } finally {
    for (const ref of refs) ref.release();
  }
}

/** Opens the library or the camera and returns up to `limit` prepared photos. Empty when cancelled. */
export async function pickPhotos(source: PhotoSource, limit: number): Promise<ChatPhoto[]> {
  if (limit < 1) return [];
  let result: ImagePicker.ImagePickerResult;
  if (source === 'camera') {
    const permission = await ImagePicker.requestCameraPermissionsAsync();
    if (!permission.granted) {
      throw new PhotoError('Camera access is off. Allow it for Progress Graph in your phone’s settings.');
    }
    result = await ImagePicker.launchCameraAsync({ mediaTypes: ['images'], quality: 1 });
  } else {
    result = await ImagePicker.launchImageLibraryAsync({
      mediaTypes: ['images'],
      allowsMultipleSelection: limit > 1,
      selectionLimit: limit,
      quality: 1,
    });
  }
  if (result.canceled) return [];
  const photos: ChatPhoto[] = [];
  for (const asset of result.assets.slice(0, limit)) photos.push(await prepare(asset.uri));
  return photos;
}

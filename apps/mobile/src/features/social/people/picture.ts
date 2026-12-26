/** Pictures for a profile or a message, from the gallery or the camera. The engine shrinks them. */
import * as ImagePicker from 'expo-image-picker';

import type { Attachment } from '../../../lib/social';

const NO_CAMERA = 'Camera access is off. Allow it in your phone’s settings.';

export function toAttachment({ uri, mimeType, width, height }: Pick<ImagePicker.ImagePickerAsset, 'uri' | 'mimeType' | 'width' | 'height'>): Attachment {
  const isGif = mimeType === 'image/gif' || /\.gif$/i.test(uri);
  return { uri, kind: isGif ? 'gif' : 'photo', mime: mimeType ?? (isGif ? 'image/gif' : 'image/jpeg'), width, height };
}

/** Up to `limit` pictures and GIFs. Empty when cancelled. */
export async function pickFromGallery(limit: number): Promise<Attachment[]> {
  if (limit < 1) return [];
  const result = await ImagePicker.launchImageLibraryAsync({
    mediaTypes: ['images'],
    allowsMultipleSelection: limit > 1,
    selectionLimit: limit,
    orderedSelection: true,
    // Untouched, so a GIF keeps moving.
    quality: 1,
  });
  return result.canceled ? [] : result.assets.slice(0, limit).map(toAttachment);
}

export async function takePhoto(): Promise<Attachment[]> {
  const permission = await ImagePicker.requestCameraPermissionsAsync();
  if (!permission.granted) throw new Error(NO_CAMERA);
  const result = await ImagePicker.launchCameraAsync({ mediaTypes: ['images'], quality: 1 });
  return result.canceled ? [] : result.assets.map(toAttachment);
}

/** A square one for a profile. */
export async function pickFace(): Promise<Attachment | null> {
  const result = await ImagePicker.launchImageLibraryAsync({ mediaTypes: ['images'], allowsEditing: true, aspect: [1, 1], quality: 1 });
  return result.canceled ? null : { ...toAttachment(result.assets[0]), kind: 'photo' };
}

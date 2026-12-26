/**
 * GIFs, stickers and pictures from the keyboard or the clipboard, which React Native's text field
 * refuses. Only Android has a native side; elsewhere, and in an APK built before runtime 1.1.28,
 * nothing arrives.
 */
import { requireOptionalNativeModule } from 'expo';
import type { NativeModule } from 'expo';

export interface KeyboardPicture {
  /** A copy in the cache folder. */
  uri: string;
  mime: string;
  width: number;
  height: number;
}

/** `picture` is null when it could not be read. `tag` is the field's node handle. */
export interface KeyboardPictureEvent {
  tag: number;
  picture: KeyboardPicture | null;
  /** Where the keyboard found it on the web. Not every keyboard says, and no APK before runtime 1.1.29 passes it on. */
  link?: string | null;
}

declare class KeyboardMediaNative extends NativeModule<{ onPicture: (event: KeyboardPictureEvent) => void }> {
  accept(tag: number): Promise<void>;
}

const native = requireOptionalNativeModule<KeyboardMediaNative>('KeyboardMedia');

export const KeyboardMedia = {
  /** Call while the field has the focus. */
  accept(tag: number | null): void {
    if (tag !== null) native?.accept(tag).catch(() => {});
  },
  subscribe(listener: (event: KeyboardPictureEvent) => void): () => void {
    const subscription = native?.addListener('onPicture', listener);
    return () => subscription?.remove();
  },
};

/** Copying a value and sharing items as a PDF with an optional watermark. */
import * as Clipboard from 'expo-clipboard';
import * as FileSystem from 'expo-file-system';
import * as Print from 'expo-print';
import * as Sharing from 'expo-sharing';
import { Platform } from 'react-native';

import { haptics, toast } from '../../lib/haptics';
import { pdfHtml, pdfName, watermarkText } from '../../lib/vault';
import type { VaultItem } from '../../lib/vault';
import { holding, photo } from './store';

/** Copied values leave the clipboard after this long, if nothing else was copied since. */
const CLEAR_MS = 60_000;
let clearTimer: ReturnType<typeof setTimeout> | undefined;

export async function copy(text: string, what: string) {
  await Clipboard.setStringAsync(text);
  haptics.tap();
  // Android 13+ confirms a copy on its own.
  if (Platform.OS !== 'android' || Number(Platform.Version) < 33) toast(`${what} copied`);
  clearTimeout(clearTimer);
  clearTimer = setTimeout(() => {
    Clipboard.getStringAsync()
      .then((current) => (current === text ? Clipboard.setStringAsync('') : false))
      .catch(() => {});
  }, CLEAR_MS);
}

const SHARE_DIR = `${FileSystem.cacheDirectory}vault-share/`;

/** Removes the last shared PDF, so a plain copy never sits in the cache longer than needed. */
export const clearShared = () => FileSystem.deleteAsync(SHARE_DIR, { idempotent: true }).catch(() => {});

/** A4 at 72 points per inch. */
const A4 = { width: 595, height: 842 };

export async function sharePdf(items: VaultItem[], title: string, watermark: string | null, emergency = false) {
  const entries = await Promise.all(items.map(async (item) => ({ item, photos: await Promise.all(item.photos.map(photo)) })));
  const { uri } = await Print.printToFileAsync({
    html: pdfHtml(entries, watermark === null ? null : watermarkText(watermark, new Date()), emergency),
    ...A4,
    margins: { left: 0, top: 0, right: 0, bottom: 0 },
  });
  await clearShared();
  await FileSystem.makeDirectoryAsync(SHARE_DIR, { intermediates: true });
  const target = SHARE_DIR + pdfName(title);
  await FileSystem.moveAsync({ from: uri, to: target });
  await holding(() => Sharing.shareAsync(target, { mimeType: 'application/pdf', UTI: 'com.adobe.pdf', dialogTitle: title }));
}

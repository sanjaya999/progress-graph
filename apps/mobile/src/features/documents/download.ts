/**
 * Saves a document to the cache from a signed link, then hands it to another
 * app: Android's "Open with", where the person can keep, print or send it.
 * iOS has no such hand-off without a share module, so it opens the link in
 * the in-app browser, which has its own share button.
 */
import type { DocumentRecord } from '@progress-graph/core';
import * as FileSystem from 'expo-file-system/legacy';
import * as IntentLauncher from 'expo-intent-launcher';
import * as WebBrowser from 'expo-web-browser';
import { Platform } from 'react-native';

import { api } from '../../lib/api';
import { cacheFileName } from '../../lib/documentFiles';

export async function openDocumentElsewhere(document: Pick<DocumentRecord, 'id' | 'name' | 'mime'>): Promise<void> {
  const { url } = await api.docs.url(document.id, 'attachment');
  if (Platform.OS !== 'android' || !FileSystem.cacheDirectory) {
    await WebBrowser.openBrowserAsync(url);
    return;
  }
  const folder = `${FileSystem.cacheDirectory}documents/${document.id}/`;
  const target = `${folder}${cacheFileName(document.name)}`;
  if (!(await FileSystem.getInfoAsync(target)).exists) {
    await FileSystem.makeDirectoryAsync(folder, { intermediates: true });
    const result = await FileSystem.downloadAsync(url, target).catch(() => undefined);
    // An error page also "downloads" successfully, so the status matters.
    if (result?.status !== 200) {
      await FileSystem.deleteAsync(target, { idempotent: true }).catch(() => {});
      throw new Error('The download failed. Check your connection, then try again.');
    }
  }
  const contentUri = await FileSystem.getContentUriAsync(target);
  try {
    await IntentLauncher.startActivityAsync('android.intent.action.VIEW', {
      data: contentUri,
      flags: 1, // FLAG_GRANT_READ_URI_PERMISSION
      type: document.mime,
    });
  } catch {
    throw new Error('No app on this phone opens this kind of file.');
  }
}

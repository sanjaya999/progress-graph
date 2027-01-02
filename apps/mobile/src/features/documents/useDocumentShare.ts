import { DOCUMENT_MIME, MAX_DOCUMENT_BYTES } from '@progress-graph/core';
import { requireOptionalNativeModule, type NativeModule } from 'expo';
import * as FileSystem from 'expo-file-system';
import { router } from 'expo-router';
import { useEffect } from 'react';
import { Alert } from 'react-native';

import { useAuth } from '../../lib/auth';
import { cacheFileName, uploadFailureMessage } from '../../lib/documentFiles';
import { toast } from '../../lib/haptics';
import { usePreferences } from '../../lib/preferences';
import { prepareDocument, uploadDocument, UploadError, type UploadHandle } from './upload';

declare class ShareModule extends NativeModule<{ onShare: () => void }> {
  take(): string | null;
  copy(source: string, limit: number): Promise<{ uri?: string; name?: string; mime?: string; size: number }>;
}

const share = requireOptionalNativeModule<ShareModule>('DocumentShare');

/** While `isHeld`, files shared to the app stay where they are. */
export function useDocumentShare(isHeld: boolean) {
  const { status, account } = useAuth();
  const { preferences, ready } = usePreferences();
  const enabled = preferences.documentsEnabled;
  useEffect(() => {
    if (!share || isHeld || status === 'loading' || (status === 'signedIn' && !ready)) return;
    let active = true;
    let busy = false;
    let upload: UploadHandle | undefined;
    const drain = async () => {
      if (busy || !active) return;
      let source = share.take();
      if (source === null) return;
      if (status !== 'signedIn' || !enabled) {
        while (share.take() !== null) { /* Discard the rest of this share before changing accounts. */ }
        Alert.alert('Share to Documents', status !== 'signedIn'
          ? 'Sign in and share the files again.'
          : 'Turn on Documents in Profile, then share the files again.');
        return;
      }
      busy = true;
      toast('Saving to Documents…');
      let saved = 0;
      const failures: string[] = [];
      while (active && source !== null) {
        let uri: string | undefined;
        try {
          const file = await share.copy(source, MAX_DOCUMENT_BYTES);
          uri = file.uri;
          if (file.size > MAX_DOCUMENT_BYTES) throw new UploadError(uploadFailureMessage(413));
          if (!uri) throw new Error();
          const extension = Object.entries(DOCUMENT_MIME).find(([, mime]) => mime === file.mime)?.[0];
          const base = cacheFileName(file.name || 'Document');
          const name = extension && !base.includes('.') ? base + '.' + extension : base;
          const document = await prepareDocument({ uri, name, size: file.size });
          if (!active) return;
          upload = uploadDocument(document, null, () => {});
          await upload.done;
          saved++;
        } catch (error) {
          failures.push(error instanceof UploadError ? error.message : 'Could not read the shared file. Try sharing it again.');
        } finally {
          upload = undefined;
          if (uri) await FileSystem.deleteAsync(uri, { idempotent: true }).catch(() => {});
        }
        if (active) source = share.take();
      }
      busy = false;
      if (!active) return;
      if (saved) {
        router.push('/documents');
        toast(saved === 1 ? 'Saved to Documents' : `Saved ${saved} files to Documents`);
      }
      if (failures.length) Alert.alert(`Couldn’t save ${failures.length} ${failures.length === 1 ? "file" : "files"}`, [...new Set(failures)].join('\n'));
    };
    const subscription = share.addListener('onShare', () => void drain());
    void drain();
    return () => {
      active = false;
      upload?.cancel();
      subscription.remove();
    };
  }, [status, account?.id, ready, enabled, isHeld]);
}

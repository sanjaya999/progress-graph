/** Uploading offline data into the signed-in account: Profile's rows and the offer made right after sign-in. */
import { CloudUpload, FileUp } from 'lucide-react-native';
import { useEffect, useState } from 'react';
import { Alert } from 'react-native';

import { Divider, ListRow } from '../../components/ui';
import { errorMessage } from '../../lib/api';
import { haptics } from '../../lib/haptics';
import type { OfflineSnapshot } from '../../lib/local';
import type { ImportResult } from '../../lib/onlineImport';
import { GUTTER } from '../../lib/tokens';
import { clearTransfer, pickBackup, readTransfer } from './backupFiles';
import { UploadSheet } from './UploadSheet';

/** The data left by "Sign in to move data online", until it is uploaded in full. */
function usePendingTransfer() {
  const [pending, setPending] = useState<OfflineSnapshot | null>(null);
  useEffect(() => {
    let active = true;
    readTransfer().then((snapshot) => {
      if (active) setPending(snapshot);
    });
    return () => {
      active = false;
    };
  }, []);
  const settle = (result: ImportResult) => {
    if (result.failures.length > 0) return;
    setPending(null);
    void clearTransfer();
  };
  return { pending, settle };
}

/** Offers the waiting offline data once, right after sign-in. Mount it keyed by the account. */
export function OfflineTransferOffer() {
  const { pending, settle } = usePendingTransfer();
  const [dismissed, setDismissed] = useState(false);
  if (!pending || dismissed) return null;
  return (
    <UploadSheet snapshot={pending} declineLabel="Not now" onClose={() => setDismissed(true)} onFinished={settle} />
  );
}

/** Profile rows while signed in. */
export function OnlineImportRows() {
  const { pending, settle } = usePendingTransfer();
  const [uploading, setUploading] = useState<{ snapshot: OfflineSnapshot; transfer: boolean } | null>(null);

  const pick = async () => {
    haptics.tap();
    try {
      const snapshot = await pickBackup();
      if (snapshot) setUploading({ snapshot, transfer: false });
    } catch (error) {
      haptics.error();
      Alert.alert('Couldn’t open that file', errorMessage(error));
    }
  };

  return (
    <>
      {pending ? (
        <>
          <ListRow
            icon={CloudUpload}
            title="Upload offline data"
            detail={`${pending.profile.name}’s data from this phone is ready`}
            onPress={() => setUploading({ snapshot: pending, transfer: true })}
          />
          <Divider inset={GUTTER} />
        </>
      ) : null}
      <ListRow icon={FileUp} title="Import offline backup" detail="Upload a .json backup into this account" onPress={pick} />
      {uploading ? (
        <UploadSheet
          snapshot={uploading.snapshot}
          onClose={() => setUploading(null)}
          onFinished={uploading.transfer ? settle : undefined}
        />
      ) : null}
    </>
  );
}

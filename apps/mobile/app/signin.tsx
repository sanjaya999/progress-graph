import { deviceInfoSchema, scannedDevice } from '@progress-graph/core';
import { CameraView, useCameraPermissions } from 'expo-camera';
import { useEffect, useRef, useState } from 'react';
import { Linking, View } from 'react-native';

import { closeModal, ModalScreen } from '../src/components/ModalScreen';
import { Button, GUTTER, Sheet, T } from '../src/components/ui';
import { ApiError, getToken, request } from '../src/lib/api';
import { useAuth } from '../src/lib/auth';
import { currentEngine } from '../src/lib/social/session';

type Confirmation = { name: string; finish: (approve: boolean) => Promise<void> };

function problem(error: unknown) {
  if (error instanceof ApiError && error.status === 401) return 'Sign in again.';
  if (error instanceof ApiError && error.status === 404) return 'Code expired. Scan a new one.';
  return 'Could not connect. Check your connection.';
}

// No route params. Only CameraView can supply the value to scan.
export default function ComputerSignIn() {
  const auth = useAuth();
  const user = auth.status === 'signedIn' ? auth.user?.id : undefined;
  const [permission, ask] = useCameraPermissions();
  const [pending, setPending] = useState<Confirmation>();
  const [error, setError] = useState('');
  const [done, setDone] = useState('');
  const [busy, setBusy] = useState(false);
  const locked = useRef(false);
  const submitted = useRef(false);
  const asked = useRef(false);
  useEffect(() => {
    if (user && permission?.status === 'undetermined' && !asked.current) {
      asked.current = true;
      void ask().catch(() => setError('Camera unavailable.'));
    }
  }, [user, permission, ask]);

  async function scan(data: string) {
    if (locked.current || !user) return;
    locked.current = true;
    const code = scannedDevice(data);
    if (!code) return setError('Scan a Progress Graph sign-in code.');
    try {
      const expectedSession = await getToken();
      if (!expectedSession) return setError('Sign in again.');
      const path = '/api/auth/device/' + code.id;
      const info = deviceInfoSchema.parse(await request(path, { expectedSession }));
      if (info.publicKey !== code.publicKey) return setError('Code changed. Scan a new one.');
      submitted.current = false;
      setPending({
        name: info.name,
        async finish(approve) {
          if (submitted.current) return;
          submitted.current = true;
          setBusy(true);
          try {
            if (approve) {
              const box = currentEngine()?.deviceBox(user, code.id, code.publicKey);
              await request(path, { method: 'PUT', expectedSession, body: { box } });
              setDone('Signed in on ' + info.name);
            } else {
              await request(path, { method: 'DELETE', expectedSession });
              closeModal();
            }
          } catch (e) {
            setError(problem(e));
          } finally {
            setBusy(false);
            setPending(undefined);
          }
        },
      });
    } catch (e) {
      setError(problem(e));
    }
  }

  return (
    <ModalScreen title="Sign in on a computer">
      <View style={{ padding: GUTTER, gap: 16 }}>
        {!user ? <T>{auth.status === 'offline' ? 'Connect to the internet.' : 'Sign in again.'}</T>
          : done ? <><T>{done}</T><Button label="Done" onPress={closeModal} /></>
          : error ? <><T>{error}</T><Button label="Scan again" onPress={() => { locked.current = false; setError(''); }} /></>
          : permission?.granted ? !pending && <>
            <T>Scan the code on your computer.</T>
            <CameraView style={{ width: '100%', aspectRatio: 1 }} facing="back"
              barcodeScannerSettings={{ barcodeTypes: ['qr'] }}
              onMountError={() => setError('Camera unavailable.')}
              onBarcodeScanned={({ data }) => void scan(data)} />
          </> : permission?.status === 'denied' ? <>
            <T>Allow camera access to scan a code.</T>
            <Button label="Open settings" onPress={() => void Linking.openSettings()} />
          </> : null}
      </View>
      <Sheet visible={!!pending && !!user} title="Sign in on a computer" onClose={() => void pending?.finish(false)}>
        <View style={{ padding: GUTTER, gap: 16 }}>
          <T variant="title">{pending?.name}</T>
          <T>Only scan a code on your own computer.</T>
          <Button label="Sign in" loading={busy} onPress={() => void pending?.finish(true)} />
          <Button label="Cancel" variant="secondary" disabled={busy} onPress={() => void pending?.finish(false)} />
        </View>
      </Sheet>
    </ModalScreen>
  );
}

import { prepareDeviceScan } from '@progress-graph/core';
import { CameraView, useCameraPermissions } from 'expo-camera';
import { useEffect, useRef, useState } from 'react';
import { AppState, Linking, View } from 'react-native';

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
  const [permission, ask, refreshPermission] = useCameraPermissions();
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

  useEffect(() => {
    const subscription = AppState.addEventListener('change', state => {
      if (state === 'active' && user) void refreshPermission().catch(() => setError('Camera unavailable.'));
    });
    return () => subscription.remove();
  }, [refreshPermission, user]);

  async function scan(data: string) {
    if (locked.current || !user) return;
    locked.current = true;
    try {
      const expectedSession = await getToken();
      if (!expectedSession) return setError('Sign in again.');
      const info = await prepareDeviceScan(data, id => request('/api/auth/device/' + id, { expectedSession }));
      if (!info) return setError('Scan a valid Progress Graph sign-in code.');
      submitted.current = false;
      setPending({
        name: info.name,
        async finish(approve) {
          if (submitted.current) return;
          submitted.current = true;
          setBusy(true);
          try {
            await info.decide(approve, async (id, key) => {
              const path = '/api/auth/device/' + id;
              if (key) {
                const box = currentEngine()?.deviceBox(user, id, key);
                await request(path, { method: 'PUT', expectedSession, body: { box } });
                setDone('Signed in on ' + info.name);
              } else {
                await request(path, { method: 'DELETE', expectedSession });
                closeModal();
              }
            });
          } catch (e) {
            if (approve) setError(problem(e)); else closeModal();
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

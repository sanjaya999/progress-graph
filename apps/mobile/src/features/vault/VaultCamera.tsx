/**
 * The vault's own camera. It stays inside the app, so Android cannot kill the app
 * while the system camera is open (and lose the photo), and it captures at a modest
 * size instead of the sensor's full resolution. A card or page frame guides the shot,
 * and the photo is cropped to it.
 */
import { CameraView, useCameraPermissions } from 'expo-camera';
import { X } from 'lucide-react-native';
import { useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Linking, Modal, Platform, Pressable, View, useWindowDimensions } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Button, Segmented, T } from '../../components/ui';
import { toast } from '../../lib/haptics';
import { RADIUS, SPACE } from '../../lib/tokens';
import { cameraSize, frameRect } from '../../lib/vault';
import type { CameraFrame } from '../../lib/vault';
import { addCapturedPhoto } from './store';

const FRAMES = [
  { value: 'card', label: 'Card' },
  { value: 'page', label: 'Page' },
  { value: 'full', label: 'Full' },
] as const;

const WHITE = '#FFFFFF';

export function VaultCamera({ onClose, onAdded }: { onClose: () => void; onAdded: (id: string) => void }) {
  const insets = useSafeAreaInsets();
  const { width } = useWindowDimensions();
  const height = (width * 4) / 3;
  const camera = useRef<CameraView>(null);
  const [permission, requestPermission] = useCameraPermissions();
  const [frame, setFrame] = useState<CameraFrame>('card');
  const [ready, setReady] = useState(false);
  const [size, setSize] = useState<string | undefined>(undefined);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (permission && !permission.granted && permission.canAskAgain) void requestPermission();
  }, [permission, requestPermission]);

  const onReady = async () => {
    setReady(true);
    // Android otherwise captures at the sensor's full size, up to 50 MP.
    if (Platform.OS !== 'android' || size) return;
    const sizes = await camera.current?.getAvailablePictureSizesAsync().catch(() => []);
    const chosen = cameraSize(sizes ?? []);
    if (chosen) setSize(chosen);
  };

  const shoot = async () => {
    if (!camera.current || busy) return;
    setBusy(true);
    try {
      const picture = await camera.current.takePictureAsync({ quality: 0.9 });
      if (!picture) throw new Error('No picture');
      onAdded(await addCapturedPhoto(picture.uri, frameRect(frame)));
      onClose();
    } catch {
      toast('Couldn’t take the photo. Try again.', { alert: true });
      setBusy(false);
    }
  };

  const rect = frameRect(frame);
  return (
    <Modal visible transparent={false} animationType="none" statusBarTranslucent onRequestClose={onClose}>
      <View style={{ flex: 1, backgroundColor: '#000000', paddingTop: insets.top, paddingBottom: insets.bottom }}>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: SPACE.md, padding: SPACE.md }}>
          <Pressable accessibilityRole="button" accessibilityLabel="Close camera" onPress={onClose} hitSlop={12}>
            <X size={26} color={WHITE} />
          </Pressable>
          <View style={{ flex: 1 }}>
            <Segmented options={FRAMES} value={frame} onChange={setFrame} />
          </View>
        </View>

        <View style={{ width, height, marginTop: 'auto', marginBottom: 'auto' }}>
          {permission?.granted ? (
            <>
              <CameraView
                ref={camera}
                style={{ width, height }}
                facing="back"
                ratio="4:3"
                pictureSize={size}
                animateShutter={false}
                onCameraReady={() => void onReady()}
              />
              {rect ? (
                <View
                  pointerEvents="none"
                  style={{
                    position: 'absolute',
                    left: rect.x * width,
                    top: rect.y * height,
                    width: rect.w * width,
                    height: rect.h * height,
                    borderWidth: 2,
                    borderColor: WHITE,
                    borderRadius: RADIUS.md,
                  }}
                />
              ) : null}
            </>
          ) : permission ? (
            <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', gap: SPACE.md, padding: SPACE.xl }}>
              <T color={WHITE} style={{ textAlign: 'center' }}>
                Camera access is off
              </T>
              <Button variant="secondary" small label="Open settings" onPress={() => void Linking.openSettings()} />
            </View>
          ) : null}
        </View>

        <View style={{ alignItems: 'center', paddingVertical: SPACE.xl }}>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Take photo"
            disabled={!ready || busy}
            onPress={shoot}
            style={({ pressed }) => ({
              width: 72,
              height: 72,
              borderRadius: RADIUS.pill,
              borderWidth: 4,
              borderColor: WHITE,
              alignItems: 'center',
              justifyContent: 'center',
              opacity: ready ? 1 : 0.4,
              transform: [{ scale: pressed ? 0.94 : 1 }],
            })}
          >
            {busy ? (
              <ActivityIndicator color={WHITE} />
            ) : (
              <View style={{ width: 56, height: 56, borderRadius: RADIUS.pill, backgroundColor: WHITE }} />
            )}
          </Pressable>
        </View>
      </View>
    </Modal>
  );
}

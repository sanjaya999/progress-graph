import { useLocalSearchParams } from 'expo-router';
import { usePreventScreenCapture } from 'expo-screen-capture';
import { StatusBar } from 'expo-status-bar';
import { RotateCw, X } from 'lucide-react-native';
import { useEffect, useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { closeModal } from '../src/components/ModalScreen';
import { useVault } from '../src/features/vault/store';
import { VaultPhoto } from '../src/features/vault/VaultPhoto';
import { RADIUS } from '../src/lib/tokens';
import { hasVaultPhoto } from '../src/lib/vault';

export default function VaultPhotoScreen() {
  usePreventScreenCapture('vault-photo');
  const vault = useVault();
  const { id } = useLocalSearchParams();
  const insets = useSafeAreaInsets();
  const [controls, setControls] = useState(true);
  const [turns, setTurns] = useState(0);
  const [{ width, height }, setSize] = useState({ width: 0, height: 0 });
  const sideways = turns % 2 === 1;
  const valid = vault.status === 'open' && hasVaultPhoto(vault.data.items, id);

  useEffect(() => {
    if (!valid) closeModal();
  }, [valid]);

  if (!valid) return null;
  return (
    <View style={styles.screen}>
      <StatusBar hidden />
      <Pressable
        style={styles.frame}
        accessibilityRole="button"
        accessibilityLabel={controls ? 'Hide photo controls' : 'Show photo controls'}
        onPress={() => setControls((shown) => !shown)}
        onLayout={({ nativeEvent: { layout } }) => setSize({ width: layout.width, height: layout.height })}
      >
        <VaultPhoto
          key={id}
          id={id}
          contain
          style={{
            width: sideways ? height : width,
            height: sideways ? width : height,
            transform: [{ rotate: `${turns * 90}deg` }],
          }}
        />
      </Pressable>
      {controls ? (
        <View pointerEvents="box-none" style={[styles.actions, { top: insets.top + 8 }]}>
          <Pressable accessibilityRole="button" accessibilityLabel="Close photo" onPress={closeModal} style={styles.button}>
            <X color="#FFFFFF" size={24} />
          </Pressable>
          <Pressable accessibilityRole="button" accessibilityLabel="Rotate photo" onPress={() => setTurns((n) => (n + 1) % 4)} style={styles.button}>
            <RotateCw color="#FFFFFF" size={24} />
          </Pressable>
        </View>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: '#000000', overflow: 'hidden' },
  frame: { flex: 1, alignItems: 'center', justifyContent: 'center' },
  actions: { position: 'absolute', left: 16, right: 16, flexDirection: 'row', justifyContent: 'space-between' },
  button: { width: 48, height: 48, borderRadius: RADIUS.pill, alignItems: 'center', justifyContent: 'center', backgroundColor: 'rgba(0,0,0,0.65)' },
});

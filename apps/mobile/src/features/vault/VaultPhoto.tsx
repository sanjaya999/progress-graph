/** One encrypted photo, decrypted on demand while the vault is open. */
import { useEffect, useState } from 'react';
import { ActivityIndicator, Image, Text, View } from 'react-native';
import type { ImageStyle, StyleProp, ViewStyle } from 'react-native';

import { useTheme } from '../../lib/theme';
import { photo } from './store';

export function VaultPhoto({
  id,
  style,
  contain,
}: {
  id: string;
  style: StyleProp<ImageStyle>;
  contain?: boolean;
}) {
  const { surfaces } = useTheme();
  const backgroundColor = contain ? '#000000' : surfaces.sunken;
  const [failed, setFailed] = useState(false);
  const [uri, setUri] = useState<string | null>(null);
  useEffect(() => {
    let live = true;
    photo(id)
      .then((value) => live && setUri(value))
      .catch(() => live && setFailed(true));
    return () => {
      live = false;
    };
  }, [id]);
  if (!uri || failed) {
    return (
      <View style={[style as StyleProp<ViewStyle>, { backgroundColor, alignItems: 'center', justifyContent: 'center' }]}>
        {contain && (failed ? <Text style={{ color: '#FFFFFF' }}>Couldn’t open this photo.</Text> : <ActivityIndicator color="#FFFFFF" />)}
      </View>
    );
  }
  return (
    <Image
      source={{ uri }}
      style={[style, { backgroundColor }]}
      resizeMode={contain ? 'contain' : 'cover'}
      onError={() => setFailed(true)}
    />
  );
}

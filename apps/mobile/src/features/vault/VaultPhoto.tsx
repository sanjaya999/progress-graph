/** One encrypted photo, decrypted on demand while the vault is open. */
import { useEffect, useState } from 'react';
import { Image, View } from 'react-native';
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
  const [uri, setUri] = useState<string | null>(null);
  useEffect(() => {
    let live = true;
    photo(id)
      .then((value) => live && setUri(value))
      .catch(() => {});
    return () => {
      live = false;
    };
  }, [id]);
  if (!uri) return <View style={[style as StyleProp<ViewStyle>, { backgroundColor: surfaces.sunken }]} />;
  return <Image source={{ uri }} style={[style, { backgroundColor: surfaces.sunken }]} resizeMode={contain ? 'contain' : 'cover'} />;
}

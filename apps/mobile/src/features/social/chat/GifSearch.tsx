import { Image } from 'expo-image';
import { useCallback, useEffect, useState } from 'react';
import { FlatList, Pressable, StyleSheet, useWindowDimensions, View } from 'react-native';

import { EmptyState, Field, Loading, T } from '../../../components/ui';
import { errorMessage } from '../../../lib/api';
import { social } from '../../../lib/social';
import type { Attachment } from '../../../lib/social';
import { useTheme } from '../../../lib/theme';
import { GUTTER, RADIUS, SPACE } from '../../../lib/tokens';

type Gif = NonNullable<Awaited<ReturnType<typeof social.searchGifs>>>[number];

const WAIT_MS = 350;
const GAP = SPACE.xs;

/** Whether this server can search GIFs. Asked once the panel opens. */
export function useGifSearch(isOpen: boolean): boolean {
  const [isThere, setThere] = useState(false);
  useEffect(() => {
    if (!isOpen || isThere) return;
    let isCurrent = true;
    social.searchGifs('').then(
      (gifs) => isCurrent && setThere(gifs !== null),
      () => {},
    );
    return () => {
      isCurrent = false;
    };
  }, [isOpen, isThere]);
  return isThere;
}

export function GifSearch({ onPick }: { onPick: (gif: Attachment) => void }) {
  const { surfaces } = useTheme();
  const { width } = useWindowDimensions();
  const [query, setQuery] = useState('');
  const [gifs, setGifs] = useState<Gif[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    let isCurrent = true;
    const timer = setTimeout(
      () => {
        social.searchGifs(query.trim()).then(
          (found) => {
            if (!isCurrent) return;
            setGifs(found ?? []);
            setError(null);
          },
          (reason: unknown) => isCurrent && setError(errorMessage(reason)),
        );
      },
      query ? WAIT_MS : 0,
    );
    return () => {
      isCurrent = false;
      clearTimeout(timer);
    };
  }, [query]);

  const side = (width - 2 * SPACE.md - 2 * GAP) / 3;
  const renderItem = useCallback(
    ({ item }: { item: Gif }) => (
      <Pressable
        accessibilityRole="imagebutton"
        accessibilityLabel="Send GIF"
        onPress={() => onPick({ uri: item.url, kind: 'gif', mime: 'image/gif', width: item.width, height: item.height })}
        style={({ pressed }) => ({ opacity: pressed ? 0.6 : 1 })}
      >
        <Image source={{ uri: item.previewUrl }} contentFit="cover" style={{ width: side, height: side, borderRadius: RADIUS.sm, backgroundColor: surfaces.sunken }} />
      </Pressable>
    ),
    [onPick, side, surfaces.sunken],
  );
  return (
    <View style={{ flex: 1 }}>
      <View style={styles.search}>
        <Field placeholder="Search GIFs" value={query} onChangeText={setQuery} autoCorrect={false} returnKeyType="search" />
      </View>
      <FlatList
        data={gifs ?? []}
        numColumns={3}
        keyExtractor={(gif) => gif.id}
        renderItem={renderItem}
        keyboardShouldPersistTaps="handled"
        columnWrapperStyle={{ gap: GAP }}
        contentContainerStyle={{ gap: GAP, paddingHorizontal: SPACE.md, paddingBottom: SPACE.lg }}
        ListEmptyComponent={error ? <EmptyState text={error} /> : gifs ? <EmptyState text="No GIFs" /> : <Loading />}
        ListFooterComponent={
          gifs?.length ? (
            <T variant="caption" style={{ textAlign: 'center', paddingTop: SPACE.sm }}>
              Powered by GIPHY
            </T>
          ) : null
        }
      />
    </View>
  );
}

const styles = StyleSheet.create({ search: { paddingHorizontal: GUTTER, paddingVertical: SPACE.sm } });

/** Photos and GIFs of one message: a neat block, blurred until each file is decrypted. */
import { Image } from 'expo-image';
import { RotateCw } from 'lucide-react-native';
import { memo } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';

import { T } from '../../../components/ui';
import { useMediaUri } from '../../../lib/social';
import type { ChatMedia } from '../../../lib/social';
import { useTheme } from '../../../lib/theme';
import { mediaGrid } from '../geometry';
import type { Tile } from '../geometry';

export const MediaGrid = memo(function MediaGrid({
  media,
  width,
  onOpen,
  onLongPress,
}: {
  media: ChatMedia[];
  width: number;
  onOpen: (index: number) => void;
  onLongPress: () => void;
}) {
  const [first] = media;
  const grid = mediaGrid(media.length, width, first.width && first.height ? first.width / first.height : 1);
  return (
    <View style={{ width: grid.width, height: grid.height }}>
      {grid.tiles.map((tile, index) => (
        <Picture
          // By place: a sent picture changes its id and must not blink.
          key={index}
          media={media[index]}
          tile={tile}
          label={`${media[index].kind === 'gif' ? 'GIF' : 'Photo'}${media.length > 1 ? ` ${index + 1} of ${media.length}` : ''}`}
          more={index === 3 ? grid.more : 0}
          onPress={() => onOpen(index)}
          onLongPress={onLongPress}
        />
      ))}
    </View>
  );
});

const Picture = memo(function Picture({
  media,
  tile,
  label,
  more,
  onPress,
  onLongPress,
}: {
  media: ChatMedia;
  tile: Tile;
  label: string;
  more: number;
  onPress: () => void;
  onLongPress: () => void;
}) {
  const { surfaces } = useTheme();
  const { uri, failed, retry } = useMediaUri(media);
  return (
    <Pressable
      accessibilityRole="imagebutton"
      accessibilityLabel={failed ? `${label}, didn’t load, tap to try again` : label}
      onPress={failed ? retry : onPress}
      onLongPress={onLongPress}
      delayLongPress={280}
      style={[styles.tile, { ...tile, backgroundColor: surfaces.sunken }]}
    >
      <Image
        source={uri ? { uri } : null}
        placeholder={media.blur ? { uri: media.blur } : null}
        placeholderContentFit="cover"
        cachePolicy="memory"
        contentFit="cover"
        transition={uri ? 0 : 160}
        accessible={false}
        style={StyleSheet.absoluteFill}
      />
      {failed ? (
        <View style={styles.shade}>
          <RotateCw size={22} color="#FFFFFF" />
        </View>
      ) : more ? (
        <View style={styles.shade}>
          <T variant="heading" color="#FFFFFF">{`+${more}`}</T>
        </View>
      ) : null}
    </Pressable>
  );
}, (a, b) => a.media === b.media && a.label === b.label && a.more === b.more && a.tile.width === b.tile.width && a.tile.height === b.tile.height && a.tile.left === b.tile.left && a.tile.top === b.tile.top);

const styles = StyleSheet.create({
  tile: { position: 'absolute', overflow: 'hidden' },
  shade: { ...StyleSheet.absoluteFillObject, alignItems: 'center', justifyContent: 'center', backgroundColor: 'rgba(0,0,0,0.45)' },
});

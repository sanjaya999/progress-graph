/** Photos and GIFs full screen: swipe between them, pinch or double tap to zoom, pull down to close. */
import { Image } from 'expo-image';
import * as Sharing from 'expo-sharing';
import { Share, X } from 'lucide-react-native';
import { memo, useRef, useState, useSyncExternalStore } from 'react';
import { Animated, Modal, PanResponder, Share as SystemShare, StyleSheet, useWindowDimensions, View } from 'react-native';
import type { GestureResponderEvent } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { IconButton, T } from '../../../components/ui';
import { errorMessage } from '../../../lib/api';
import { toast } from '../../../lib/haptics';
import { useMediaUri } from '../../../lib/social';
import type { ChatMedia } from '../../../lib/social';
import { SPACE } from '../../../lib/tokens';
import { SNAP } from '../kit';
import { fitted, pinch, REST, settle } from './zoom';
import type { Zoom } from './zoom';

export interface Viewing {
  media: ChatMedia[];
  index: number;
  /** "Asha, 9:04 PM" */
  title: string;
}

const DOUBLE_TAP_MS = 280;
const DOUBLE_TAP_SCALE = 2.5;
const PULL_TO_CLOSE = 110;

export function MediaViewer({ viewing, onClose }: { viewing: Viewing | null; onClose: () => void }) {
  return (
    <Modal visible={viewing !== null} transparent animationType="fade" statusBarTranslucent onRequestClose={onClose}>
      {viewing ? <Viewer key={viewing.media[viewing.index]?.id} viewing={viewing} onClose={onClose} /> : null}
    </Modal>
  );
}

/** Which picture is in the middle. Outside React, so turning a page redraws no moving view. */
class Pages {
  private listeners = new Set<() => void>();
  constructor(public index: number) {}
  subscribe = (listener: () => void) => {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  };
  go(index: number) {
    this.index = index;
    for (const listener of this.listeners) listener();
  }
}

interface Moving {
  x: Animated.Value;
  y: Animated.Value;
  scale: Animated.Value;
}

type Mode = 'idle' | 'page' | 'pull' | 'pan' | 'pinch';

function Viewer({ viewing: { media, index: first, title }, onClose }: { viewing: Viewing; onClose: () => void }) {
  const screen = useWindowDimensions();
  const insets = useSafeAreaInsets();
  const [pages] = useState(() => new Pages(first));
  const [strip] = useState(() => new Animated.Value(-first * screen.width));
  const [shade] = useState(() => new Animated.Value(1));
  const [moving] = useState<Moving[]>(() => media.map(() => ({ x: new Animated.Value(0), y: new Animated.Value(0), scale: new Animated.Value(1) })));
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;
  const screenRef = useRef(screen);
  screenRef.current = screen;

  const [responder] = useState(() => {
    let zoom: Zoom = REST;
    let mode: Mode = 'idle';
    /** Where the fingers and the picture were when the current gesture began. */
    let from = { x: 0, y: 0, distance: 1, zoom: REST };
    let lastTap = 0;
    let velocity = { x: 0, y: 0 };

    const place = (next: Zoom) => {
      zoom = next;
      const values = moving[pages.index];
      values.x.setValue(next.x);
      values.y.setValue(next.y);
      values.scale.setValue(next.scale);
    };
    const glide = (next: Zoom) => {
      zoom = next;
      const values = moving[pages.index];
      Animated.parallel([
        Animated.spring(values.x, { ...SNAP, toValue: next.x }),
        Animated.spring(values.y, { ...SNAP, toValue: next.y }),
        Animated.spring(values.scale, { ...SNAP, toValue: next.scale }),
      ]).start();
    };
    /** The fingers relative to the middle of the screen. */
    const fingers = (event: GestureResponderEvent) => {
      const { width, height } = screenRef.current;
      const { touches, pageX, pageY } = event.nativeEvent;
      const [a, b] = touches;
      if (!a) return { x: pageX - width / 2, y: pageY - height / 2, distance: 1, count: 1 };
      if (!b) return { x: a.pageX - width / 2, y: a.pageY - height / 2, distance: 1, count: 1 };
      return {
        x: (a.pageX + b.pageX) / 2 - width / 2,
        y: (a.pageY + b.pageY) / 2 - height / 2,
        distance: Math.max(1, Math.hypot(a.pageX - b.pageX, a.pageY - b.pageY)),
        count: 2,
      };
    };
    const begin = (event: GestureResponderEvent, next: Mode) => {
      const { x, y, distance } = fingers(event);
      from = { x, y, distance, zoom };
      mode = next;
    };
    const turn = (step: number) => {
      const index = Math.min(media.length - 1, Math.max(0, pages.index + step));
      if (index !== pages.index) {
        zoom = REST;
        pages.go(index);
      }
      Animated.spring(strip, { ...SNAP, toValue: -index * screenRef.current.width }).start();
    };
    const tap = (event: GestureResponderEvent) => {
      const now = Date.now();
      if (now - lastTap > DOUBLE_TAP_MS) {
        lastTap = now;
        return;
      }
      lastTap = 0;
      const at = fingers(event);
      glide(zoom.scale > 1 ? REST : settle(pinch(zoom, DOUBLE_TAP_SCALE, at, at), sizeOf(media[pages.index], screenRef.current), screenRef.current));
    };
    const end = (event: GestureResponderEvent, cancelled: boolean) => {
      const { width } = screenRef.current;
      const dx = fingers(event).x - from.x;
      const dy = fingers(event).y - from.y;
      if (mode === 'pinch' || mode === 'pan') glide(settle(zoom, sizeOf(media[pages.index], screenRef.current), screenRef.current));
      else if (mode === 'page') turn(!cancelled && (Math.abs(dx) > width / 4 || Math.abs(velocity.x) > 0.4) ? -Math.sign(dx) : 0);
      else if (mode === 'pull') {
        if (!cancelled && (dy > PULL_TO_CLOSE || velocity.y > 1)) onCloseRef.current();
        else {
          glide(REST);
          Animated.spring(shade, { ...SNAP, toValue: 1 }).start();
        }
      } else if (!cancelled) tap(event);
      mode = 'idle';
    };
    return PanResponder.create({
      onStartShouldSetPanResponder: () => true,
      onMoveShouldSetPanResponder: () => true,
      onPanResponderTerminationRequest: () => false,
      onPanResponderGrant: (event) => begin(event, 'idle'),
      onPanResponderMove: (event, { vx, vy }) => {
        velocity = { x: vx, y: vy };
        const now = fingers(event);
        if (now.count === 2 && mode !== 'pinch') {
          // A second finger takes over from a page turn or a pull.
          if (mode === 'page') turn(0);
          if (mode === 'pull') shade.setValue(1);
          begin(event, 'pinch');
          return;
        }
        if (now.count === 1 && mode === 'pinch') {
          begin(event, 'pan');
          return;
        }
        const dx = now.x - from.x;
        const dy = now.y - from.y;
        if (mode === 'idle') {
          if (Math.hypot(dx, dy) < 6) return;
          mode = zoom.scale > 1.01 ? 'pan' : Math.abs(dx) > Math.abs(dy) ? 'page' : 'pull';
        }
        if (mode === 'pinch') place(pinch(from.zoom, now.distance / from.distance, from, now));
        else if (mode === 'pan') place({ ...zoom, x: from.zoom.x + dx, y: from.zoom.y + dy });
        else if (mode === 'page') {
          const isEnd = (dx > 0 && pages.index === 0) || (dx < 0 && pages.index === media.length - 1);
          strip.setValue(-pages.index * screenRef.current.width + (isEnd ? dx / 3 : dx));
        } else {
          const pulled = Math.max(0, dy);
          place({ x: dx / 2, y: pulled, scale: Math.max(0.75, 1 - pulled / 1400) });
          shade.setValue(Math.max(0.25, 1 - pulled / 420));
        }
      },
      onPanResponderRelease: (event) => end(event, false),
      onPanResponderTerminate: (event) => end(event, true),
    });
  });

  return (
    <View style={StyleSheet.absoluteFill} accessibilityViewIsModal>
      <Animated.View style={[StyleSheet.absoluteFill, { backgroundColor: '#000000', opacity: shade }]} />
      <View style={StyleSheet.absoluteFill} {...responder.panHandlers}>
        <Strip media={media} pages={pages} strip={strip} moving={moving} width={screen.width} height={screen.height} />
      </View>
      <View pointerEvents="box-none" style={[styles.bar, { paddingTop: insets.top + SPACE.sm }]}>
        <IconButton icon={X} label="Close" plain size={44} color="#FFFFFF" onPress={onClose} />
        <Caption title={title} media={media} pages={pages} />
        <ShareButton media={media} pages={pages} />
      </View>
    </View>
  );
}

const aspectOf = ({ width, height }: ChatMedia) => (width && height ? width / height : 1);
const sizeOf = (media: ChatMedia, screen: { width: number; height: number }) => fitted(aspectOf(media), screen);

/** Drawn once: a view the native side moves must not redraw. */
const Strip = memo(function Strip({
  media,
  pages,
  strip,
  moving,
  width,
  height,
}: {
  media: ChatMedia[];
  pages: Pages;
  strip: Animated.Value;
  moving: Moving[];
  width: number;
  height: number;
}) {
  return (
    <Animated.View style={{ width: width * media.length, height, flexDirection: 'row', transform: [{ translateX: strip }] }}>
      {media.map((item, index) => {
        const { x, y, scale } = moving[index];
        return (
          <Animated.View key={item.id} style={{ width, height, transform: [{ translateX: x }, { translateY: y }, { scale }] }}>
            <Picture media={item} index={index} count={media.length} pages={pages} />
          </Animated.View>
        );
      })}
    </Animated.View>
  );
});

function Picture({ media, index, count, pages }: { media: ChatMedia; index: number; count: number; pages: Pages }) {
  const isNear = useSyncExternalStore(pages.subscribe, () => Math.abs(pages.index - index) <= 1);
  return isNear ? <NearPicture media={media} label={count > 1 ? `Picture ${index + 1} of ${count}` : 'Picture'} /> : null;
}

function NearPicture({ media, label }: { media: ChatMedia; label: string }) {
  const { uri, failed } = useMediaUri(media);
  const [isBroken, setBroken] = useState(false);
  return (
    <>
      <Image
        source={uri ? { uri } : null}
        placeholder={media.blur ? { uri: media.blur } : null}
        placeholderContentFit="contain"
        cachePolicy={media.link ? 'memory-disk' : 'memory'}
        contentFit="contain"
        onError={() => setBroken(true)}
        accessible
        accessibilityLabel={label}
        style={StyleSheet.absoluteFill}
      />
      {failed || isBroken ? (
        <View style={[StyleSheet.absoluteFill, styles.center]}>
          <T color="#FFFFFF">Didn’t load</T>
        </View>
      ) : null}
    </>
  );
}

const useIndex = (pages: Pages) => useSyncExternalStore(pages.subscribe, () => pages.index);

function Caption({ title, media, pages }: { title: string; media: ChatMedia[]; pages: Pages }) {
  const index = useIndex(pages);
  return (
    <View style={styles.caption}>
      <T variant="label" color="#FFFFFF" numberOfLines={1}>
        {title}
      </T>
      {media.length > 1 ? <T variant="caption" color="#FFFFFFB3">{`${index + 1} of ${media.length}`}</T> : null}
    </View>
  );
}

function ShareButton({ media, pages }: { media: ChatMedia[]; pages: Pages }) {
  const item = media[useIndex(pages)];
  const { uri } = useMediaUri(item);
  const label = item.kind === 'gif' ? 'Share GIF' : 'Share photo';
  if (!uri) return <View style={styles.gap} />;
  const share = () =>
    (item.link ? SystemShare.share({ message: item.link }) : Sharing.shareAsync(uri, { mimeType: item.mime })).catch((error: unknown) => toast(errorMessage(error), { alert: true }));
  return <IconButton icon={Share} label={label} plain size={44} color="#FFFFFF" onPress={() => void share()} />;
}

const styles = StyleSheet.create({
  bar: { position: 'absolute', top: 0, left: 0, right: 0, flexDirection: 'row', alignItems: 'center', gap: SPACE.sm, paddingHorizontal: SPACE.sm, paddingBottom: SPACE.sm },
  caption: { flex: 1 },
  center: { alignItems: 'center', justifyContent: 'center' },
  gap: { width: 44, height: 44 },
});

/** People in a call: their picture, or their face with a ring while they speak. */
import type { CallPeer, SocialPerson } from '@progress-graph/core';
import { MicOff } from 'lucide-react-native';
import { memo, useEffect, useRef } from 'react';
import { Animated, PanResponder, StyleSheet, View } from 'react-native';

import { T } from '../../components/ui';
import { RADIUS, SPACE } from '../../lib/tokens';
import { Face } from '../social/Face';
import { CALL } from './look';
import { streamUrl, videoView } from './platform';

export type Person = Pick<SocialPerson, 'name' | 'avatarUrl'>;

/** Whole unless it may be cut: a laptop's wide picture that fills a tall phone shows only its middle quarter. */
export function Picture({ url, mirror = false, front = false, cut = false }: { url: string; mirror?: boolean; front?: boolean; cut?: boolean }) {
  const VideoView = videoView();
  return <VideoView streamURL={url} objectFit={cut ? 'cover' : 'contain'} mirror={mirror} zOrder={front ? 1 : 0} style={StyleSheet.absoluteFill} />;
}

export function SpeakingFace({ person, size, speaking }: { person: Person; size: number; speaking: boolean }) {
  return (
    <View style={{ borderWidth: 4, padding: 4, borderRadius: RADIUS.pill, borderColor: speaking ? CALL.speaking : 'transparent' }}>
      <Face person={person} size={size} />
    </View>
  );
}

const sentence = (person: Person, peer: CallPeer) =>
  [person.name, peer.audio ? (peer.speaking ? 'speaking' : null) : 'muted', peer.trust === 'changed' ? 'security code changed' : peer.link === 'connected' ? null : peer.link].filter(Boolean).join(', ');

const detailOf = (peer: CallPeer) => (peer.trust === 'changed' ? 'Security code changed' : peer.link === 'connected' ? null : 'Connecting');

/** Fills whatever holds it. */
export const PeerTile = memo(function PeerTile({ peer, person, faceSize, named }: { peer: CallPeer; person: Person; faceSize: number; named: boolean }) {
  const url = peer.video ? streamUrl(peer.stream) : undefined;
  return (
    <View accessible accessibilityLabel={sentence(person, peer)} style={[styles.tile, url && styles.behind]}>
      {url ? <Picture key={peer.videoTrackId} url={url} /> : <SpeakingFace person={person} size={faceSize} speaking={peer.speaking} />}
      {named ? <Name name={person.name} muted={!peer.audio} detail={detailOf(peer)} /> : null}
      {url && peer.speaking && named ? <View pointerEvents="none" style={[StyleSheet.absoluteFill, styles.ring]} /> : null}
    </View>
  );
});

export function OwnTile({ url, mirror, person, muted, faceSize }: { url?: string; mirror: boolean; person: Person; muted: boolean; faceSize: number }) {
  return (
    <View accessible accessibilityLabel={muted ? 'You, muted' : 'You'} style={[styles.tile, url && styles.behind]}>
      {url ? <Picture key={url} url={url} mirror={mirror} /> : <SpeakingFace person={person} size={faceSize} speaking={false} />}
      <Name name="You" muted={muted} detail={null} />
    </View>
  );
}

function Name({ name, muted, detail }: { name: string; muted: boolean; detail: string | null }) {
  return (
    <View style={styles.name} pointerEvents="none">
      {muted ? <MicOff size={13} color={CALL.ink} strokeWidth={2.2} /> : null}
      <T variant="caption" color={CALL.ink} numberOfLines={1} maxFontSizeMultiplier={1.3} style={{ flexShrink: 1 }}>
        {detail ? `${name} · ${detail}` : name}
      </T>
    </View>
  );
}

const SELF = { width: 104, height: 148 } as const;
/** Critically damped: it settles in its corner without a bounce. */
const SETTLE = { stiffness: 320, damping: 2 * Math.sqrt(320), mass: 1, useNativeDriver: true } as const;

/** This person's own picture. It can be dragged, and rests in the nearest corner. */
export function SelfPicture({ url, mirror, area }: { url: string; mirror: boolean; area: { width: number; height: number; top: number; bottom: number } }) {
  const place = useRef(new Animated.ValueXY()).current;
  /** Which corner, so it stays there when the space changes. */
  const corner = useRef({ right: true, bottom: false });
  const bounds = useRef(area);
  bounds.current = area;

  const target = () => {
    const { width, height, top, bottom } = bounds.current;
    return {
      x: corner.current.right ? width - SELF.width - SPACE.lg : SPACE.lg,
      y: corner.current.bottom ? height - SELF.height - bottom - SPACE.lg : top + SPACE.lg,
    };
  };

  const isPlaced = useRef(false);
  useEffect(() => {
    if (!isPlaced.current) place.setValue(target());
    else Animated.spring(place, { ...SETTLE, toValue: target() }).start();
    isPlaced.current = true;
  }, [area.width, area.height, area.top, area.bottom, place]);

  const pan = useRef(
    PanResponder.create({
      onMoveShouldSetPanResponder: (_, { dx, dy }) => Math.abs(dx) + Math.abs(dy) > 6,
      onPanResponderMove: (_, { dx, dy }) => {
        const from = target();
        place.setValue({ x: from.x + dx, y: from.y + dy });
      },
      onPanResponderEnd: (_, { dx, dy, vx, vy }) => {
        const from = target();
        const { width, height } = bounds.current;
        // Where the throw would carry it.
        corner.current = {
          right: from.x + dx + vx * 120 + SELF.width / 2 > width / 2,
          bottom: from.y + dy + vy * 120 + SELF.height / 2 > height / 2,
        };
        Animated.spring(place, { ...SETTLE, toValue: target() }).start();
      },
    }),
  ).current;

  return (
    <Animated.View
      {...pan.panHandlers}
      accessible
      accessibilityLabel="Your picture"
      style={[styles.self, SELF, { transform: place.getTranslateTransform() }]}
    >
      <Picture key={url} url={url} mirror={mirror} front cut />
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  tile: { flex: 1, alignItems: 'center', justifyContent: 'center', backgroundColor: CALL.tile, overflow: 'hidden' },
  /** The bars beside a picture of another shape. */
  behind: { backgroundColor: CALL.back },
  ring: { borderWidth: 3, borderColor: CALL.speaking },
  name: {
    position: 'absolute',
    left: SPACE.sm,
    bottom: SPACE.sm,
    maxWidth: '90%',
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACE.xs,
    paddingHorizontal: SPACE.sm,
    paddingVertical: 3,
    borderRadius: RADIUS.pill,
    backgroundColor: 'rgba(0,0,0,0.5)',
  },
  self: { position: 'absolute', left: 0, top: 0, backgroundColor: CALL.tile, overflow: 'hidden' },
});

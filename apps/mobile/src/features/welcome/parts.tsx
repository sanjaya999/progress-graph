/** What every page of the walkthrough is made of: the place of things on its board, what moves them, its type and its icons. */
import { createContext, useContext, useEffect, useMemo, useState } from 'react';
import type { ReactNode } from 'react';
import { Animated, Easing, StyleSheet } from 'react-native';
import type { TextProps, TextStyle, ViewProps } from 'react-native';
import Svg, { Path } from 'react-native-svg';

import { MaterialSymbol } from '../../components/MaterialSymbol';
import type { Motion } from '../../components/SlidingPill';
import { T } from '../../components/ui';
import { motionOff } from '../../lib/motion';
import type { Frame, Story } from '../../lib/welcome/line';
import type { WelcomeLook } from '../../lib/welcome/look';
import type { Edition, PageId } from '../../lib/welcome/record';
import type { Icon } from '../../lib/welcome/scenes';

// ---- What all of it shares ----

/** Everything that moves, moves by these. All of them run on the native driver. */
export interface Drive {
  /** The page in front, and the parts of a page while one is turned. */
  s: Motion;
  /** The same in dp of the world. */
  place: Motion;
  /** From 0 to 1 as the first page builds up. */
  intro: Animated.Value;
  /** 1 once the goal is ticked. */
  tick: Animated.Value;
  /** The water, from 0 to 1. */
  level: Animated.Value;
  /** 1 while the internet is on. */
  net: Animated.Value;
  /** 1 once Today takes over. */
  leaving: Animated.Value;
}

export interface Scene {
  frame: Frame;
  story: Story;
  look: WelcomeLook;
  drive: Drive;
  edition: Edition;
  /** The page a finger can touch. */
  front: PageId;
  /** Pages that are built: the ones beside the one in front are, so that none has to be while it turns in. */
  isBuilt: (page: PageId) => boolean;
  /** Nothing moves by itself out of sight, or with the phone's animations off. */
  isAwake: boolean;
}

const SceneContext = createContext<Scene | null>(null);
export const SceneProvider = SceneContext.Provider;
export function useScene(): Scene {
  const scene = useContext(SceneContext);
  if (!scene) throw new Error('useScene must be used inside Welcome');
  return scene;
}

// ---- Places ----

/** From places on the board to dp on a page. */
export function useBoard() {
  const { frame } = useScene();
  return useMemo(() => {
    const { k, pad, width, boardText } = frame;
    /** From the page's left edge; `24` counts from the edge of the phone instead. */
    const x = (place: number) => (place + pad) * k;
    return {
      k,
      x,
      /** A box whose outer edges keep their distance from the phone's. `isWhole` reaches from one to the other. */
      tile: (side: 'left' | 'right' | 'both', top: number, height: number) => {
        const half = (width - 2 * 16 * k - 4 * k) / 2;
        return {
          position: 'absolute',
          left: side === 'right' ? 16 * k + half + 4 * k : 16 * k,
          width: side === 'both' ? width - 2 * 16 * k : half,
          top: top * k,
          height: height * k,
        } as const;
      },
      at: (left: number, top: number, boxWidth?: number, height?: number) =>
        ({ position: 'absolute', left: x(left), top: top * k, ...(boxWidth === undefined ? null : { width: boxWidth * k }), ...(height === undefined ? null : { height: height * k }) }) as const,
      type: (size: number, line: number, weight: TextStyle['fontWeight'] = '500'): TextStyle => ({ fontSize: size * boardText, lineHeight: Math.round(line * boardText), fontWeight: weight }),
    };
  }, [frame]);
}

/** Corners that differ: top left, top right, bottom right, bottom left. */
export const corners = (topLeft: number, topRight: number, bottomRight: number, bottomLeft: number) => ({
  borderTopLeftRadius: topLeft, borderTopRightRadius: topRight, borderBottomRightRadius: bottomRight, borderBottomLeftRadius: bottomLeft,
});

// ---- Movement ----

/** Pairs of a place and a value: `[-1, 0, 0, 1]` is 0 a page before, and 1 once the page is in front. */
type Track = readonly number[];

export interface Moves {
  opacity?: Track;
  /** On the board, so the phone's scale counts for them too. */
  x?: Track;
  y?: Track;
  scale?: Track;
  scaleX?: Track;
  scaleY?: Track;
  /** In degrees. */
  turn?: Track;
}

export function follow(value: Motion, track: Track, at = 0, unit = 1): Motion {
  const pairs = Array.from({ length: track.length / 2 }, (_, index) => [track[2 * index] + at, track[2 * index + 1] * unit]);
  return value.interpolate({ inputRange: pairs.map(([place]) => place), outputRange: pairs.map(([, to]) => to), extrapolate: 'clamp' });
}
export function turning(value: Motion, track: Track, at = 0) {
  const pairs = Array.from({ length: track.length / 2 }, (_, index) => [track[2 * index] + at, track[2 * index + 1]]);
  return value.interpolate({ inputRange: pairs.map(([place]) => place), outputRange: pairs.map(([, to]) => `${to}deg`), extrapolate: 'clamp' });
}

function styleOf(value: Motion, { opacity, x, y, scale, scaleX, scaleY, turn }: Moves, at: number, k: number) {
  const transform = [
    ...(x ? [{ translateX: follow(value, x, at, k) }] : []),
    ...(y ? [{ translateY: follow(value, y, at, k) }] : []),
    ...(turn ? [{ rotate: turning(value, turn, at) }] : []),
    ...(scale ? [{ scale: follow(value, scale, at) }] : []),
    ...(scaleX ? [{ scaleX: follow(value, scaleX, at) }] : []),
    ...(scaleY ? [{ scaleY: follow(value, scaleY, at) }] : []),
  ];
  return { ...(opacity ? { opacity: follow(value, opacity, at) } : null), ...(transform.length ? { transform } : null) };
}

/**
 * A view that moves with the finger around `page`, or with `by`, one of the other values. `moves` never
 * change while it is shown.
 */
export function Moving({ page, by, moves, style, children, ...rest }: Omit<ViewProps, 'style'> & { page?: PageId; by?: Motion; moves: Moves; style?: object; children?: ReactNode }) {
  const { drive, story, frame } = useScene();
  const value = by ?? drive.s;
  const at = page ? story.pages.indexOf(page) : 0;
  const { k } = frame;
  const track = JSON.stringify(moves);
  const moving = useMemo(() => styleOf(value, JSON.parse(track) as Moves, at, k), [value, track, at, k]);
  return (
    <Animated.View {...rest} style={[style, moving]}>
      {children}
    </Animated.View>
  );
}

/** One page's own layer, as wide as the phone, which the finger moves as a whole. */
export function PageLayer({ page, children }: { page: PageId; children: ReactNode }) {
  const { story, frame, front, isBuilt, drive } = useScene();
  const at = story.pages.indexOf(page);
  const { width } = frame;
  const moving = useMemo(
    () => ({
      // What comes from further off than the phone's edge must not look in while another page is in front.
      opacity: follow(drive.s, [-1, 0, -0.995, 1, 0.995, 1, 1, 0], at),
      transform: [{ translateX: follow(drive.s, [-1, width, 1, -width], at) }],
    }),
    [drive.s, at, width],
  );
  if (at < 0 || !isBuilt(page)) return null;
  const isFront = front === page;
  return (
    <Animated.View
      pointerEvents={isFront ? 'box-none' : 'none'}
      importantForAccessibility={isFront ? 'auto' : 'no-hide-descendants'}
      accessibilityElementsHidden={!isFront}
      style={[styles.layer, { width, height: frame.height }, moving]}
    >
      {children}
    </Animated.View>
  );
}

/** Critically damped, `speed` a second: how the design times each thing. At once when animations are off. */
export function ease(value: Animated.Value, toValue: number, speed = 13, done?: () => void): void {
  if (motionOff()) {
    value.stopAnimation();
    value.setValue(toValue);
    done?.();
    return;
  }
  Animated.spring(value, { toValue, stiffness: speed * speed, damping: 2 * speed, mass: 1, useNativeDriver: true }).start(({ finished }) => finished && done?.());
}

/** Goes from 0 to 1 again and again while `isMoving`; otherwise it rests at 0. */
export function useLoop(duration: number, isMoving: boolean, easing: (value: number) => number = Easing.linear): Animated.Value {
  const [value] = useState(() => new Animated.Value(0));
  useEffect(() => {
    if (!isMoving || motionOff()) return;
    // A steady beat, which no spring has.
    // eslint-disable-next-line no-restricted-properties
    const loop = Animated.loop(Animated.timing(value, { toValue: 1, duration, easing, useNativeDriver: true }));
    loop.start();
    return () => {
      loop.stop();
      value.setValue(0);
    };
  }, [value, duration, isMoving, easing]);
  return value;
}

// ---- Type ----

/** Its size already holds the phone's text size, as far as its place has room for it. */
export function Say({ color, style, children, ...rest }: TextProps & { color?: string }) {
  const { look } = useScene();
  return (
    <T {...rest} allowFontScaling={false} color={color ?? look.ink} style={style}>
      {children}
    </T>
  );
}

// ---- Icons ----

const STROKES = {
  tick: 'M5 12.5l4.5 4.5L19 7.5',
  plus: 'M5 12h14M12 5v14',
  next: 'M5 12h14M13 6l6 6-6 6',
  lock: 'M7 11V8a5 5 0 0 1 10 0v3M6 11h12a1.5 1.5 0 0 1 1.5 1.5v6A1.5 1.5 0 0 1 18 20H6a1.5 1.5 0 0 1-1.5-1.5v-6A1.5 1.5 0 0 1 6 11z',
  video: 'M4 7h9a2 2 0 0 1 2 2v6a2 2 0 0 1-2 2H4a1.5 1.5 0 0 1-1.5-1.5v-7A1.5 1.5 0 0 1 4 7zM15 11l6-3.5v9L15 13',
  spark: 'M12 3.5c.7 4.7 3.8 7.8 8.5 8.5-4.7.7-7.8 3.8-8.5 8.5-.7-4.7-3.8-7.8-8.5-8.5 4.7-.7 7.8-3.8 8.5-8.5z',
  line: 'M3 17l6-6 4 4 8-9',
  list: 'M3.5 6.5l1.8 1.8L8.5 5M3.5 15.5l1.8 1.8L8.5 14M12.5 7H21M12.5 16H21',
  people: 'M9 11a3.5 3.5 0 1 0 0-7 3.5 3.5 0 0 0 0 7zM2.5 20c0-3.6 2.9-6 6.5-6s6.5 2.4 6.5 6M16 4.5a3.5 3.5 0 0 1 0 6.2M18 14.6c2.1.8 3.5 2.8 3.5 5.4',
} as const;

export function Stroke({ name, color, size = 24, width = 2 }: { name: keyof typeof STROKES; color: string; size?: number; width?: number }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
      <Path d={STROKES[name]} stroke={color} strokeWidth={width} strokeLinecap="round" strokeLinejoin="round" />
    </Svg>
  );
}

export function FactIcon({ name, color, size }: { name: Icon; color: string; size: number }) {
  switch (name) {
    case 'walk': return <MaterialSymbol filled name="directionsWalk" color={color} size={size} />;
    case 'vault': return <MaterialSymbol filled name="shieldLock" color={color} size={size} />;
    case 'phone': return <MaterialSymbol filled name="smartphone" color={color} size={size} />;
    case 'folder': return <MaterialSymbol filled name="folder" color={color} size={size} />;
    default: return <Stroke name={name} color={color} size={size} width={2.1} />;
  }
}

const styles = StyleSheet.create({
  layer: { position: 'absolute', left: 0, top: 0 },
});

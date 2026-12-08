/**
 * The reader's controls, one row at the bottom of the document. At rest it is
 * the zoom pill. Selecting text springs a Highlight circle out on its left and
 * Ask AI on its right. The left circle and the center pill trade places: tap
 * Highlight and the colors take the center while zoom folds into the circle,
 * tap Zoom and they trade back. Android's Copy bar stays over the selection.
 */
import { HIGHLIGHT_COLORS } from '@progress-graph/core';
import type { HighlightColor } from '@progress-graph/core';
import { BotMessageSquare, Highlighter, Minus, Plus, ZoomIn } from 'lucide-react-native';
import { useEffect, useState } from 'react';
import type { ReactNode } from 'react';
import { Animated, Pressable, StyleSheet, View } from 'react-native';
import type { ColorValue } from 'react-native';

import { T } from '../../components/ui';
import type { ViewerZoom, ZoomStep } from '../../lib/documentAsk';
import { haptics } from '../../lib/haptics';
import { useTheme } from '../../lib/theme';
import { HAIRLINE, RADIUS, SPACE } from '../../lib/tokens';

/** Critically damped (damping = 2√stiffness): every morph settles without overshoot, stepped on each display frame. */
const SPRING = { stiffness: 420, damping: 41, mass: 1 };

/** Height of the row, and the width of its circles. */
const CIRCLE = 44;
const GAP = SPACE.sm;
/** One button inside the center pill. */
const KEY = 40;
/** Four color keys, or zoom's −, level and +, with a hairline and a little air on each side: 170. */
const PILL = HIGHLIGHT_COLORS.length * KEY + 2 * (SPACE.xs + HAIRLINE);
/** How far a face slides as it trades places with its neighbor. */
const SLIDE = { circle: SPACE.lg, pill: SPACE.xxl };

/** The web viewer's highlight fills, so a dot shows the color the text gets. */
const FILL: Record<HighlightColor, string> = { yellow: '#facc15', green: '#4ade80', blue: '#60a5fa', pink: '#f472b6' };

type Tab = 'zoom' | 'highlight';

const to = (value: Animated.Value, from: number, end: number) => value.interpolate({ inputRange: [0, 1], outputRange: [from, end] });

/** An animated value that springs to `target` whenever it changes. */
function useSpring(target: number) {
  const [value] = useState(() => new Animated.Value(target));
  useEffect(() => {
    Animated.spring(value, { ...SPRING, toValue: target, useNativeDriver: true }).start();
  }, [value, target]);
  return value;
}

/**
 * Centers of the row's islands, from the screen's center, for widths left to
 * right. A missing island (width 0) waits behind its nearest neighbor, so it
 * springs out from there.
 */
function place(widths: readonly number[]) {
  const shown = widths.filter((width) => width > 0);
  let edge = -(shown.reduce((sum, width) => sum + width, 0) + GAP * Math.max(0, shown.length - 1)) / 2;
  const xs = widths.map((width) => {
    if (!width) return null;
    const x = edge + width / 2;
    edge += width + GAP;
    return x;
  });
  const nearest = (i: number) => [i - 1, i + 1, i - 2, i + 2].map((j) => xs[j]).find((x) => typeof x === 'number') ?? 0;
  return xs.map((x, i) => x ?? nearest(i));
}

/** One island of the row. It slides to `x` and swells in or shrinks away behind its neighbor with `on`. */
function Island({ on, x, width, fill, border, children }: {
  on: boolean;
  x: number;
  width: number;
  fill: ColorValue;
  border: ColorValue;
  children: ReactNode;
}) {
  const shown = useSpring(on ? 1 : 0);
  const shift = useSpring(x);
  return (
    <Animated.View
      pointerEvents={on ? 'box-none' : 'none'}
      accessibilityElementsHidden={!on}
      importantForAccessibility={on ? 'auto' : 'no-hide-descendants'}
      style={{
        position: 'absolute',
        width,
        height: CIRCLE,
        borderRadius: RADIUS.pill,
        borderWidth: HAIRLINE,
        borderColor: border,
        backgroundColor: fill,
        overflow: 'hidden',
        alignItems: 'center',
        justifyContent: 'center',
        opacity: shown,
        transform: [{ translateX: shift }, { scale: to(shown, 0.6, 1) }],
      }}
    >
      {children}
    </Animated.View>
  );
}

/** One of an island's two faces. It crossfades with a slide from `from` and a slight swell as `active` changes. */
function Face({ active, from, children }: { active: boolean; from: number; children: ReactNode }) {
  const shown = useSpring(active ? 1 : 0);
  return (
    <Animated.View
      pointerEvents={active ? 'box-none' : 'none'}
      accessibilityElementsHidden={!active}
      importantForAccessibility={active ? 'auto' : 'no-hide-descendants'}
      style={{
        ...StyleSheet.absoluteFillObject,
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'center',
        opacity: shown,
        transform: [{ translateX: to(shown, from, 0) }, { scale: to(shown, 0.8, 1) }],
      }}
    >
      {children}
    </Animated.View>
  );
}

function Key({ label, width = KEY, onPress, disabled, children }: {
  label: string;
  width?: number;
  onPress: () => void;
  disabled?: boolean;
  children: ReactNode;
}) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ disabled }}
      disabled={disabled}
      onPress={onPress}
      style={({ pressed }) => ({
        width,
        height: CIRCLE - 2 * HAIRLINE,
        alignItems: 'center',
        justifyContent: 'center',
        opacity: disabled ? 0.35 : 1,
        transform: [{ scale: pressed ? 0.92 : 1 }],
      })}
    >
      {children}
    </Pressable>
  );
}

function ZoomControls({ zoom, onZoom }: { zoom: ViewerZoom; onZoom: (step: ZoomStep) => void }) {
  const { colors } = useTheme();
  return (
    <>
      <Key label="Zoom out" disabled={!zoom.canZoomOut} onPress={() => onZoom('out')}>
        <Minus size={20} color={colors.ink} />
      </Key>
      <Key label={`Zoom ${zoom.percent}%. Reset zoom`} width={PILL - 2 * (SPACE.xs + HAIRLINE) - 2 * KEY} onPress={() => onZoom('reset')}>
        <T variant="strong">{`${zoom.percent}%`}</T>
      </Key>
      <Key label="Zoom in" disabled={!zoom.canZoomIn} onPress={() => onZoom('in')}>
        <Plus size={20} color={colors.ink} />
      </Key>
    </>
  );
}

export function ReaderIsland({ visible, selected, canHighlight, zoom, bottom, onAsk, onHighlight, onZoom }: {
  /** False while the document loads, fails, or sits under the chat. */
  visible: boolean;
  /** Whether text is selected in the viewer. */
  selected: boolean;
  canHighlight: boolean;
  /** `null` when the document can't zoom. */
  zoom: ViewerZoom | null;
  bottom: number;
  onAsk: () => void;
  onHighlight: (color: HighlightColor) => void;
  onZoom: (step: ZoomStep) => void;
}) {
  const { colors, surfaces } = useTheme();
  /** The tab the reader moved into the center for this selection. */
  const [pick, setPick] = useState<Tab | null>(null);
  useEffect(() => {
    if (!selected) setPick(null);
  }, [selected]);

  const available = (tab: Tab) => (tab === 'zoom' ? zoom !== null : selected && canHighlight);
  const center: Tab | null = selected && pick && available(pick) ? pick : zoom ? 'zoom' : null;
  const other: Tab = center === 'highlight' ? 'zoom' : 'highlight';
  const left: Tab | null = selected && available(other) ? other : null;
  const present = visible && (selected || zoom !== null);
  const [leftX, centerX, askX] = place([left ? CIRCLE : 0, center ? PILL : 0, selected ? CIRCLE : 0]);

  const shown = useSpring(present ? 1 : 0);
  const island = { fill: surfaces.sheet, border: colors.strong };

  return (
    <Animated.View
      pointerEvents={present ? 'box-none' : 'none'}
      accessibilityElementsHidden={!present}
      importantForAccessibility={present ? 'auto' : 'no-hide-descendants'}
      style={{
        position: 'absolute',
        left: 0,
        right: 0,
        bottom,
        height: CIRCLE,
        alignItems: 'center',
        justifyContent: 'center',
        opacity: shown,
        transform: [{ translateY: to(shown, SPACE.xxl, 0) }],
      }}
    >
      <Island on={left !== null} x={leftX} width={CIRCLE} {...island}>
        <Key
          label={left === 'zoom' ? 'Zoom' : 'Highlight colors'}
          width={CIRCLE - 2 * HAIRLINE}
          onPress={() => {
            if (!left) return;
            haptics.select();
            setPick(left);
          }}
        >
          <Face active={left !== 'zoom'} from={SLIDE.circle}>
            <Highlighter size={20} color={colors.ink} />
          </Face>
          <Face active={left === 'zoom'} from={SLIDE.circle}>
            <ZoomIn size={20} color={colors.ink} />
          </Face>
        </Key>
      </Island>

      <Island on={center !== null} x={centerX} width={PILL} {...island}>
        <Face active={center === 'zoom'} from={-SLIDE.pill}>
          {zoom ? <ZoomControls zoom={zoom} onZoom={onZoom} /> : null}
        </Face>
        <Face active={center !== 'zoom'} from={-SLIDE.pill}>
          {HIGHLIGHT_COLORS.map((color) => (
            <Key key={color} label={`Highlight in ${color}`} onPress={() => onHighlight(color)}>
              <View
                style={{
                  width: SPACE.xxl,
                  height: SPACE.xxl,
                  borderRadius: RADIUS.pill,
                  backgroundColor: FILL[color],
                  borderWidth: HAIRLINE,
                  borderColor: colors.strong,
                }}
              />
            </Key>
          ))}
        </Face>
      </Island>

      <Island on={selected} x={askX} width={CIRCLE} fill={surfaces.primary} border={surfaces.primary}>
        <Key label="Ask AI about selection" width={CIRCLE - 2 * HAIRLINE} onPress={onAsk}>
          <BotMessageSquare size={20} color={colors.onPrimary} />
        </Key>
      </Island>
    </Animated.View>
  );
}

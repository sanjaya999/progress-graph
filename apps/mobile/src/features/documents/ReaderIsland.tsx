/**
 * The reader's controls, at the bottom of the document. At rest it is the zoom
 * pill. Selecting text folds zoom into an icon circle beside Ask AI and
 * Highlight, and the highlight colors rise in a second island below; the Zoom
 * and Highlight circles switch that island between colors and zoom. Android's
 * Copy bar stays over the selection, clear of all of it.
 */
import { HIGHLIGHT_COLORS } from '@progress-graph/core';
import type { HighlightColor } from '@progress-graph/core';
import { BotMessageSquare, Highlighter, Minus, Plus, ZoomIn } from 'lucide-react-native';
import type { LucideIcon } from 'lucide-react-native';
import { useEffect, useState } from 'react';
import type { ReactNode } from 'react';
import { Animated, Pressable, View } from 'react-native';
import type { ColorValue } from 'react-native';

import { T } from '../../components/ui';
import type { ViewerZoom, ZoomStep } from '../../lib/documentAsk';
import { haptics } from '../../lib/haptics';
import { useTheme } from '../../lib/theme';
import { HAIRLINE, RADIUS, SPACE } from '../../lib/tokens';

/** Critically damped (damping = 2√stiffness): every morph settles without overshoot, stepped on each display frame. */
const SPRING = { stiffness: 420, damping: 41, mass: 1 };

const CIRCLE = 44;
const INSET = SPACE.xs;
const ISLAND = CIRCLE + 2 * (INSET + HAIRLINE);
/** How far the circles rise to make room for the island below them. */
const LIFT = ISLAND + SPACE.sm;
const SUB_WIDTH = HIGHLIGHT_COLORS.length * CIRCLE + (HIGHLIGHT_COLORS.length + 1) * INSET + 2 * HAIRLINE;

/** The web viewer's highlight fills, so a dot shows the color the text gets. */
const FILL: Record<HighlightColor, string> = { yellow: '#facc15', green: '#4ade80', blue: '#60a5fa', pink: '#f472b6' };

type Tab = 'highlight' | 'zoom';

/** An animated value that springs to `target` whenever it changes. */
function useSpring(target: number) {
  const [value] = useState(() => new Animated.Value(target));
  useEffect(() => {
    Animated.spring(value, { ...SPRING, toValue: target, useNativeDriver: true }).start();
  }, [value, target]);
  return value;
}

function Circle({ label, onPress, disabled, selected, fill, children }: {
  label: string;
  onPress: () => void;
  disabled?: boolean;
  selected?: boolean;
  fill?: ColorValue;
  children: ReactNode;
}) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ disabled, selected }}
      disabled={disabled}
      onPress={onPress}
      style={({ pressed }) => ({
        width: CIRCLE,
        height: CIRCLE,
        borderRadius: RADIUS.pill,
        alignItems: 'center',
        justifyContent: 'center',
        backgroundColor: fill,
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
    <View style={{ flexDirection: 'row', alignItems: 'center' }}>
      <Circle label="Zoom out" disabled={!zoom.canZoomOut} onPress={() => onZoom('out')}>
        <Minus size={20} color={colors.ink} />
      </Circle>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={`Zoom ${zoom.percent}%. Reset zoom`}
        onPress={() => onZoom('reset')}
        style={({ pressed }) => ({
          minWidth: 64,
          height: CIRCLE,
          alignItems: 'center',
          justifyContent: 'center',
          transform: [{ scale: pressed ? 0.94 : 1 }],
        })}
      >
        <T variant="strong">{`${zoom.percent}%`}</T>
      </Pressable>
      <Circle label="Zoom in" disabled={!zoom.canZoomIn} onPress={() => onZoom('in')}>
        <Plus size={20} color={colors.ink} />
      </Circle>
    </View>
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
  const [tab, setTab] = useState<Tab | null>(null);
  // Each new selection opens on its colors.
  useEffect(() => {
    if (selected) setTab(canHighlight ? 'highlight' : null);
  }, [selected, canHighlight]);

  const circles: { tab: Tab | null; icon: LucideIcon; label: string }[] = [
    { tab: null, icon: BotMessageSquare, label: 'Ask AI about selection' },
    ...(canHighlight ? [{ tab: 'highlight' as const, icon: Highlighter, label: 'Highlight colors' }] : []),
    ...(zoom ? [{ tab: 'zoom' as const, icon: ZoomIn, label: 'Zoom' }] : []),
  ];
  const open = selected ? circles.find((circle) => circle.tab !== null && circle.tab === tab)?.tab ?? null : null;
  const present = visible && (selected || zoom !== null);

  const shown = useSpring(present ? 1 : 0);
  const folded = useSpring(selected ? 1 : 0);
  const below = useSpring(open ? 1 : 0);
  const panel = useSpring(open === 'zoom' ? 1 : 0);
  const slot = circles.findIndex((circle) => circle.tab !== null && circle.tab === open);
  const marker = useSpring(Math.max(0, slot) * (CIRCLE + INSET));

  const switchTo = (next: Tab) => {
    haptics.select();
    setTab((current) => (current === next ? null : next));
  };
  const island = {
    height: ISLAND,
    padding: INSET,
    gap: INSET,
    flexDirection: 'row' as const,
    alignItems: 'center' as const,
    borderRadius: RADIUS.pill,
    borderWidth: HAIRLINE,
    borderColor: colors.strong,
    backgroundColor: surfaces.raised,
  };
  const to = (value: Animated.Value, from: number, end: number) => value.interpolate({ inputRange: [0, 1], outputRange: [from, end] });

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
        height: ISLAND + LIFT,
        alignItems: 'center',
        opacity: shown,
        transform: [{ translateY: to(shown, SPACE.xxl, 0) }],
      }}
    >
      <Animated.View
        pointerEvents={open ? 'box-none' : 'none'}
        importantForAccessibility={open ? 'auto' : 'no-hide-descendants'}
        style={[
          island,
          {
            position: 'absolute',
            bottom: 0,
            width: SUB_WIDTH,
            opacity: below,
            transform: [
              { translateY: to(below, -SPACE.lg, 0) },
              { scale: to(below, 0.9, 1) },
            ],
          },
        ]}
      >
        <Animated.View
          pointerEvents={open === 'highlight' ? 'box-none' : 'none'}
          importantForAccessibility={open === 'highlight' ? 'auto' : 'no-hide-descendants'}
          style={{
            position: 'absolute',
            top: INSET,
            left: INSET,
            right: INSET,
            flexDirection: 'row',
            justifyContent: 'center',
            gap: INSET,
            opacity: to(panel, 1, 0),
            transform: [{ translateX: to(panel, 0, -SPACE.xxl) }],
          }}
        >
          {HIGHLIGHT_COLORS.map((color) => (
            <Circle key={color} label={`Highlight in ${color}`} onPress={() => onHighlight(color)}>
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
            </Circle>
          ))}
        </Animated.View>
        <Animated.View
          pointerEvents={open === 'zoom' ? 'box-none' : 'none'}
          importantForAccessibility={open === 'zoom' ? 'auto' : 'no-hide-descendants'}
          style={{
            position: 'absolute',
            top: INSET,
            left: INSET,
            right: INSET,
            alignItems: 'center',
            opacity: panel,
            transform: [{ translateX: to(panel, SPACE.xxl, 0) }],
          }}
        >
          {zoom ? <ZoomControls zoom={zoom} onZoom={onZoom} /> : null}
        </Animated.View>
      </Animated.View>

      <Animated.View
        pointerEvents="box-none"
        style={{
          position: 'absolute',
          left: 0,
          right: 0,
          bottom: 0,
          height: ISLAND,
          alignItems: 'center',
          justifyContent: 'center',
          transform: [{ translateY: to(below, 0, -LIFT) }],
        }}
      >
        {zoom ? (
          <Animated.View
            pointerEvents={selected ? 'none' : 'auto'}
            importantForAccessibility={selected ? 'no-hide-descendants' : 'auto'}
            style={[island, { position: 'absolute', opacity: to(folded, 1, 0), transform: [{ scale: to(folded, 1, 0.8) }] }]}
          >
            <ZoomControls zoom={zoom} onZoom={onZoom} />
          </Animated.View>
        ) : null}
        <Animated.View
          pointerEvents={selected ? 'auto' : 'none'}
          importantForAccessibility={selected ? 'auto' : 'no-hide-descendants'}
          style={[island, { position: 'absolute', opacity: folded, transform: [{ scale: to(folded, 0.8, 1) }] }]}
        >
          <Animated.View
            style={{
              position: 'absolute',
              top: INSET,
              left: INSET,
              width: CIRCLE,
              height: CIRCLE,
              borderRadius: RADIUS.pill,
              backgroundColor: surfaces.sunken,
              opacity: below,
              transform: [{ translateX: marker }],
            }}
          />
          {circles.map(({ tab: target, icon: Icon, label }) =>
            target === null ? (
              <Circle key={label} label={label} fill={surfaces.primary} onPress={onAsk}>
                <Icon size={20} color={colors.onPrimary} />
              </Circle>
            ) : (
              <Circle key={label} label={label} selected={open === target} onPress={() => switchTo(target)}>
                <Icon size={20} color={colors.ink} />
              </Circle>
            ),
          )}
        </Animated.View>
      </Animated.View>
    </Animated.View>
  );
}

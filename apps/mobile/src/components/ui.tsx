/** Shared primitives: flat hairline layout, Uber primary buttons, flat pills. Sizes come from tokens.ts. */
import type { LucideIcon } from 'lucide-react-native';
import { ChevronRight, X } from 'lucide-react-native';
import { memo, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import {
  Animated,
  Image,
  KeyboardAvoidingView,
  Modal,
  PanResponder,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
  useWindowDimensions,
} from 'react-native';
import type { ColorValue, LayoutChangeEvent, StyleProp, TextInputProps, TextProps, TextStyle, ViewStyle } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import {
  DRAWER_CLOSE_SPRING,
  DRAWER_OPEN_SPRING,
  shouldClaimDrawerDrag,
  shouldDismissDrag,
  stepDrawer,
} from '../lib/drawer';
import type { DrawerPhase } from '../lib/drawer';
import { haptics } from '../lib/haptics';
import { useTheme } from '../lib/theme';
import { CONTROL, GUTTER, HAIRLINE, RADIUS, SPACE } from '../lib/tokens';
import { LoadingIndicator } from './LoadingIndicator';

/** app/profile.tsx still imports GUTTER from here; everything else imports it from tokens.ts. */
export { GUTTER };

type Variant = 'hero' | 'title' | 'heading' | 'body' | 'strong' | 'label' | 'caption';

const TYPE: Record<Variant, TextStyle> = {
  hero: { fontSize: 48, lineHeight: 56, fontWeight: '700', letterSpacing: -1.4 },
  title: { fontSize: 30, lineHeight: 36, fontWeight: '700', letterSpacing: -0.6 },
  heading: { fontSize: 21, lineHeight: 27, fontWeight: '700', letterSpacing: -0.3 },
  body: { fontSize: 15, lineHeight: 21 },
  strong: { fontSize: 15, lineHeight: 21, fontWeight: '600' },
  label: { fontSize: 13, lineHeight: 18, fontWeight: '500' },
  caption: { fontSize: 12, lineHeight: 16 },
};

export function T({
  variant = 'body',
  muted,
  color,
  style,
  ...rest
}: TextProps & { variant?: Variant; muted?: boolean; color?: string }) {
  const { colors } = useTheme();
  const secondary = muted ?? (variant === 'label' || variant === 'caption');
  return (
    <Text
      {...rest}
      style={[
        TYPE[variant],
        { color: color ?? (secondary ? colors.ink2 : colors.ink), fontVariant: ['tabular-nums'] },
        style,
      ]}
    />
  );
}

export function Divider({ inset = 0 }: { inset?: number }) {
  const { colors } = useTheme();
  return <View style={{ height: HAIRLINE, backgroundColor: colors.hairline, marginLeft: inset }} />;
}

export function Row({ children, style }: { children: ReactNode; style?: StyleProp<ViewStyle> }) {
  return <View style={[styles.row, style]}>{children}</View>;
}

export function Section({
  title,
  action,
  children,
}: {
  title: string;
  action?: ReactNode;
  children: ReactNode;
}) {
  return (
    <View style={{ paddingTop: SPACE.xxl }}>
      <Row style={{ justifyContent: 'space-between', gap: SPACE.md, paddingHorizontal: GUTTER, marginBottom: SPACE.md }}>
        {/* One line, so a changing action beside it never wraps the title and moves the section. */}
        <T variant="heading" accessibilityRole="header" numberOfLines={1} style={{ flexShrink: 1 }}>
          {title}
        </T>
        {action}
      </Row>
      {children}
    </View>
  );
}

interface ButtonProps {
  label: string;
  onPress: () => void;
  variant?: 'primary' | 'secondary' | 'ghost' | 'danger';
  icon?: LucideIcon;
  loading?: boolean;
  disabled?: boolean;
  small?: boolean;
  style?: StyleProp<ViewStyle>;
}

export function Button({
  label,
  onPress,
  variant = 'primary',
  icon: Icon,
  loading,
  disabled,
  small,
  style,
}: ButtonProps) {
  const { colors, surfaces, isMaterialYou } = useTheme();
  const ink = variant === 'primary' ? colors.onPrimary : variant === 'danger' ? colors.miss : colors.ink;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ disabled: disabled || loading, busy: loading }}
      disabled={disabled || loading}
      onPress={onPress}
      hitSlop={small ? 6 : 0}
      style={({ pressed }) => [
        styles.button,
        small
          ? { height: CONTROL.buttonSmall, paddingHorizontal: SPACE.lg }
          : { height: CONTROL.button, paddingHorizontal: SPACE.xl },
        isMaterialYou && { borderRadius: RADIUS.pill },
        variant === 'primary' && { backgroundColor: surfaces.primary },
        variant === 'secondary' && { borderWidth: HAIRLINE, borderColor: colors.strong, backgroundColor: surfaces.raised },
        { opacity: disabled ? 0.4 : pressed ? 0.7 : 1, transform: [{ scale: pressed ? 0.98 : 1 }] },
        style,
      ]}
    >
      {loading ? (
        <LoadingIndicator size={small ? 26 : 32} color={ink} />
      ) : (
        <>
          {Icon ? <Icon size={small ? 15 : 18} color={ink} strokeWidth={2.2} /> : null}
          <Text style={{ color: ink, fontSize: small ? 13 : 15, fontWeight: '600', fontVariant: ['tabular-nums'] }}>{label}</Text>
        </>
      )}
    </Pressable>
  );
}

export function IconButton({
  icon: Icon,
  label,
  onPress,
  size = CONTROL.iconButton,
  color,
  fill,
  plain,
}: {
  icon: LucideIcon;
  label: string;
  onPress: () => void;
  size?: number;
  color?: string;
  fill?: string;
  /** No circular background. */
  plain?: boolean;
}) {
  const { colors, surfaces } = useTheme();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      onPress={onPress}
      hitSlop={8}
      style={({ pressed }) => [
        styles.center,
        {
          width: size,
          height: size,
          borderRadius: RADIUS.pill,
          backgroundColor: plain ? 'transparent' : surfaces.sunken,
          opacity: pressed ? 0.6 : 1,
        },
      ]}
    >
      <Icon size={Math.round(size * 0.45)} color={color ?? colors.ink} fill={fill ?? 'none'} strokeWidth={2} />
    </Pressable>
  );
}

/** Flat filter pill with the same fills as `Segmented`: sunken at rest, primary when selected. */
export function Pill({
  label,
  selected,
  onPress,
  dot,
  leading,
  disabled = false,
}: {
  label: string;
  selected: boolean;
  onPress: () => void;
  /** A small color marker, as for collections. */
  dot?: string;
  /** An icon drawn in the pill's ink color, which flips when selected. */
  leading?: (color: string) => ReactNode;
  /** Keeps its place and fades, so enabling it never shifts the row. */
  disabled?: boolean;
}) {
  const { colors, surfaces } = useTheme();
  const ink = selected ? colors.onPrimary : colors.ink;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ selected, disabled }}
      disabled={disabled}
      onPress={() => {
        haptics.select();
        onPress();
      }}
      hitSlop={4}
      style={({ pressed }) => [
        styles.pill,
        { backgroundColor: selected ? surfaces.primary : surfaces.sunken },
        { transform: [{ scale: pressed ? 0.96 : 1 }], opacity: disabled ? 0.4 : 1 },
      ]}
    >
      {dot ? <View style={[styles.dot, { backgroundColor: dot }]} /> : null}
      {leading?.(ink)}
      <Text numberOfLines={1} style={{ color: ink, fontSize: 13, fontWeight: '600', maxWidth: 180, fontVariant: ['tabular-nums'] }}>
        {label}
      </Text>
    </Pressable>
  );
}

export function PillRow<Value extends string>({
  options,
  value,
  onChange,
  inset = GUTTER,
  trailing,
}: {
  options: ReadonlyArray<{ value: Value; label: string; dot?: string; leading?: (color: string) => ReactNode }>;
  /** Null when something outside the options is selected. */
  value: Value | null;
  onChange: (value: Value) => void;
  inset?: number;
  trailing?: ReactNode;
}) {
  return (
    <ScrollView
      horizontal
      showsHorizontalScrollIndicator={false}
      keyboardShouldPersistTaps="handled"
      contentContainerStyle={{ gap: SPACE.sm, paddingHorizontal: inset, paddingVertical: SPACE.sm }}
    >
      {options.map((option) => (
        <Pill
          key={option.value}
          label={option.label}
          dot={option.dot}
          leading={option.leading}
          selected={option.value === value}
          onPress={() => onChange(option.value)}
        />
      ))}
      {trailing}
    </ScrollView>
  );
}

export function Segmented<Value extends string>({
  options,
  value,
  onChange,
}: {
  options: ReadonlyArray<{ value: Value; label: string }>;
  value: Value;
  onChange: (value: Value) => void;
}) {
  const { colors, surfaces } = useTheme();
  return (
    <View style={[segmentStyles.track, { backgroundColor: surfaces.sunken }]}>
      {options.map((option) => {
        const selected = option.value === value;
        return (
          <Pressable
            key={option.value}
            accessibilityRole="button"
            accessibilityState={{ selected }}
            onPress={() => {
              haptics.select();
              onChange(option.value);
            }}
            style={[segmentStyles.segment, styles.textSegment, selected && { backgroundColor: surfaces.primary }]}
          >
            <Text
              numberOfLines={1}
              style={{ fontSize: 13, fontWeight: '600', color: selected ? colors.onPrimary : colors.ink2, fontVariant: ['tabular-nums'] }}
            >
              {option.label}
            </Text>
          </Pressable>
        );
      })}
    </View>
  );
}

const TOGGLE = { width: 52, height: 32, inset: 4, thumb: 24, thumbOff: 16 } as const;
/** Critically damped, so the thumb lands without a bounce. */
const TOGGLE_SPRING = { stiffness: 500, damping: 2 * Math.sqrt(500), mass: 1 };
/** In dark mode a full-strength primary track glares; on, it keeps this much over the surface. */
const DARK_TRACK_OPACITY = 0.32;

/**
 * A Material 3 switch: the thumb sits inside the track and grows when on. Light mode puts a white
 * thumb on a primary track; dark mode a primary thumb on a muted primary track, never a dark blob.
 */
export function Toggle({ label, value, onChange }: { label: string; value: boolean; onChange: (value: boolean) => void }) {
  const { colors, surfaces, mode } = useTheme();
  const [progress] = useState(() => new Animated.Value(value ? 1 : 0));
  useEffect(() => {
    const animation = Animated.spring(progress, { ...TOGGLE_SPRING, toValue: value ? 1 : 0, useNativeDriver: true });
    animation.start();
    return () => animation.stop();
  }, [progress, value]);

  const dark = mode === 'dark';
  const between = (from: number, to: number) => progress.interpolate({ inputRange: [0, 1], outputRange: [from, to] });
  return (
    <Pressable
      accessibilityRole="switch"
      accessibilityLabel={label}
      accessibilityState={{ checked: value }}
      hitSlop={8}
      onPress={() => {
        haptics.select();
        onChange(!value);
      }}
      style={({ pressed }) => [styles.toggle, { transform: [{ scale: pressed ? 0.96 : 1 }] }]}
    >
      <Animated.View
        style={[
          styles.toggleLayer,
          { backgroundColor: surfaces.sunken, borderColor: colors.strong, borderWidth: 2, opacity: between(1, 0) },
        ]}
      />
      <Animated.View
        style={[styles.toggleLayer, { backgroundColor: surfaces.primary, opacity: between(0, dark ? DARK_TRACK_OPACITY : 1) }]}
      />
      <Animated.View
        style={[
          styles.thumb,
          {
            transform: [
              { translateX: between(0, TOGGLE.width - 2 * TOGGLE.inset - TOGGLE.thumb) },
              { scale: between(TOGGLE.thumbOff / TOGGLE.thumb, 1) },
            ],
          },
        ]}
      >
        <Animated.View style={[styles.toggleLayer, { backgroundColor: colors.ink2, opacity: between(1, 0) }]} />
        <Animated.View
          style={[styles.toggleLayer, { backgroundColor: dark ? surfaces.primary : colors.onPrimary, opacity: progress }]}
        />
      </Animated.View>
    </Pressable>
  );
}

export function Field({ label, style, ...props }: TextInputProps & { label?: string }) {
  const { colors, mode } = useTheme();
  return (
    <View style={{ gap: SPACE.sm }}>
      {label ? <T variant="label">{label}</T> : null}
      <TextInput
        accessibilityLabel={label ?? props.placeholder}
        placeholderTextColor={colors.ink3}
        selectionColor={mode === 'dark' ? 'rgba(255,255,255,0.28)' : 'rgba(17,17,17,0.18)'}
        cursorColor={colors.ink}
        keyboardAppearance={mode}
        {...props}
        style={[
          styles.input,
          { borderColor: colors.strong, color: colors.ink, fontVariant: ['tabular-nums'] },
          props.multiline && { height: undefined, minHeight: 96, paddingTop: SPACE.md, textAlignVertical: 'top' },
          style,
        ]}
      />
    </View>
  );
}

export function ProgressBar({
  percent,
  color,
  height = 8,
}: {
  percent: number;
  color?: string;
  height?: number;
}) {
  const { colors, surfaces } = useTheme();
  const width = Math.max(0, Math.min(100, percent));
  return (
    <View
      accessibilityRole="progressbar"
      accessibilityValue={{ min: 0, max: 100, now: Math.round(width) }}
      style={{ height, borderRadius: RADIUS.pill, backgroundColor: surfaces.sunken, overflow: 'hidden' }}
    >
      <View style={{ width: `${width}%`, height, borderRadius: RADIUS.pill, backgroundColor: color ?? colors.ink }} />
    </View>
  );
}

/** `strong` fills the initial's disc with ink, for a page that is not plain canvas. */
export function Avatar({ name, uri, size = 44, strong }: { name?: string; uri?: string | null; size?: number; strong?: boolean }) {
  const { colors, surfaces } = useTheme();
  const shape = { width: size, height: size, borderRadius: RADIUS.pill };
  // No Android fade, and a filled disc while the photo decodes.
  if (uri) {
    return (
      <Image
        source={{ uri }}
        fadeDuration={0}
        style={[shape, { backgroundColor: surfaces.sunken }]}
        accessibilityIgnoresInvertColors
      />
    );
  }
  return (
    <View style={[styles.center, shape, { backgroundColor: strong ? colors.ink : surfaces.sunken }]}>
      <Text style={{ fontSize: size * (strong ? 0.47 : 0.4), fontWeight: '700', color: strong ? colors.canvas : colors.ink }}>
        {(name?.trim()[0] ?? '·').toUpperCase()}
      </Text>
    </View>
  );
}

/** A settings-style row with a leading icon, as on the Airbnb profile screen. */
export function ListRow({
  icon: Icon,
  title,
  detail,
  onPress,
  right,
  color,
}: {
  icon?: LucideIcon;
  title: string;
  detail?: string;
  onPress?: () => void;
  right?: ReactNode;
  color?: string;
}) {
  const { colors } = useTheme();
  return (
    <Pressable
      accessibilityRole={onPress ? 'button' : undefined}
      disabled={!onPress}
      onPress={onPress}
      android_ripple={{ color: colors.hairline }}
      style={styles.listRow}
    >
      {Icon ? <Icon size={23} color={color ?? colors.ink} strokeWidth={1.8} /> : null}
      <View style={{ flex: 1 }}>
        <T style={{ fontSize: 16 }} color={color}>
          {title}
        </T>
        {detail ? <T variant="caption">{detail}</T> : null}
      </View>
      {right ?? (onPress ? <ChevronRight size={20} color={colors.ink2} /> : null)}
    </Pressable>
  );
}

export function EmptyState({ text, action }: { text: string; action?: ReactNode }) {
  return (
    <View style={{ alignItems: 'center', gap: SPACE.md, paddingVertical: SPACE.xxl, paddingHorizontal: GUTTER }}>
      <T muted style={{ textAlign: 'center' }}>
        {text}
      </T>
      {action}
    </View>
  );
}

export function ErrorBanner({ message, onRetry }: { message: string | null; onRetry?: () => void }) {
  const { colors } = useTheme();
  if (!message) return null;
  return (
    <Row
      style={{
        gap: SPACE.md,
        marginHorizontal: GUTTER,
        marginVertical: SPACE.sm,
        padding: SPACE.md,
        borderRadius: RADIUS.md,
        backgroundColor: colors.missSoft,
      }}
    >
      <T variant="label" color={colors.miss} style={{ flex: 1 }} accessibilityRole="alert">
        {message}
      </T>
      {onRetry ? <Button small variant="secondary" label="Retry" onPress={onRetry} /> : null}
    </Row>
  );
}

export function Loading() {
  return (
    <View style={{ alignItems: 'center', paddingVertical: 40 }}>
      <LoadingIndicator />
    </View>
  );
}

export interface DrawerMotion {
  /** False only once a hidden drawer has finished sliding out; drives `Modal.visible`. */
  rendered: boolean;
  /** True while sliding out; the drawer stops taking touches. */
  closing: boolean;
  opacity: Animated.Value;
  translateY: Animated.Value;
  onSheetLayout: (event: LayoutChangeEvent) => void;
  /** Slides out, unmounts, then runs `then`. Ignored while a close is already under way. */
  dismiss: (then?: () => void) => void;
  isClosed: () => boolean;
  /** Follows a downward pull of `dy` px, stopping any slide under way. */
  drag: (dy: number) => void;
  /** Lets go of a pull: runs `close` past the dismiss threshold, else springs back open. */
  endDrag: (dy: number, vy: number, close: () => void) => void;
}

/** Past the bottom edge, so the close can settle early while the sheet is already off screen. */
const CLOSE_OVERSHOOT = 48;

/**
 * Backdrop fade and sheet slide on the native driver. Works whether the parent toggles `visible`
 * or unmounts the drawer from `onClose`: either way the slide-out finishes first. When `visible`
 * turns false while open, `onHidden` runs once the slide-out ends.
 */
export function useDrawerMotion(visible: boolean, onHidden?: () => void): DrawerMotion {
  const { height: windowHeight } = useWindowDimensions();
  const [opacity] = useState(() => new Animated.Value(0));
  const [translateY] = useState(() => new Animated.Value(windowHeight));
  const [rendered, setRendered] = useState(visible);
  const [closing, setClosing] = useState(false);
  const phase = useRef<DrawerPhase>(visible ? 'open' : 'closed');
  const animation = useRef<Animated.CompositeAnimation | null>(null);
  const onHiddenRef = useRef(onHidden);
  onHiddenRef.current = onHidden;
  const windowHeightRef = useRef(windowHeight);
  windowHeightRef.current = windowHeight;
  /** Null until the mounted sheet lays out; the slide-in waits for its height. */
  const sheetHeight = useRef<number | null>(null);
  const dragging = useRef(false);

  const slide = useCallback(
    (motion: 'in' | 'out', done?: () => void) => {
      const opening = motion === 'in';
      const spring = opening ? DRAWER_OPEN_SPRING : DRAWER_CLOSE_SPRING;
      animation.current?.stop();
      // Closing aims past the bottom edge and rests within 24px of it, where the sheet is already
      // out of sight, so the Modal stops swallowing taps long before the spring fully settles.
      const current = Animated.parallel([
        Animated.spring(opacity, {
          ...spring,
          toValue: opening ? 1 : 0,
          restDisplacementThreshold: opening ? 0.005 : 0.05,
          restSpeedThreshold: opening ? 0.005 : 0.5,
          useNativeDriver: true,
        }),
        Animated.spring(translateY, {
          ...spring,
          toValue: opening ? 0 : (sheetHeight.current ?? windowHeightRef.current) + CLOSE_OVERSHOOT,
          restDisplacementThreshold: opening ? 0.5 : CLOSE_OVERSHOOT / 2,
          restSpeedThreshold: opening ? 0.5 : 300,
          useNativeDriver: true,
        }),
      ]);
      animation.current = current;
      current.start(({ finished }) => {
        if (animation.current === current) animation.current = null;
        if (finished) done?.();
      });
    },
    [opacity, translateY],
  );

  const unmount = useCallback(() => {
    animation.current?.stop();
    dragging.current = false;
    sheetHeight.current = null;
    opacity.setValue(0);
    translateY.setValue(windowHeightRef.current);
    setRendered(false);
  }, [opacity, translateY]);

  const dismiss = useCallback(
    (then?: () => void) => {
      const step = stepDrawer(phase.current, 'dismiss');
      phase.current = step.phase;
      if (!step.motion) return;
      dragging.current = false;
      setClosing(true);
      slide('out', () => {
        phase.current = stepDrawer(phase.current, 'settled').phase;
        unmount();
        then?.();
      });
    },
    [slide, unmount],
  );

  useEffect(() => {
    if (!visible) {
      if (phase.current === 'closed') unmount();
      else dismiss(() => onHiddenRef.current?.());
      return;
    }
    const step = stepDrawer(phase.current, 'show');
    phase.current = step.phase;
    setClosing(false);
    setRendered(true);
    if (step.motion === 'in' && sheetHeight.current !== null) slide('in');
  }, [visible, dismiss, slide, unmount]);

  // A drawer unmounted mid-slide must not run its close callback later.
  useEffect(() => () => animation.current?.stop(), []);

  const onSheetLayout = useCallback(
    (event: LayoutChangeEvent) => {
      const { width, height } = event.nativeEvent.layout;
      // Android lays a new Modal out once before the dialog has a size, collapsing the sheet to
      // its 1px border. Taking that as the height slides 1px and ignores the real layout after it.
      if (width <= 0 || height <= HAIRLINE) return;
      const firstLayout = sheetHeight.current === null;
      sheetHeight.current = height;
      if (!firstLayout || phase.current !== 'open') return;
      translateY.setValue(height);
      slide('in');
    },
    [slide, translateY],
  );

  const isClosed = useCallback(() => phase.current === 'closed', []);

  const drag = useCallback(
    (dy: number) => {
      if (phase.current !== 'open') return;
      dragging.current = true;
      animation.current?.stop();
      const y = Math.max(0, dy);
      translateY.setValue(y);
      opacity.setValue(Math.max(0, 1 - y / (sheetHeight.current ?? windowHeightRef.current)));
    },
    [opacity, translateY],
  );

  const endDrag = useCallback(
    (dy: number, vy: number, close: () => void) => {
      const wasDragging = dragging.current;
      dragging.current = false;
      if (phase.current !== 'open' || !wasDragging) return;
      if (shouldDismissDrag(Math.max(0, dy), vy, sheetHeight.current ?? windowHeightRef.current)) close();
      // A dismiss slides out from where the finger let go. `close` may only step back from an inner
      // page (`Sheet`'s `onBack`) and leave the drawer open, so spring back in that case too.
      if (phase.current === 'open') slide('in');
    },
    [slide],
  );

  return { rendered, closing, opacity, translateY, onSheetLayout, dismiss, isClosed, drag, endDrag };
}

/**
 * Isolated from parent re-renders. On RN 0.76 Paper (`newArchEnabled: false`), every re-render of
 * an `Animated.View` recreates `AnimatedProps` and runs `PropsAnimatedNode.restoreDefaultValues()`,
 * resetting `opacity` to `null` (`BaseViewManager` default `1.0`) for one frame before the new node
 * flushes on the next VSync, which flashes the dark scrim over a closing or cleared screen.
 */
export const DrawerScrim = memo(function DrawerScrim({
  opacity,
  onClose,
  accessibilityLabel = 'Close',
}: {
  opacity: Animated.Value;
  onClose: () => void;
  accessibilityLabel?: string;
}) {
  const style = useMemo(() => [StyleSheet.absoluteFill, styles.scrim, { opacity }], [opacity]);
  return (
    <Animated.View style={style}>
      <Pressable style={StyleSheet.absoluteFill} accessibilityLabel={accessibilityLabel} onPress={onClose} />
    </Animated.View>
  );
});

interface DrawerSheetProps {
  closing: boolean;
  translateY: Animated.Value;
  onSheetLayout: (event: LayoutChangeEvent) => void;
  backgroundColor: ColorValue;
  borderColor: string;
  handleColor: string;
  full?: boolean;
  panHandlers: ReturnType<typeof PanResponder.create>['panHandlers'];
  title: string;
  headerAction?: ReactNode;
  onClose: () => void;
  children: ReactNode;
}

/** Frozen while closing so mid-close data or state updates never recreate `AnimatedProps` on Paper. */
const DrawerSheet = memo(
  function DrawerSheet({
    translateY,
    onSheetLayout,
    backgroundColor,
    borderColor,
    handleColor,
    full,
    panHandlers,
    title,
    headerAction,
    onClose,
    children,
  }: DrawerSheetProps) {
    return (
      <Animated.View
        onLayout={onSheetLayout}
        style={[
          styles.sheet,
          { backgroundColor, borderColor },
          full ? { flex: 1 } : { maxHeight: '92%' },
          { transform: [{ translateY }] },
        ]}
      >
        <View {...panHandlers}>
          <View style={[styles.handle, { backgroundColor: handleColor }]} />
          <Row style={{ gap: SPACE.sm, paddingHorizontal: GUTTER, paddingTop: SPACE.sm, paddingBottom: SPACE.md }}>
            <T variant="heading" accessibilityRole="header" style={{ flex: 1 }} numberOfLines={1}>
              {title}
            </T>
            {headerAction}
            <IconButton icon={X} label="Close" size={CONTROL.buttonSmall} onPress={onClose} />
          </Row>
        </View>
        <Divider />
        {children}
      </Animated.View>
    );
  },
  (_prev, next) => next.closing,
);

/** The dimmed backdrop and rounded sheet with a title bar, shared by `Sheet` and routed modals. */
export function Drawer({
  motion,
  title,
  headerAction,
  onClose,
  full,
  children,
}: {
  motion: DrawerMotion;
  title: string;
  headerAction?: ReactNode;
  /** Close button and backdrop tap. */
  onClose: () => void;
  full?: boolean;
  children: ReactNode;
}) {
  const { colors, surfaces } = useTheme();
  const insets = useSafeAreaInsets();
  const { width: windowWidth } = useWindowDimensions();
  const { drag, endDrag } = motion;
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;
  const windowWidthRef = useRef(windowWidth);
  windowWidthRef.current = windowWidth;
  const closingRef = useRef(motion.closing);
  closingRef.current = motion.closing;
  const handleClose = useCallback(() => onCloseRef.current(), []);
  // Only the handle and title bar take the pull, so scrolling content is never intercepted.
  // Taps fall through to the close button and header action; only a downward move past 6px claims it.
  const [pan] = useState(() =>
    PanResponder.create({
      onStartShouldSetPanResponder: () => false,
      onMoveShouldSetPanResponder: (_, { dx, dy, moveX }) =>
        !closingRef.current && shouldClaimDrawerDrag(dx, dy, moveX - dx, windowWidthRef.current),
      onPanResponderTerminationRequest: () => false,
      onPanResponderMove: (_, { dy }) => drag(dy),
      onPanResponderRelease: (_, { dy, vy }) => endDrag(dy, vy, () => onCloseRef.current()),
      // The system took the touch away: treat it as a cancelled pull.
      onPanResponderTerminate: () => endDrag(0, 0, () => onCloseRef.current()),
    }),
  );
  return (
    <View
      pointerEvents={motion.closing ? 'none' : 'auto'}
      style={[styles.drawerLayer, { paddingTop: insets.top + SPACE.sm }]}
    >
      <DrawerScrim opacity={motion.opacity} onClose={handleClose} />
      <DrawerSheet
        closing={motion.closing}
        translateY={motion.translateY}
        onSheetLayout={motion.onSheetLayout}
        backgroundColor={surfaces.sheet}
        borderColor={colors.hairline}
        handleColor={colors.strong}
        full={full}
        panHandlers={pan.panHandlers}
        title={title}
        headerAction={headerAction}
        onClose={handleClose}
      >
        {children}
      </DrawerSheet>
    </View>
  );
}

/** Bottom sheet used by every editor. `full` takes the whole screen for lists. */
export function Sheet({
  visible,
  title,
  onClose,
  onBack,
  headerAction,
  children,
  footer,
  full,
  scroll = true,
}: {
  visible: boolean;
  title: string;
  /** Called once after the sheet has slid away, whether closed from inside or by `visible` turning false. */
  onClose: () => void;
  /** Set while the sheet shows an inner page: close, back and backdrop return from it instead. */
  onBack?: () => void;
  headerAction?: ReactNode;
  children: ReactNode;
  footer?: ReactNode;
  full?: boolean;
  /** Turn off when the content brings its own list. */
  scroll?: boolean;
}) {
  const insets = useSafeAreaInsets();
  const motion = useDrawerMotion(visible, onClose);
  const close = onBack ?? (() => motion.dismiss(onClose));
  return (
    <Modal visible={motion.rendered} transparent animationType="none" statusBarTranslucent onRequestClose={close}>
      <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : undefined} style={StyleSheet.absoluteFill}>
        <Drawer motion={motion} title={title} headerAction={headerAction} onClose={close} full={full}>
          {scroll ? (
            <ScrollView
              keyboardShouldPersistTaps="handled"
              style={{ flexGrow: full ? 1 : 0 }}
              contentContainerStyle={{ padding: GUTTER, gap: SPACE.lg }}
            >
              {children}
            </ScrollView>
          ) : (
            <View style={{ flex: 1 }}>{children}</View>
          )}
          <View style={{ paddingBottom: insets.bottom }}>
            {footer ? (
              <>
                <Divider />
                <View style={{ paddingHorizontal: GUTTER, paddingVertical: SPACE.md, gap: SPACE.sm }}>{footer}</View>
              </>
            ) : null}
          </View>
        </Drawer>
      </KeyboardAvoidingView>
    </Modal>
  );
}

/**
 * The segmented track: one sunken pill holding the options, the selected one filled with
 * `surfaces.primary`. Shared by `Segmented` and the Done / Semi / Miss check-in control.
 */
export const segmentStyles = StyleSheet.create({
  track: { flexDirection: 'row', borderRadius: RADIUS.pill, padding: CONTROL.trackInset },
  segment: { height: CONTROL.segmented, borderRadius: RADIUS.pill, alignItems: 'center', justifyContent: 'center' },
});

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center' },
  center: { alignItems: 'center', justifyContent: 'center' },
  button: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: SPACE.sm, borderRadius: RADIUS.md },
  pill: {
    height: CONTROL.buttonSmall,
    minWidth: 52,
    paddingHorizontal: SPACE.lg,
    borderRadius: RADIUS.pill,
    flexDirection: 'row',
    gap: SPACE.sm,
    alignItems: 'center',
    justifyContent: 'center',
  },
  dot: { width: 8, height: 8, borderRadius: RADIUS.pill },
  textSegment: { flex: 1, paddingHorizontal: SPACE.xs },
  toggle: { width: TOGGLE.width, height: TOGGLE.height },
  toggleLayer: { ...StyleSheet.absoluteFillObject, borderRadius: RADIUS.pill },
  thumb: { position: 'absolute', left: TOGGLE.inset, top: TOGGLE.inset, width: TOGGLE.thumb, height: TOGGLE.thumb },
  input: { height: CONTROL.input, borderWidth: HAIRLINE, borderRadius: RADIUS.md, paddingHorizontal: SPACE.md, fontSize: 16 },
  listRow: { flexDirection: 'row', alignItems: 'center', gap: SPACE.lg, paddingHorizontal: GUTTER, paddingVertical: SPACE.lg },
  drawerLayer: { flex: 1, justifyContent: 'flex-end' },
  scrim: { backgroundColor: 'rgba(0,0,0,0.45)' },
  handle: { alignSelf: 'center', width: 36, height: 4, borderRadius: RADIUS.pill, marginTop: SPACE.sm },
  sheet: {
    borderTopLeftRadius: RADIUS.sheet,
    borderTopRightRadius: RADIUS.sheet,
    borderWidth: HAIRLINE,
    borderBottomWidth: 0,
  },
});

/** A pill that says the choice and opens a small menu under itself. For a choice that is rarely changed. */
import { Check, ChevronDown } from 'lucide-react-native';
import { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import { Animated, BackHandler, Pressable, StyleSheet, View, useWindowDimensions } from 'react-native';

import { haptics } from '../lib/haptics';
import { useTheme } from '../lib/theme';
import { CONTROL, GUTTER, HAIRLINE, RADIUS, SPACE } from '../lib/tokens';
import { T } from './ui';

const MENU_WIDTH = 200;
const MAX_SCALE = 1.5;
/** Critically damped: there at once, without a bounce. */
const FADE = { stiffness: 900, damping: 2 * Math.sqrt(900), mass: 1, useNativeDriver: true } as const;

interface Menu {
  left: number;
  top: number;
  value: string;
  options: ReadonlyArray<{ value: string; label: string }>;
  onPick: (value: string) => void;
}

/** Opens the menu under this view. */
const MenuContext = createContext<((anchor: View, menu: Omit<Menu, 'left' | 'top'>) => void) | null>(null);

/**
 * Goes around a page that has dropdowns and draws their menus on top of it. Not a `Modal`: that is
 * a second window, and Android gives it a navigation bar in another color.
 */
export function MenuHost({ children }: { children: ReactNode }) {
  const { width } = useWindowDimensions();
  const host = useRef<View>(null);
  const [menu, setMenu] = useState<Menu | null>(null);
  const isOpen = menu !== null;

  const show = useCallback(
    (anchor: View, next: Omit<Menu, 'left' | 'top'>) =>
      host.current?.measureInWindow((hostX, hostY) =>
        anchor.measureInWindow((x, y, _width, height) =>
          setMenu({ ...next, left: Math.max(GUTTER, Math.min(x - hostX, width - MENU_WIDTH - GUTTER)), top: y - hostY + height + SPACE.xs }),
        ),
      ),
    [width],
  );

  useEffect(() => {
    if (!isOpen) return;
    const back = BackHandler.addEventListener('hardwareBackPress', () => {
      setMenu(null);
      return true;
    });
    return () => back.remove();
  }, [isOpen]);

  return (
    <MenuContext.Provider value={show}>
      <View ref={host} collapsable={false} style={{ flex: 1 }}>
        <View style={{ flex: 1 }} importantForAccessibility={isOpen ? 'no-hide-descendants' : 'auto'} accessibilityElementsHidden={isOpen}>
          {children}
        </View>
        {menu ? <OpenMenu menu={menu} onClose={() => setMenu(null)} /> : null}
      </View>
    </MenuContext.Provider>
  );
}

function OpenMenu({ menu, onClose }: { menu: Menu; onClose: () => void }) {
  const { colors, surfaces } = useTheme();
  const [opacity] = useState(() => new Animated.Value(0));
  useEffect(() => {
    Animated.spring(opacity, { toValue: 1, ...FADE }).start();
  }, [opacity]);
  return (
    <View style={StyleSheet.absoluteFill}>
      <Pressable accessibilityLabel="Close menu" onPress={onClose} style={StyleSheet.absoluteFill} />
      <Animated.View
        accessibilityRole="menu"
        style={[styles.menu, { left: menu.left, top: menu.top, backgroundColor: colors.sheet, borderColor: colors.strong, opacity }]}
      >
        {menu.options.map((option) => {
          const selected = option.value === menu.value;
          return (
            <Pressable
              key={option.value}
              accessibilityRole="menuitem"
              accessibilityState={{ selected }}
              onPress={() => {
                haptics.select();
                onClose();
                menu.onPick(option.value);
              }}
              style={({ pressed }) => [styles.item, { backgroundColor: selected || pressed ? surfaces.sunken : 'transparent' }]}
            >
              <T variant={selected ? 'strong' : 'body'} numberOfLines={1} maxFontSizeMultiplier={MAX_SCALE} style={{ flex: 1 }}>
                {option.label}
              </T>
              {selected ? <Check size={18} color={colors.ink} /> : null}
            </Pressable>
          );
        })}
      </Animated.View>
    </View>
  );
}

/** Needs a `MenuHost` around the page. */
export function Dropdown<Value extends string>({
  label,
  options,
  value,
  onChange,
}: {
  /** What is being chosen. Only screen readers say it. */
  label: string;
  options: ReadonlyArray<{ value: Value; label: string }>;
  value: Value;
  onChange: (value: Value) => void;
}) {
  const { colors, surfaces } = useTheme();
  const show = useContext(MenuContext);
  const pill = useRef<View>(null);
  if (!show) throw new Error('Dropdown needs a MenuHost around its page');
  const chosen = options.find((option) => option.value === value)?.label ?? '';
  const onPick = (picked: string) => {
    const option = options.find((candidate) => candidate.value === picked);
    if (option) onChange(option.value);
  };
  return (
    <Pressable
      ref={pill}
      collapsable={false}
      accessibilityRole="button"
      accessibilityLabel={`${label}, ${chosen}`}
      hitSlop={4}
      onPress={() => pill.current && show(pill.current, { value, options, onPick })}
      style={({ pressed }) => [styles.pill, { backgroundColor: surfaces.sunken, opacity: pressed ? 0.7 : 1 }]}
    >
      <T variant="strong" numberOfLines={1} maxFontSizeMultiplier={MAX_SCALE}>
        {chosen}
      </T>
      <ChevronDown size={18} color={colors.ink2} />
    </Pressable>
  );
}

const styles = StyleSheet.create({
  pill: {
    minHeight: CONTROL.iconButton,
    paddingLeft: SPACE.lg,
    paddingRight: SPACE.md,
    borderRadius: RADIUS.pill,
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACE.xs,
  },
  menu: {
    position: 'absolute',
    width: MENU_WIDTH,
    paddingVertical: SPACE.sm,
    borderRadius: RADIUS.lg,
    borderWidth: HAIRLINE,
  },
  item: { minHeight: 48, paddingHorizontal: SPACE.lg, flexDirection: 'row', alignItems: 'center', gap: SPACE.md },
});

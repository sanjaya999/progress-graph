/** A pill that says the choice and opens a small menu under itself. For a choice that is rarely changed. */
import { Check, ChevronDown } from 'lucide-react-native';
import { useRef, useState } from 'react';
import { Modal, Pressable, StyleSheet, View, useWindowDimensions } from 'react-native';

import { haptics } from '../lib/haptics';
import { useTheme } from '../lib/theme';
import { CONTROL, GUTTER, HAIRLINE, RADIUS, SPACE } from '../lib/tokens';
import { T } from './ui';

const MENU_WIDTH = 200;
const MAX_SCALE = 1.5;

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
  const { width } = useWindowDimensions();
  const pill = useRef<View>(null);
  const page = useRef<View>(null);
  const [open, setOpen] = useState(false);
  const [at, setAt] = useState<{ left: number; top: number } | null>(null);
  const chosen = options.find((option) => option.value === value)?.label ?? '';

  // Both are measured the same way, so it does not matter whether that counts the status bar.
  const place = () =>
    page.current?.measureInWindow((pageX, pageY) =>
      pill.current?.measureInWindow((x, y, _width, height) =>
        setAt({ left: Math.max(GUTTER, Math.min(x - pageX, width - MENU_WIDTH - GUTTER)), top: y - pageY + height + SPACE.xs }),
      ),
    );
  const close = () => {
    setOpen(false);
    setAt(null);
  };

  return (
    <>
      <Pressable
        ref={pill}
        collapsable={false}
        accessibilityRole="button"
        accessibilityLabel={`${label}, ${chosen}`}
        accessibilityState={{ expanded: open }}
        hitSlop={4}
        onPress={() => setOpen(true)}
        style={({ pressed }) => [styles.pill, { backgroundColor: surfaces.sunken, opacity: pressed ? 0.7 : 1 }]}
      >
        <T variant="strong" numberOfLines={1} maxFontSizeMultiplier={MAX_SCALE}>
          {chosen}
        </T>
        <ChevronDown size={18} color={colors.ink2} />
      </Pressable>
      <Modal visible={open} transparent animationType="fade" statusBarTranslucent onRequestClose={close}>
        <View ref={page} collapsable={false} style={StyleSheet.absoluteFill} onLayout={place}>
          <Pressable accessibilityLabel="Close menu" onPress={close} style={StyleSheet.absoluteFill} />
          <View
            accessibilityRole="menu"
            style={[styles.menu, { backgroundColor: colors.sheet, borderColor: colors.hairline, opacity: at ? 1 : 0 }, at]}
          >
            {options.map((option) => {
              const selected = option.value === value;
              return (
                <Pressable
                  key={option.value}
                  accessibilityRole="menuitem"
                  accessibilityState={{ selected }}
                  onPress={() => {
                    haptics.select();
                    close();
                    onChange(option.value);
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
          </View>
        </View>
      </Modal>
    </>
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
    elevation: 6,
  },
  item: { minHeight: 48, paddingHorizontal: SPACE.lg, flexDirection: 'row', alignItems: 'center', gap: SPACE.md },
});

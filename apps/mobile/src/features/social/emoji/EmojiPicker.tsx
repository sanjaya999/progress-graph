import {
  emojiCategories,
  emojiRowAt,
  emojiRows,
  findEmoji,
  searchEmoji,
  SKIN_TONE_LABELS,
  SKIN_TONES,
  withSkinTone,
} from '@progress-graph/core';
import type { Emoji, EmojiRow, EmojiSection, SkinTone } from '@progress-graph/core';
import {
  Clock,
  Flag,
  Hash,
  Leaf,
  Lightbulb,
  PersonStanding,
  Plane,
  Smile,
  Trophy,
  Utensils,
} from 'lucide-react-native';
import type { LucideIcon } from 'lucide-react-native';
import { memo, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Animated, FlatList, Pressable, StyleSheet, Text, View, useWindowDimensions } from 'react-native';
import type { NativeScrollEvent, NativeSyntheticEvent } from 'react-native';

import { EmptyState, Field, T } from '../../../components/ui';
import { haptics } from '../../../lib/haptics';
import { useTheme } from '../../../lib/theme';
import { CONTROL, GUTTER, HAIRLINE, RADIUS, SPACE } from '../../../lib/tokens';
import { loadEmojiPrefs, recentEmoji, rememberEmoji, rememberSkinTone, useSkinTone } from './prefs';
import { isDrawable } from './support';

const SIZE = { title: 36, cell: 44 } as const;
const INSET = SPACE.sm;
const SEARCH_LIMIT = 160;
const RECENT = 'recent';
const TRAY = { width: SKIN_TONES.length * SIZE.cell + SPACE.sm, height: SIZE.cell + SPACE.sm } as const;
const TRAY_SPRING = { stiffness: 500, damping: 2 * Math.sqrt(500), mass: 1, useNativeDriver: true } as const;

const ICONS: Record<string, LucideIcon> = {
  [RECENT]: Clock,
  smileys: Smile,
  people: PersonStanding,
  nature: Leaf,
  food: Utensils,
  travel: Plane,
  activities: Trophy,
  objects: Lightbulb,
  symbols: Hash,
  flags: Flag,
};

let drawable: EmojiSection[] | null = null;
function categorySections(): EmojiSection[] {
  drawable ??= emojiCategories().map(({ id, label, emoji }) => ({ id, label, emoji: emoji.filter(isDrawable) }));
  return drawable;
}

const recentSection = (): EmojiSection => ({
  id: RECENT,
  label: 'Recent',
  emoji: recentEmoji().flatMap((char) => findEmoji(char) ?? []),
});

/** Search, categories and every emoji. Fills its parent, so give it a height. */
export function EmojiPicker({ onPick }: { onPick: (emoji: string) => void }) {
  const { colors } = useTheme();
  const tone = useSkinTone();
  const window = useWindowDimensions();
  const [width, setWidth] = useState(window.width);
  const [query, setQuery] = useState('');
  // Read once per opening: a pick must not move the grid under the finger.
  const [recent, setRecent] = useState(recentSection);
  const [active, setActive] = useState<string | null>(null);
  /** The row the full list opens at when a search ends. */
  const [start, setStart] = useState(0);
  const [tray, setTray] = useState<{ emoji: Emoji; row: EmojiRow; column: number; scrolled: number } | null>(null);
  const list = useRef<FlatList<EmojiRow>>(null);
  const scrolled = useRef(0);
  const onPickRef = useRef(onPick);
  onPickRef.current = onPick;

  useEffect(() => {
    let open = true;
    void loadEmojiPrefs().then(() => {
      if (open) setRecent((current) => (current.emoji.length ? current : recentSection()));
    });
    return () => {
      open = false;
    };
  }, []);

  const searching = query.trim() !== '';
  const columns = Math.max(SKIN_TONES.length, Math.floor((width - 2 * INSET) / SIZE.cell));
  const cellWidth = (width - 2 * INSET) / columns;
  const sections = useMemo(() => [recent, ...categorySections()], [recent]);
  const everything = useMemo(() => emojiRows(sections, columns, SIZE), [sections, columns]);
  const found = useMemo(
    () => emojiRows([{ id: 'found', label: '', emoji: searchEmoji(query, SEARCH_LIMIT).filter(isDrawable) }], columns, SIZE),
    [query, columns],
  );
  const rows = searching ? found : everything;

  const changeQuery = useCallback((next: string) => {
    setQuery(next);
    setTray(null);
    setStart(0);
    setActive(null);
    scrolled.current = 0;
    list.current?.scrollToOffset({ offset: 0, animated: false });
  }, []);

  const pick = useCallback((emoji: string) => {
    haptics.tap();
    void rememberEmoji(emoji);
    onPickRef.current(emoji);
  }, []);

  const openTones = useCallback((emoji: Emoji, row: EmojiRow, column: number) => {
    if (!emoji.tones) return;
    haptics.select();
    setTray({ emoji, row, column, scrolled: scrolled.current });
  }, []);

  const pickTone = (next: SkinTone) => {
    if (!tray) return;
    void rememberSkinTone(next);
    pick(withSkinTone(tray.emoji.char, next));
    setTray(null);
  };

  const jump = useCallback(
    (section: string) => {
      haptics.select();
      const index = everything.findIndex((row) => row.section === section);
      if (index < 0) return;
      const { top } = everything[index];
      setTray(null);
      setActive(section);
      scrolled.current = top;
      if (searching) {
        setStart(index);
        setQuery('');
      } else {
        list.current?.scrollToOffset({ offset: top, animated: false });
      }
    },
    [everything, searching],
  );

  const onScroll = useCallback(
    (event: NativeSyntheticEvent<NativeScrollEvent>) => {
      scrolled.current = event.nativeEvent.contentOffset.y;
      setTray(null);
      if (!searching) setActive(everything[emojiRowAt(everything, scrolled.current)]?.section ?? null);
    },
    [everything, searching],
  );

  const renderItem = useCallback(
    ({ item }: { item: EmojiRow }) => (
      <PickerRow row={item} cellWidth={cellWidth} tone={tone} color={colors.ink} onPress={pick} onLongPress={openTones} />
    ),
    [cellWidth, tone, colors.ink, pick, openTones],
  );
  const getItemLayout = useCallback(
    (_: ArrayLike<EmojiRow> | null | undefined, index: number) => ({ length: rows[index].height, offset: rows[index].top, index }),
    [rows],
  );

  const trayTop = tray ? tray.row.top - tray.scrolled : 0;
  return (
    <View style={styles.fill} onLayout={(event) => setWidth(event.nativeEvent.layout.width || window.width)}>
      <View style={styles.search}>
        <Field
          placeholder="Search emoji"
          value={query}
          onChangeText={changeQuery}
          autoCorrect={false}
          autoCapitalize="none"
          returnKeyType="search"
        />
      </View>
      <CategoryBar sections={sections} active={searching ? null : (active ?? everything[0]?.section ?? null)} onSelect={jump} />
      <View style={styles.fill}>
        {searching && rows.length === 0 ? (
          <EmptyState text="No emoji" />
        ) : (
          <FlatList
            // Results and the full list are two lists, so neither inherits the other's position.
            key={searching ? 'found' : 'all'}
            ref={list}
            data={rows}
            initialScrollIndex={searching ? 0 : start}
            keyExtractor={keyOf}
            renderItem={renderItem}
            getItemLayout={getItemLayout}
            onScroll={onScroll}
            scrollEventThrottle={16}
            initialNumToRender={10}
            maxToRenderPerBatch={12}
            updateCellsBatchingPeriod={16}
            windowSize={7}
            showsVerticalScrollIndicator={false}
            keyboardShouldPersistTaps="handled"
            keyboardDismissMode="on-drag"
          />
        )}
        {tray ? (
          <>
            <Pressable accessibilityLabel="Close" style={StyleSheet.absoluteFill} onPress={() => setTray(null)} />
            <ToneTray
              key={tray.emoji.name}
              emoji={tray.emoji}
              tone={tone}
              // Above the finger, or below it when there is no room.
              top={trayTop >= TRAY.height ? trayTop - TRAY.height : trayTop + SIZE.cell}
              left={Math.min(Math.max(INSET, INSET + (tray.column + 0.5) * cellWidth - TRAY.width / 2), width - INSET - TRAY.width)}
              onPick={pickTone}
            />
          </>
        ) : null}
      </View>
    </View>
  );
}

const keyOf = (row: EmojiRow) => row.key;

/** Each emoji is one `Text`, half the native views of a `Pressable` with a `Text` in it. */
const PickerRow = memo(function PickerRow({
  row,
  cellWidth,
  tone,
  color,
  onPress,
  onLongPress,
}: {
  row: EmojiRow;
  cellWidth: number;
  tone: SkinTone;
  color: string;
  onPress: (emoji: string) => void;
  onLongPress: (emoji: Emoji, row: EmojiRow, column: number) => void;
}) {
  if (row.title !== null) {
    return (
      <View style={styles.title}>
        <T variant="label" accessibilityRole="header">
          {row.title}
        </T>
      </View>
    );
  }
  return (
    <View style={styles.row}>
      {row.emoji.map((emoji, column) => {
        const char = tone && emoji.tones ? withSkinTone(emoji.char, tone) : emoji.char;
        return (
          <Text
            key={emoji.name}
            accessibilityRole="button"
            accessibilityLabel={emoji.name.replace(/_/g, ' ')}
            allowFontScaling={false}
            suppressHighlighting
            onPress={() => onPress(char)}
            onLongPress={() => onLongPress(emoji, row, column)}
            style={[styles.emoji, { width: cellWidth, color }]}
          >
            {char}
          </Text>
        );
      })}
    </View>
  );
});

const CategoryBar = memo(function CategoryBar({
  sections,
  active,
  onSelect,
}: {
  sections: readonly EmojiSection[];
  active: string | null;
  onSelect: (section: string) => void;
}) {
  const { colors, surfaces } = useTheme();
  return (
    <View accessibilityRole="tablist" style={[styles.bar, { borderBottomColor: colors.hairline }]}>
      {sections.map(({ id, label, emoji }) => {
        const Icon = ICONS[id];
        const selected = id === active;
        return emoji.length === 0 ? null : (
          <Pressable
            key={id}
            accessibilityRole="tab"
            accessibilityLabel={label}
            accessibilityState={{ selected }}
            onPress={() => onSelect(id)}
            style={({ pressed }) => [styles.tab, { opacity: pressed ? 0.6 : 1 }]}
          >
            <View style={[styles.tabIcon, selected && { backgroundColor: surfaces.sunken }]}>
              <Icon size={18} color={selected ? colors.ink : colors.ink3} strokeWidth={2} />
            </View>
          </Pressable>
        );
      })}
    </View>
  );
});

function ToneTray({
  emoji,
  tone,
  top,
  left,
  onPick,
}: {
  emoji: Emoji;
  tone: SkinTone;
  top: number;
  left: number;
  onPick: (tone: SkinTone) => void;
}) {
  const { colors, surfaces } = useTheme();
  const [shown] = useState(() => new Animated.Value(0));
  useEffect(() => {
    const animation = Animated.spring(shown, { ...TRAY_SPRING, toValue: 1 });
    animation.start();
    return () => animation.stop();
  }, [shown]);
  return (
    <Animated.View
      accessibilityRole="radiogroup"
      accessibilityLabel="Skin tone"
      style={[
        styles.tray,
        { top, left, backgroundColor: surfaces.raised, borderColor: colors.strong, opacity: shown },
        { transform: [{ scale: shown.interpolate({ inputRange: [0, 1], outputRange: [0.9, 1] }) }] },
      ]}
    >
      {SKIN_TONES.map((option) => (
        <Pressable
          key={option}
          accessibilityRole="radio"
          accessibilityLabel={SKIN_TONE_LABELS[option]}
          accessibilityState={{ checked: option === tone }}
          onPress={() => onPick(option)}
          style={({ pressed }) => [styles.toneCell, (pressed || option === tone) && { backgroundColor: surfaces.sunken }]}
        >
          <Text allowFontScaling={false} style={[styles.emoji, { width: SIZE.cell, color: colors.ink }]}>
            {withSkinTone(emoji.char, option)}
          </Text>
        </Pressable>
      ))}
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  search: { paddingHorizontal: GUTTER, paddingTop: SPACE.md, paddingBottom: SPACE.xs },
  bar: { flexDirection: 'row', paddingHorizontal: INSET, borderBottomWidth: HAIRLINE },
  tab: { flex: 1, height: SIZE.cell, alignItems: 'center', justifyContent: 'center' },
  tabIcon: { width: 32, height: 32, borderRadius: RADIUS.pill, alignItems: 'center', justifyContent: 'center' },
  title: { height: SIZE.title, justifyContent: 'flex-end', paddingHorizontal: GUTTER, paddingBottom: SPACE.xs },
  row: { height: SIZE.cell, flexDirection: 'row', paddingHorizontal: INSET },
  emoji: {
    height: SIZE.cell,
    lineHeight: SIZE.cell,
    fontSize: 28,
    textAlign: 'center',
    textAlignVertical: 'center',
    includeFontPadding: false,
  },
  tray: {
    position: 'absolute',
    width: TRAY.width,
    height: TRAY.height,
    paddingHorizontal: SPACE.xs - HAIRLINE,
    flexDirection: 'row',
    alignItems: 'center',
    borderRadius: RADIUS.pill,
    borderWidth: HAIRLINE,
  },
  toneCell: { width: SIZE.cell, height: CONTROL.iconButton, borderRadius: RADIUS.pill, justifyContent: 'center', overflow: 'hidden' },
});

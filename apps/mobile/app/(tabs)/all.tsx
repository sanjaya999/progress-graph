/** All: every feature as a tile with one true fact, and the place where the bottom bar is put together. */
import { router, useFocusEffect } from 'expo-router';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import { Animated, BackHandler, Pressable, RefreshControl, ScrollView, StyleSheet, View, useWindowDimensions } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { useBarSpace } from '../../src/components/BottomBar';
import { PageHeader } from '../../src/components/PageHeader';
import { T } from '../../src/components/ui';
import { corners } from '../../src/features/all/corners';
import { More, useMore } from '../../src/features/all/More';
import { Notice } from '../../src/features/all/Notice';
import { say } from '../../src/features/all/say';
import type { Editing, Place, TileId } from '../../src/features/all/Tile';
import { TILES } from '../../src/features/all/tiles';
import { reloadKept } from '../../src/features/all/useKept';
import { usePin } from '../../src/features/all/usePin';
import { BarFade } from '../../src/features/today/BarFade';
import { useAuth } from '../../src/lib/auth';
import { FEATURES } from '../../src/lib/features';
import { haptics } from '../../src/lib/haptics';
import { glide, motionOff } from '../../src/lib/motion';
import { isChoice } from '../../src/lib/navTabs';
import { stepBoard, useStepBoard } from '../../src/lib/stepBoard';
import { useTheme } from '../../src/lib/theme';
import { GUTTER, JOINT, SPACE } from '../../src/lib/tokens';
import { useBar, useBarEdit, useOpenTab } from '../../src/lib/useBarTabs';
import { useTurnOn } from '../../src/lib/useModules';

/** Above the bar: where the fade begins. */
const ABOVE_BAR = SPACE.xxl + SPACE.sm;

interface Section {
  name: string;
  rows: readonly (readonly TileId[])[];
  /** How wide a tile must be at the phone's normal text size to share its row. */
  least: number;
}
/** A drawing needs more room beside its number than words alone. */
const [WITH_ART, WORDS] = [150, 128];
const SECTIONS: readonly Section[] = [
  { name: 'Body', rows: [['gym', 'nutrition'], ['walk']], least: WITH_ART },
  { name: 'Progress', rows: [['analytics'], ['phone']], least: WITH_ART },
  { name: 'People', rows: [['messages', 'board']], least: WITH_ART },
  { name: 'Private', rows: [['vault', 'files']], least: WORDS },
  { name: 'Help', rows: [['chat', 'reminders']], least: WORDS },
];
/** Taller than the others where two stand beside each other, for their drawings. */
const TALL: Partial<Record<TileId, number>> = { gym: 136, nutrition: 136, messages: 124, board: 124 };
const heightOf = (id: TileId, alone: boolean) => (id === 'analytics' ? 138 : (!alone && TALL[id]) || 112);

interface Placed {
  name: string;
  rows: Array<Array<{ id: TileId; place: Place }>>;
}

/** The sections with what this phone and account have. Two tiles that would be too narrow stand under each other. */
function usePlaces(has: (id: TileId) => boolean): Placed[] {
  const { width: window, fontScale } = useWindowDimensions();
  const insets = useSafeAreaInsets();
  const width = window - insets.left - insets.right - 2 * SPACE.lg;
  const grown = Math.max(1, Math.min(1.3, fontScale));
  return useMemo(
    () =>
      SECTIONS.flatMap(({ name, rows, least }) => {
        const half = (width - JOINT) / 2;
        const shown = rows
          .map((row) => row.filter(has))
          .flatMap((row) => (row.length > 1 && half < least * grown ? row.map((id) => [id]) : [row]))
          .filter((row) => row.length);
        if (!shown.length) return [];
        return {
          name,
          rows: shown.map((row, index) =>
            row.map((id, column) => ({
              id,
              place: {
                width: (width - JOINT * (row.length - 1)) / row.length,
                height: heightOf(id, row.length === 1),
                corners: corners({ top: index === 0, bottom: index === shown.length - 1, left: column === 0, right: column === row.length - 1 }),
              },
            })),
          ),
        };
      }),
    [has, width, grown],
  );
}

export default function AllPage() {
  const { colors, surfaces } = useTheme();
  const insets = useSafeAreaInsets();
  const barSpace = useBarSpace();
  const { tabs, modules } = useBar();
  const open = useOpenTab();
  const [on, setEditing] = useBarEdit();
  const pin = usePin();
  const turnOn = useTurnOn();
  const online = useAuth().status === 'signedIn';
  const boardStatus = useStepBoard().status;
  // A server from before the leaderboard has none to open.
  const board = online && boardStatus !== 'missing';
  const more = useMore().length > 0;

  const [value] = useState(() => new Animated.Value(0));
  useEffect(() => glide(value, on ? 1 : 0), [value, on]);
  useFocusEffect(useCallback(() => () => setEditing(false), [setEditing]));
  // Android's back is done with the bar before it leaves the page.
  useEffect(() => {
    if (!on) return;
    const subscription = BackHandler.addEventListener('hardwareBackPress', () => {
      setEditing(false);
      return true;
    });
    return () => subscription.remove();
  }, [on, setEditing]);

  const press = useCallback(
    (id: TileId) => {
      if (!isChoice(id)) return router.push(id === 'board' ? '/leaderboard' : '/reminders');
      if (on) return pin(id);
      if (modules[id] !== 'off') return open(id);
      turnOn(id);
      if (id !== 'messages') say(`${FEATURES[id].name} is on`);
    },
    [on, pin, modules, open, turnOn],
  );
  const editing = useMemo<Editing>(() => ({ on, value, press, isIn: (id) => isChoice(id) && tabs.includes(id) }), [on, value, press, tabs]);
  const has = useCallback((id: TileId) => (id === 'board' ? board : id === 'reminders' || modules[id] !== 'missing'), [board, modules]);
  const sections = usePlaces(has);

  const page = useRef<ScrollView>(null);
  const toggleEdit = () => {
    haptics.select();
    setEditing(!on);
    // What to do stands at the top, which may have scrolled away.
    if (!on) page.current?.scrollTo({ y: 0, animated: !motionOff() });
  };

  const [refreshing, setRefreshing] = useState(false);
  const refresh = async () => {
    setRefreshing(true);
    await Promise.all([reloadKept(), online ? stepBoard.refresh() : null]);
    setRefreshing(false);
  };

  return (
    <View style={{ flex: 1, backgroundColor: surfaces.canvas, paddingTop: insets.top, paddingLeft: insets.left, paddingRight: insets.right }}>
      <ScrollView
        ref={page}
        showsVerticalScrollIndicator={false}
        contentContainerStyle={{ paddingBottom: barSpace + ABOVE_BAR }}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={() => void refresh()} colors={[colors.ink]} progressBackgroundColor={colors.sheet} />}
      >
        <PageHeader title={on ? 'Your bar' : 'All'} />
        {on ? (
          <T accessibilityLiveRegion="polite" maxFontSizeMultiplier={1.3} color={colors.ink2} style={styles.hint}>
            Choose 2 for the bar below
          </T>
        ) : null}
        {sections.map(({ name, rows }, index) => (
          <View key={name}>
            <Heading first={index === 0} title={name}>
              {index === 0 ? (
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel={on ? 'Done' : 'Edit bar'}
                  onPress={toggleEdit}
                  style={({ pressed }) => [styles.edit, { opacity: pressed ? 0.6 : 1 }]}
                >
                  <T maxFontSizeMultiplier={1.3} color={colors.primary} style={styles.editName}>
                    {on ? 'Done' : 'Edit bar'}
                  </T>
                </Pressable>
              ) : null}
            </Heading>
            <View style={styles.rows}>
              {rows.map((row) => (
                <View key={row[0].id} style={styles.row}>
                  {row.map(({ id, place }) => {
                    const Tile = TILES[id];
                    return <Tile key={id} place={place} editing={editing} />;
                  })}
                </View>
              ))}
            </View>
          </View>
        ))}
        {more ? (
          <>
            <Heading title="More" />
            <More disabled={on} />
          </>
        ) : null}
      </ScrollView>
      <BarFade height={barSpace + ABOVE_BAR} />
      <Notice />
    </View>
  );
}

function Heading({ title, first, children }: { title: string; first?: boolean; children?: ReactNode }) {
  return (
    <View style={first ? styles.firstHead : styles.head}>
      <T accessibilityRole="header" maxFontSizeMultiplier={1.3} style={styles.heading}>
        {title}
      </T>
      {children}
    </View>
  );
}

const styles = StyleSheet.create({
  hint: { paddingHorizontal: GUTTER, paddingBottom: 6, fontSize: 16, lineHeight: 22 },
  firstHead: { minHeight: 48, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingLeft: GUTTER, paddingRight: SPACE.sm },
  head: { paddingHorizontal: GUTTER, paddingTop: SPACE.xxl, paddingBottom: 10 },
  heading: { fontSize: 18, lineHeight: 24, fontWeight: '700' },
  edit: { minHeight: 48, justifyContent: 'center', paddingHorizontal: SPACE.md },
  editName: { fontSize: 16, lineHeight: 22, fontWeight: '700' },
  rows: { gap: JOINT, paddingHorizontal: SPACE.lg },
  row: { flexDirection: 'row', gap: JOINT },
});

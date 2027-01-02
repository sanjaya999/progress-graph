/**
 * The walkthrough after making an account, and again from Profile: one line that runs through every page,
 * moved by the finger. Everything that moves is a transform or an opacity on the native driver, driven by
 * one place along the pages; what is drawn is drawn once.
 */
import { usePathname } from 'expo-router';
import { memo, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AccessibilityInfo, Animated, AppState, BackHandler, PanResponder, Platform, Pressable, StyleSheet, View, useWindowDimensions } from 'react-native';
import type { ReactNode } from 'react';
import type { LayoutChangeEvent } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import Svg, { Circle, Path } from 'react-native-svg';

import type { Muscle } from '../../lib/body';
import { ApiError, api } from '../../lib/api';
import { todayKey } from '../../lib/format';
import { haptics } from '../../lib/haptics';
import { motionOff } from '../../lib/motion';
import { syncReminders } from '../../lib/notifications';
import { readCache } from '../../lib/sync';
import { useTheme } from '../../lib/theme';
import { RADIUS } from '../../lib/tokens';
import { failureText, savePicks, toggled, withOwn } from '../../lib/welcome/goals';
import { MINI, frameOf, miniOf, pageAt, samplesOf, storyOf } from '../../lib/welcome/line';
import type { Frame } from '../../lib/welcome/line';
import { welcomeLook } from '../../lib/welcome/look';
import { newRecord, pagesOf, placeOf } from '../../lib/welcome/record';
import type { PageId, WelcomeRecord } from '../../lib/welcome/record';
import { MEALS, WATER, drunk, headlineOf, litBy, tappedSet } from '../../lib/welcome/scenes';
import type { Day, Sets } from '../../lib/welcome/scenes';
import { closeWelcome, keepWelcome, leaveWelcome, standOn } from '../../lib/welcome/session';
import type { OpenWelcome } from '../../lib/welcome/session';
import { scheduleWidgetRefresh } from '../../widgets/refreshWidgets';
import { ribbonHeight } from '../today/Ribbon';
import { BodyBehind, BodyInFront } from './Body';
import { Foot } from './Foot';
import { FIRST_LEVEL, LineLayer } from './Line';
import { Start } from './Start';
import { Over, touched } from './over';
import { Moving, SceneProvider, Say, ease, follow, useScene } from './parts';
import type { Drive, Scene } from './parts';
import { Under } from './under';
import { usePages } from './usePages';

interface Props {
  welcome: OpenWelcome;
  hasAccount: boolean;
}

/** Measures the phone. The keyboard makes the window lower on some phones; the page stays as it was. */
export default function Welcome(props: Props) {
  const insets = useSafeAreaInsets();
  const { fontScale } = useWindowDimensions();
  const { colors } = useTheme();
  const [size, setSize] = useState<{ width: number; height: number } | null>(null);
  const onLayout = ({ nativeEvent: { layout } }: LayoutChangeEvent) =>
    setSize((now) => {
      const [width, height] = [Math.round(layout.width), Math.round(layout.height)];
      if (now && now.width === width) return height > now.height ? { width, height } : now;
      return { width, height };
    });
  /** Where somebody is, kept across a phone that is unfolded or whose text size changes. */
  const kept = useRef<WelcomeRecord>(props.welcome.record ?? newRecord(0));
  const frame = useMemo(
    () => size && frameOf({ ...size, top: insets.top, bottom: insets.bottom, scale: fontScale }),
    [size, insets.top, insets.bottom, fontScale],
  );
  return (
    <View onLayout={onLayout} style={[StyleSheet.absoluteFill, { backgroundColor: frame ? undefined : colors.stage }]}>
      {frame ? <Story key={`${frame.width}:${frame.height}:${frame.scale}`} {...props} frame={frame} kept={kept} /> : null}
    </View>
  );
}

/** The first page builds up in about a second and a half, after the app's sign has stood for a moment. */
const INTRO_SPEED = 3.1;
const INTRO_AFTER_MS = 520;
const HURRY = 16;
/** Today comes up under it meanwhile. It is waited for, but not forever. */
const TODAY_MS = 450;
const TODAY_MOST_MS = 2000;

function Story({ welcome, hasAccount, frame, kept }: Props & { frame: Frame; kept: { current: WelcomeRecord } }) {
  const { mode, colors, surfaces } = useTheme();
  const isAgain = welcome.record === null;
  const edition = useMemo(() => ({ isAndroid: Platform.OS === 'android', hasAccount, isAgain }), [hasAccount, isAgain]);
  const pages = useMemo(() => pagesOf(edition), [edition]);
  const last = pages.length - 1;
  const look = useMemo(() => welcomeLook(mode, colors), [mode, colors]);
  const story = useMemo(() => storyOf(pages, frame), [pages, frame]);

  const [record, setRecord] = useState(kept.current);
  const first = useRef(placeOf(record.page, pages)).current;
  const isFresh = useRef(first === 0 && !motionOff()).current;

  // ---- What moves ----

  const { s, place, scroll, front, rest, sight, goTo, step, jumpTo, pages: pager } = usePages({ width: frame.width, count: pages.length, first });
  const [values] = useState(() => ({
    intro: new Animated.Value(isFresh ? 0 : 1),
    tick: new Animated.Value(0),
    level: new Animated.Value(FIRST_LEVEL),
    net: new Animated.Value(1),
    leaving: new Animated.Value(0),
    /** The pages while they are left out on the way to the last, and all of it at the end. */
    shown: new Animated.Value(1),
    whole: new Animated.Value(1),
  }));
  const drive = useMemo<Drive>(() => ({ ...values, s, place }), [values, s, place]);

  const opening = useRef<ReturnType<typeof setTimeout>>();
  useEffect(() => {
    if (isFresh) opening.current = setTimeout(() => ease(values.intro, 1, INTRO_SPEED), INTRO_AFTER_MS);
    return () => clearTimeout(opening.current);
  }, [isFresh, values]);
  const hurried = useRef(!isFresh);
  /** Whoever goes on does not wait for the opening. */
  const hurry = useCallback(() => {
    if (hurried.current) return;
    hurried.current = true;
    clearTimeout(opening.current);
    ease(values.intro, 1, HURRY);
  }, [values]);
  useEffect(() => {
    if (sight[1] > 0) hurry();
  }, [sight, hurry]);

  const [isActive, setActive] = useState(AppState.currentState === 'active');
  useEffect(() => {
    const subscription = AppState.addEventListener('change', (state) => setActive(state === 'active'));
    return () => subscription.remove();
  }, []);

  const isBuilt = useCallback(
    (page: PageId) => {
      const at = pages.indexOf(page);
      return at >= 0 && at >= Math.min(rest - 1, sight[0]) && at <= Math.max(rest + 1, sight[1]);
    },
    [pages, rest, sight],
  );
  const scene = useMemo<Scene>(
    () => ({ frame, story, look, drive, edition, front: pages[front], isBuilt, isAwake: isActive && !motionOff() && !welcome.isLeaving }),
    [frame, story, look, drive, edition, pages, front, isBuilt, isActive, welcome.isLeaving],
  );

  // ---- Where somebody is ----

  const update = useCallback(
    (patch: Partial<WelcomeRecord>) => {
      kept.current = { ...kept.current, ...patch };
      setRecord(kept.current);
      keepWelcome(kept.current);
    },
    [kept],
  );
  const page = pages[front];
  useEffect(() => {
    if (kept.current.page !== page) update({ page });
  }, [kept, page, update]);

  // ---- What can be touched ----

  const [isDone, setDone] = useState(false);
  const [muscle, setMuscle] = useState<Muscle>('chest');
  const [picked, setPicked] = useState<Muscle | null>(null);
  const [sets, setSets] = useState<Sets>({ chest: 1 });
  const [amount, setAmount] = useState<number>(WATER.from);
  const [meal, setMeal] = useState(0);
  const [day, setDay] = useState<Day | null>(null);
  const [isLocked, setLocked] = useState(false);
  const [isVaultOpen, setVaultOpen] = useState(false);
  const [isLogged, setLogged] = useState(false);
  const [hasInternet, setInternet] = useState(true);
  const lit = useMemo(() => litBy(sets), [sets]);

  const act = useMemo(
    () => ({
      onTick: () => {
        hurry();
        setDone((now) => !now);
        haptics.success();
      },
      onMuscle: (next: Muscle) => {
        touched();
        setMuscle(next);
        setPicked(next);
        setSets((now) => ({ ...now, [next]: now[next] || 1 }));
      },
      onDrink: () => {
        touched();
        setAmount(drunk);
      },
      onEat: () => {
        touched();
        setMeal((now) => (now + 1) % MEALS.length);
      },
      onDay: (next: Day) => {
        touched();
        setDay((now) => (now?.week === next.week && now.day === next.day ? null : next));
      },
      onFlip: () => {
        touched();
        setLocked((now) => !now);
      },
      onVault: () => {
        touched();
        setVaultOpen((now) => !now);
      },
      onLog: () => {
        touched();
        setLogged((now) => !now);
      },
      onInternet: () => {
        touched();
        setInternet((now) => !now);
      },
    }),
    [hurry],
  );
  useEffect(() => ease(values.tick, isDone ? 1 : 0), [values, isDone]);
  useEffect(() => ease(values.level, amount / WATER.goal, 9), [values, amount]);
  useEffect(() => ease(values.net, hasInternet ? 1 : 0, 9), [values, hasInternet]);
  const onSet = useCallback(
    (set: number) => {
      touched();
      setPicked(null);
      setSets((now) => ({ ...now, [muscle]: tappedSet(now[muscle] ?? 0, set) }));
    },
    [muscle],
  );

  // ---- The way out ----

  const isOver = useRef(false);
  const path = useRef('/');
  path.current = usePathname();
  const out = useCallback(() => ease(values.whole, 0, 13, closeWelcome), [values]);
  /** Today takes over: the stage becomes its ribbon while the app is built up under it. */
  const finish = useCallback(async () => {
    if (isOver.current) return;
    isOver.current = true;
    if (isAgain) return out();
    ease(values.leaving, 1, 9);
    const began = Date.now();
    // The movement is on its way to the native side before the tabs take the time.
    await new Promise((resolve) => setTimeout(resolve, 60));
    await leaveWelcome();
    const key = `goals:${todayKey()}`;
    // A link that waited may have opened another page, which brings its own way of loading.
    const isThere = () => path.current !== '/' || (readCache.peek(key)?.syncedAt ?? 0) >= began;
    const wait = () => {
      const passed = Date.now() - began;
      if ((passed >= TODAY_MS && isThere()) || passed >= TODAY_MOST_MS) out();
      else setTimeout(wait, 80);
    };
    wait();
    // What signing in left out for this: nothing asks for anything while the walkthrough is open.
    syncReminders({ prompt: true }).catch(() => {});
  }, [isAgain, out, values]);

  // ---- The goals ----

  const [isSaving, setSaving] = useState(false);
  const [failure, setFailure] = useState<string | null>(null);
  const saving = useRef(false);
  const onPick = useCallback(
    (title: string) => {
      touched();
      setFailure(null);
      update({ picks: toggled(kept.current.picks, title) });
    },
    [kept, update],
  );
  const onWrite = useCallback(
    (title: string) => {
      touched();
      setFailure(null);
      update(withOwn(kept.current, title));
    },
    [kept, update],
  );
  const onStart = useCallback(async () => {
    // State comes a frame late, so a quick second tap would save everything twice.
    if (saving.current || isOver.current) return;
    saving.current = true;
    setSaving(true);
    setFailure(null);
    const { picks } = kept.current;
    const { saved, error } = await savePicks(kept.current, {
      list: async () => (await api.goals.list()).goals,
      create: api.goals.create,
      remove: api.goals.remove,
    });
    update({ saved });
    if (saved.length) scheduleWidgetRefresh();
    if (error) {
      haptics.error();
      setFailure(failureText({ saved: saved.length, picked: picks.length, isOffline: error instanceof ApiError && error.status === 0 }));
      setSaving(false);
      saving.current = false;
      return;
    }
    haptics.success();
    void finish();
  }, [finish, kept, update]);

  // ---- Going on, back and past ----

  const onNext = useCallback(() => {
    touched();
    hurry();
    if (isAgain && front === last) void finish();
    else step(1);
  }, [hurry, isAgain, front, last, finish, step]);

  /** To the goals, past the rest. With a goal that cannot be saved it leads on to Today. */
  const onSkip = useCallback(() => {
    touched();
    if (isAgain || front === last) return void finish();
    hurry();
    if (motionOff() || front === last - 1) return goTo(last);
    ease(values.shown, 0, 22, () => {
      jumpTo(last - 1);
      goTo(last);
      setTimeout(() => ease(values.shown, 1, 22), 260);
    });
  }, [isAgain, front, last, finish, hurry, goTo, jumpTo, values]);

  useEffect(() => {
    const subscription = BackHandler.addEventListener('hardwareBackPress', () => {
      if (isOver.current || saving.current) return true;
      if (front > 0) step(-1);
      else void finish();
      return true;
    });
    return () => subscription.remove();
  }, [front, step, finish]);

  // The phone's own bar below is part of the page, which ends in the app's canvas.
  useEffect(() => {
    standOn(page === 'start' ? look.canvas : page === 'truth' ? look.ground : look.stage);
  }, [look, page]);

  const headline = headlineOf(page, { hasAccount, hasInternet });
  const spoken = useRef(false);
  const words = headline.filter(Boolean).join(' ');
  useEffect(() => {
    // The first one is read by itself.
    if (spoken.current) AccessibilityInfo.announceForAccessibility(words);
    spoken.current = true;
  }, [words]);

  // With animations off a page is simply there once a finger has passed over the screen.
  const still = motionOff();
  const swipe = useMemo(
    () =>
      PanResponder.create({
        onMoveShouldSetPanResponder: (_, { dx, dy }) => motionOff() && Math.abs(dx) > 12 && Math.abs(dx) > Math.abs(dy),
        onPanResponderRelease: (_, { dx }) => {
          if (Math.abs(dx) > frame.width / 6) step(dx < 0 ? 1 : -1);
        },
      }),
    [frame.width, step],
  );

  const hasSkip = isAgain || front < last || failure !== null;
  const stage = useStage(drive, frame, isAgain ? null : last);
  const isLast = isAgain && front === last;
  return (
    <SceneProvider value={scene}>
      <Animated.View {...swipe.panHandlers} accessibilityViewIsModal style={[StyleSheet.absoluteFill, { opacity: values.whole }]}>
        <View style={[StyleSheet.absoluteFill, { backgroundColor: surfaces.canvas }]} />
        <Animated.ScrollView {...pager} scrollEnabled={!still && !isSaving && !welcome.isLeaving} style={StyleSheet.absoluteFill}>
          <View style={{ width: pages.length * frame.width, height: frame.height }}>
            {/* Stands still on the phone; `place` moves what is in it. */}
            <Animated.View style={[styles.screen, { width: frame.width, height: frame.height, transform: [{ translateX: scroll }] }]}>
              {/* Android scrolls to a field that gets the focus and looks only at the layout for where it is: so this lies on the page in front, and is moved back. */}
              <View pointerEvents="box-none" style={[styles.upon, { left: rest * frame.width, width: frame.width, height: frame.height, transform: [{ translateX: -rest * frame.width }] }]}>
                <Animated.View style={[styles.stage, { height: frame.height + 40, backgroundColor: look.stage, transform: [{ translateY: stage }] }]} />
                <Leaving>
                  <Animated.View pointerEvents="box-none" style={[StyleSheet.absoluteFill, { opacity: values.shown }]}>
                    <BodyBehind />
                    <Under />
                    <BodyInFront lit={lit} picked={picked} onPick={act.onMuscle} />
                    <LineLayer />
                    <Over isDone={isDone} amount={amount} day={day} isLocked={isLocked} rest={{ isVaultOpen, isLogged }} hasInternet={hasInternet} onDrink={act.onDrink} onDay={act.onDay} onFlip={act.onFlip} onVault={act.onVault} onLog={act.onLog} />
                  </Animated.View>
                  <Headlines hasInternet={hasInternet} />
                  {story.pages.includes('start') ? (
                    <Start picks={record.picks} own={record.own} saved={record.saved} isSaving={isSaving} failure={failure} onPick={onPick} onWrite={onWrite} onStart={onStart} />
                  ) : null}
                  <Foot isDone={isDone} muscle={muscle} sets={sets[muscle] ?? 0} meal={meal} day={day} isLocked={isLocked} isVaultOpen={isVaultOpen} hasInternet={hasInternet} isLast={isLast} onTick={act.onTick} onSet={onSet} onEat={act.onEat} onFlip={act.onFlip} onInternet={act.onInternet} onNext={onNext} />
                  <View pointerEvents="box-none" style={[styles.bar, { top: frame.bar }]}>
                    <MiniLine onPage={goTo} />
                    {hasSkip ? (
                      <Pressable accessibilityRole="button" accessibilityLabel={isAgain ? 'Close' : 'Skip'} onPress={onSkip} style={({ pressed }) => [styles.skip, { opacity: pressed ? 0.6 : 1 }]}>
                        <Say numberOfLines={1} color={look.quiet} style={[styles.skipName, { fontSize: 16 * Math.min(frame.scale, 1.3), lineHeight: 22 * Math.min(frame.scale, 1.3) }]}>
                          {isAgain ? 'Close' : 'Skip'}
                        </Say>
                      </Pressable>
                    ) : null}
                  </View>
                </Leaving>
                {isFresh && !isAgain ? <Sign /> : null}
              </View>
            </Animated.View>
          </View>
        </Animated.ScrollView>
      </Animated.View>
    </SceneProvider>
  );
}

/** The stage covers the phone; on the last page its foot goes up to the ribbon, and then to where Today's is. */
function useStage(drive: Drive, { height, top, ribbon }: Frame, last: number | null) {
  return useMemo(() => {
    const full = height + 40;
    const today = ribbonHeight(top) - full;
    const story = last === null ? new Animated.Value(0) : follow(drive.s, [last - 1, 0, last, ribbon - full]);
    return Animated.add<number>(Animated.multiply<number>(story, follow(drive.leaving, [0, 1, 1, 0])), follow(drive.leaving, [0, 0, 1, today]));
  }, [drive, height, top, ribbon, last]);
}

function Leaving({ children }: { children: ReactNode }) {
  const { drive } = useScene();
  return (
    <Moving by={drive.leaving} pointerEvents="box-none" style={StyleSheet.absoluteFill} moves={{ opacity: [0, 1, 0.3, 0] }}>
      {children}
    </Moving>
  );
}

const Headlines = memo(function Headlines({ hasInternet }: { hasInternet: boolean }) {
  const { frame, story, look, drive, edition, front, isBuilt } = useScene();
  const { head, title, titleLine, note, noteLine, width, k } = frame;
  const away = (0.92 * width) / k;
  const big = { fontSize: title, lineHeight: titleLine, fontWeight: '700', letterSpacing: -0.02 * title } as const;
  return (
    <Moving by={drive.intro} pointerEvents="none" style={[styles.heads, { top: head, height: 2 * titleLine + noteLine + 5 }]} moves={{ opacity: [0.1, 0, 0.4, 1] }}>
      {story.pages.map((page) => {
        if (!isBuilt(page)) return null;
        const [one, two, three] = headlineOf(page, { ...edition, hasInternet });
        const isFront = front === page;
        return (
          <Moving
            key={page}
            page={page}
            importantForAccessibility={isFront ? 'auto' : 'no-hide-descendants'}
            accessibilityElementsHidden={!isFront}
            style={styles.headline}
            moves={{ x: [-1, away, 0, 0, 1, -away], opacity: [-0.85, 0, 0, 1, 0.85, 0] }}
          >
            <View accessible accessibilityRole="header" accessibilityLabel={`${one} ${two}`}>
              <Say numberOfLines={1} style={big}>{one}</Say>
              <Say numberOfLines={1} style={big}>{two}</Say>
            </View>
            {three ? (
              <Say numberOfLines={1} color={page === 'walk' ? look.quiet : look.tone} style={[styles.note, { fontSize: note, lineHeight: noteLine }]}>
                {three}
              </Say>
            ) : null}
          </Moving>
        );
      })}
    </Moving>
  );
});

/** The whole line, small: how far somebody is, and a way to any page. */
const MiniLine = memo(function MiniLine({ onPage }: { onPage: (page: number) => void }) {
  const { story, look, drive, frame, front } = useScene();
  const { k } = frame;
  const mini = useMemo(() => miniOf(story), [story]);
  const motion = useMemo(() => {
    const begin = story.line[0][0];
    const drawn = follow(drive.intro, [0.3, 0, 0.98, 1]);
    // In the world's units, as the line itself.
    const world = Animated.add<number>(Animated.multiply<number>(follow(drive.s, story.spots.flatMap((spot, at) => [at, (spot - begin) * k])), drawn), new Animated.Value(begin * k));
    const [from, to] = [story.line[0][0], story.line[story.line.length - 1][0]];
    const x = world.interpolate({ inputRange: [from * k, to * k], outputRange: [MINI.left, MINI.right], extrapolate: 'clamp' });
    return {
      shown: follow(drive.intro, [0.1, 0, 0.4, 1]),
      x,
      back: Animated.multiply<number>(x, new Animated.Value(-1)),
      y: world.interpolate({ ...samplesOf(story.line, k, mini.y), extrapolate: 'clamp' }),
    };
  }, [story, drive, k, mini]);
  const round = { fill: 'none', strokeLinecap: 'round', strokeLinejoin: 'round' } as const;
  return (
    <Animated.View style={{ opacity: motion.shown }}>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={`Part ${story.pages.indexOf(front) + 1} of ${story.pages.length}`}
        accessibilityHint="Tap to go to another"
        onPress={({ nativeEvent }) => onPage(pageAt(story, mini, nativeEvent.locationX))}
        style={{ width: MINI.width, height: MINI.height }}
      >
        <View pointerEvents="none" style={StyleSheet.absoluteFill}>
          <Svg width={MINI.width} height={MINI.height}>
            <Path d={mini.path} stroke={look.tone} strokeOpacity={0.38} strokeWidth={2} {...round} />
            <Circle cx={mini.end[0]} cy={mini.end[1]} r={3.5} stroke={look.tone} strokeOpacity={0.6} strokeWidth={2} fill={look.stage} />
          </Svg>
          <Animated.View style={[styles.miniWindow, { transform: [{ translateX: motion.x }] }]}>
            <Animated.View style={[styles.miniLine, { transform: [{ translateX: motion.back }] }]}>
              <Svg width={MINI.width} height={MINI.height}>
                <Path d={mini.path} stroke={look.tone} strokeWidth={2.5} {...round} />
              </Svg>
            </Animated.View>
          </Animated.View>
          <Animated.View style={[styles.miniDot, { backgroundColor: look.ink, transform: [{ translateX: motion.x }, { translateY: motion.y }] }]} />
        </View>
      </Pressable>
    </Animated.View>
  );
});

const SIGN = 104;
/** The app's sign, which the first line comes out of. */
function Sign() {
  const { drive, look } = useScene();
  return (
    <View pointerEvents="none" style={styles.sign}>
      <Moving by={drive.intro} style={[styles.signBox, { backgroundColor: look.tone }]} moves={{ opacity: [0.1, 1, 0.4, 0], scale: [0.05, 1, 0.4, 8] }}>
        <Svg width={SIGN} height={SIGN} viewBox="0 0 56 56" fill="none">
          <Path d="M13 39L23 29L31 34L42 19" stroke={look.onTone} strokeWidth={4.5} strokeLinecap="round" strokeLinejoin="round" />
        </Svg>
      </Moving>
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { overflow: 'hidden' },
  upon: { position: 'absolute', top: 0 },
  stage: { position: 'absolute', left: 0, right: 0, top: 0, borderBottomLeftRadius: RADIUS.ribbon, borderBottomRightRadius: RADIUS.ribbon },
  heads: { position: 'absolute', left: 0, right: 0 },
  headline: { position: 'absolute', left: 24, right: 20, top: 0 },
  note: { marginTop: 5, fontWeight: '500' },
  bar: { position: 'absolute', left: 12, right: 8, height: MINI.height, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  skip: { minWidth: 64, height: 48, paddingHorizontal: 14, alignItems: 'center', justifyContent: 'center' },
  skipName: { fontWeight: '500' },
  miniWindow: { position: 'absolute', left: -MINI.width, top: 0, width: MINI.width, height: MINI.height, overflow: 'hidden' },
  miniLine: { position: 'absolute', left: MINI.width, top: 0 },
  miniDot: { position: 'absolute', left: -5, top: -5, width: 10, height: 10, borderRadius: RADIUS.pill },
  sign: { ...StyleSheet.absoluteFillObject, alignItems: 'center', justifyContent: 'center' },
  signBox: { width: SIGN, height: SIGN, borderRadius: RADIUS.sheet, overflow: 'hidden' },
});

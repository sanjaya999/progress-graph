/**
 * The pages as one place that a finger and the Next button both move, on the native driver. The finger moves
 * a paging scroll view; Next lets a spring without a bounce take over and then puts the scroll view where
 * it ended. `place` reads whichever of the two leads, so nothing jumps when they change.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Animated, Platform } from 'react-native';
import type { NativeScrollEvent, NativeSyntheticEvent, ScrollView } from 'react-native';

import { SLIDE_SPRING } from '../../components/SlidingPill';
import { motionOff } from '../../lib/motion';

/** Still for this long with no finger on it, the pages have stopped. Android leaves them between two if a touch stopped them there. */
const STOPPED_MS = 160;
/** A page that was let go turns by itself, and says when it is done. A busy phone pauses on the way, which is no end, but not this long. */
const TURNING_MS = 900;
/** The scroll view says when it is there, but a busy phone says it late. What it was asked for before this is done by then. */
const LANDED_MS = 250;
/** A finger that went this far, in dp, turned the page. */
const FLICK = 40;

interface Options {
  width: number;
  count: number;
  /** The page to start with. */
  first: number;
}

export function usePages({ width, count, first }: Options) {
  const ref = useRef<ScrollView>(null);
  const [values] = useState(() => {
    const scroll = new Animated.Value(first * width);
    const spring = new Animated.Value(first * width);
    const isSprung = new Animated.Value(0);
    const place = Animated.add<number>(scroll, Animated.multiply<number>(isSprung, Animated.subtract<number>(spring, scroll)));
    return { scroll, spring, isSprung, place };
  });
  const s = useMemo(() => values.place.interpolate({ inputRange: [0, width], outputRange: [0, 1] }), [values, width]);

  /** The page in front, the one it last stood still at, and the two in sight while one turns. */
  const [front, setFront] = useState(first);
  const [rest, setRest] = useState(first);
  const [sight, setSight] = useState<readonly [number, number]>([first, first]);

  const at = useRef(first * width);
  /** Where it is going, or is. */
  const goal = useRef(first);
  const isSprung = useRef(false);
  const run = useRef(0);
  const landing = useRef<number | null>(null);
  const held = useRef({ touch: false, drag: false, turning: false });
  const dragFrom = useRef(0);
  const timers = useRef<{ stopped?: ReturnType<typeof setTimeout>; landed?: ReturnType<typeof setTimeout>; turned?: ReturnType<typeof setTimeout> }>({});
  useEffect(() => {
    const { current } = timers;
    return () => {
      clearTimeout(current.stopped);
      clearTimeout(current.landed);
      clearTimeout(current.turned);
    };
  }, []);

  const nearest = useCallback((place: number) => Math.max(0, Math.min(count - 1, Math.round(place / width))), [count, width]);

  /**
   * JavaScript does not see what the native side does to `scroll`, and a view that is drawn again is given
   * JavaScript's value. So whenever the pages stand still, it is told. Only where the scroll view surely is:
   * this also reaches the native side, and an old place there would leave the phone without its page.
   */
  const told = useRef(first * width);
  const sync = useCallback(() => {
    if (told.current === at.current) return;
    told.current = at.current;
    values.scroll.setValue(at.current);
  }, [values]);

  /** The scroll view leads again. */
  const release = useCallback((place: number) => {
    clearTimeout(timers.current.landed);
    landing.current = null;
    at.current = place;
    isSprung.current = false;
    sync();
    values.isSprung.setValue(0);
  }, [values, sync]);

  /** Puts the scroll view where the spring stopped, and hands over once it is there. */
  const land = useCallback(
    (place: number) => {
      if (Math.abs(at.current - place) < 1) return release(at.current);
      landing.current = place;
      ref.current?.scrollTo({ x: place, animated: false });
      timers.current.landed = setTimeout(() => release(place), LANDED_MS);
    },
    [release],
  );

  const goTo = useCallback(
    (page: number) => {
      const to = Math.max(0, Math.min(count - 1, page));
      goal.current = to;
      setFront(to);
      if (motionOff()) {
        run.current++;
        values.spring.stopAnimation();
        ref.current?.scrollTo({ x: to * width, animated: false });
        release(to * width);
        setRest(to);
        return;
      }
      setSight(([from, until]) => [Math.min(from, to), Math.max(until, to)]);
      if (!isSprung.current || landing.current !== null) {
        values.spring.setValue(landing.current ?? at.current);
        clearTimeout(timers.current.landed);
        landing.current = null;
        isSprung.current = true;
        values.isSprung.setValue(1);
      }
      const mine = ++run.current;
      Animated.spring(values.spring, { ...SLIDE_SPRING, toValue: to * width, restDisplacementThreshold: 0.4, restSpeedThreshold: 4 }).start(({ finished }) => {
        if (!finished || mine !== run.current) return;
        land(to * width);
        setRest(to);
        setSight([to, to]);
      });
    },
    [count, width, values, land, release],
  );

  const settleSoon = useCallback(() => {
    clearTimeout(timers.current.stopped);
    timers.current.stopped = setTimeout(() => {
      const { touch, drag, turning } = held.current;
      if (touch || drag || turning || isSprung.current) return;
      const page = nearest(at.current);
      if (Math.abs(at.current - page * width) >= 1) return goTo(page);
      sync();
      goal.current = page;
      setRest(page);
      setSight([page, page]);
    }, STOPPED_MS);
  }, [nearest, goTo, sync, width]);

  const onScroll = useMemo(
    () =>
      Animated.event([{ nativeEvent: { contentOffset: { x: values.scroll } } }], {
        useNativeDriver: true,
        listener: ({ nativeEvent }: NativeSyntheticEvent<NativeScrollEvent>) => {
          at.current = nativeEvent.contentOffset.x;
          if (isSprung.current) {
            if (landing.current !== null && Math.abs(at.current - landing.current) < 1) release(at.current);
            else return;
          }
          settleSoon();
          const page = nearest(at.current);
          goal.current = page;
          setFront(page);
          const place = at.current / width;
          // A pixel's rounding is not on its way anywhere.
          const from = Math.max(0, Math.floor(place + 0.01));
          const to = Math.min(count - 1, Math.ceil(place - 0.01));
          setSight((now) => (now[0] === from && now[1] === to ? now : [from, to]));
        },
      }),
    [values, width, count, nearest, settleSoon, release],
  );

  /** A finger takes over from the spring where it is. */
  const catchSpring = useCallback(() => {
    if (!isSprung.current || landing.current !== null) return;
    const mine = ++run.current;
    values.spring.stopAnimation((place) => {
      if (mine !== run.current) return;
      // How far the finger went meanwhile counts.
      const moved = held.current.drag ? at.current - dragFrom.current : 0;
      const to = Math.max(0, Math.min((count - 1) * width, place + moved));
      dragFrom.current += to - at.current;
      land(to);
    });
  }, [values, land, count, width]);

  const turned = () => {
    held.current.turning = false;
    settleSoon();
  };

  const pages = {
    ref,
    onScroll,
    horizontal: true,
    pagingEnabled: true,
    bounces: false,
    overScrollMode: 'never',
    showsHorizontalScrollIndicator: false,
    keyboardShouldPersistTaps: 'handled',
    scrollEventThrottle: 1,
    contentOffset: { x: first * width, y: 0 },
    onTouchStart: () => {
      // A new touch means the last drag is over, even if Android never said so.
      held.current = { touch: true, drag: false, turning: false };
      // iPhone's scroll view counts a drag from where the touch began.
      if (Platform.OS === 'ios') catchSpring();
    },
    onMomentumScrollEnd: turned,
    onTouchEnd: () => {
      held.current.touch = false;
      settleSoon();
    },
    onTouchCancel: () => {
      held.current.touch = false;
      settleSoon();
    },
    onScrollBeginDrag: ({ nativeEvent }: NativeSyntheticEvent<NativeScrollEvent>) => {
      held.current.drag = true;
      dragFrom.current = nativeEvent.contentOffset.x;
      catchSpring();
    },
    onScrollEndDrag: ({ nativeEvent }: NativeSyntheticEvent<NativeScrollEvent>) => {
      held.current.drag = false;
      held.current.turning = true;
      clearTimeout(timers.current.turned);
      timers.current.turned = setTimeout(turned, TURNING_MS);
      const way = nativeEvent.contentOffset.x - dragFrom.current;
      // Gone again before the spring was caught: the flick counts all the same.
      if (isSprung.current && Math.abs(way) > FLICK) goTo(goal.current + Math.sign(way));
      else settleSoon();
    },
  } as const;

  /** One further or back from where it is going, so a second tap counts while the page still turns. */
  const step = useCallback((by: number) => goTo(goal.current + by), [goTo]);

  /** There at once. */
  const jumpTo = useCallback(
    (page: number) => {
      run.current++;
      values.spring.stopAnimation();
      goal.current = page;
      ref.current?.scrollTo({ x: page * width, animated: false });
      release(page * width);
      setFront(page);
      setRest(page);
      setSight([page, page]);
    },
    [values, release, width],
  );

  return { s, place: values.place, scroll: values.scroll, front, rest, sight, goTo, step, jumpTo, pages };
}

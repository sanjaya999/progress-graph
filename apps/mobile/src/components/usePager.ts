/** Pages side by side that a finger turns, for a row of `TextTabs` above them. */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Animated, PanResponder } from 'react-native';
import type { NativeScrollEvent, NativeSyntheticEvent, ScrollView } from 'react-native';

import { motionOff } from '../lib/motion';

/** A finger that moves less is a tap. */
const DRAG_SLOP = 5;
/** Still for this long with no finger on it, the pager has stopped. */
const STOPPED_MS = 160;

/**
 * `page` is a page's width and `tab` that of one tab: dragging the tabs by their width turns a page.
 * Spread `pages` on an `Animated.ScrollView`, and `tabs` on the view around the tabs.
 */
export function usePager(page: number, count: number, tab: number) {
  const ref = useRef<ScrollView>(null);
  const [x] = useState(() => new Animated.Value(0));
  const at = useRef(0);
  /** The page in front, and the two in sight while one is turned. */
  const [index, setIndex] = useState(0);
  const [sight, setSight] = useState<readonly [number, number]>([0, 0]);

  const size = useRef({ page, count, tab });
  size.current = { page, count, tab };
  const scrollTo = useCallback((place: number, animated = true) => ref.current?.scrollTo({ x: place, animated: animated && !motionOff() }), []);
  const nearest = () => Math.max(0, Math.min(size.current.count - 1, Math.round(at.current / size.current.page)));

  // Where a tap sends it, until it is there or a finger takes over. A busy phone reports the way there so
  // late that it looks stopped.
  const aim = useRef<number | null>(null);

  // A touch while a page still slides can stop it halfway, and Android leaves it there.
  const held = useRef({ touch: false, drag: false, tabs: false });
  const stopped = useRef<ReturnType<typeof setTimeout>>();
  const settleSoon = useCallback(() => {
    clearTimeout(stopped.current);
    stopped.current = setTimeout(() => {
      const { touch, drag, tabs } = held.current;
      if (touch || drag || tabs) return;
      const place = (aim.current ?? nearest()) * size.current.page;
      if (Math.abs(at.current - place) >= 1) scrollTo(place);
    }, STOPPED_MS);
  }, [scrollTo]);
  useEffect(() => () => clearTimeout(stopped.current), []);
  const hold = useCallback(
    (by: 'touch' | 'drag' | 'tabs', on: boolean) => {
      // A new touch means the last drag is over, even if Android never said so.
      if (by === 'touch' && on) held.current.drag = false;
      if (on) aim.current = null;
      held.current[by] = on;
      if (!on) settleSoon();
    },
    [settleSoon],
  );

  const [onScroll] = useState(() =>
    Animated.event([{ nativeEvent: { contentOffset: { x } } }], {
      useNativeDriver: true,
      listener: ({ nativeEvent }: NativeSyntheticEvent<NativeScrollEvent>) => {
        at.current = nativeEvent.contentOffset.x;
        if (aim.current !== null && Math.abs(at.current - aim.current * size.current.page) < 1) aim.current = null;
        settleSoon();
        setIndex(nearest());
        const place = at.current / size.current.page;
        const last = size.current.count - 1;
        // A pixel's rounding is not on its way anywhere.
        const from = Math.max(0, Math.min(last, Math.floor(place + 0.01)));
        const to = Math.max(0, Math.min(last, Math.ceil(place - 0.01)));
        setSight((now) => (now[0] === from && now[1] === to ? now : [from, to]));
      },
    }),
  );

  // A new width, such as an unfolded phone, keeps the page.
  const indexRef = useRef(index);
  indexRef.current = index;
  useEffect(() => scrollTo((aim.current ?? indexRef.current) * page, false), [page, scrollTo]);

  const goTo = useCallback(
    (next: number) => {
      aim.current = next;
      scrollTo(next * size.current.page);
      // Once more if it does not arrive.
      settleSoon();
    },
    [scrollTo, settleSoon],
  );

  const pan = useMemo(() => {
    let from = 0;
    let to = 0;
    const settle = () => {
      hold('tabs', false);
      const now = size.current;
      goTo(Math.max(0, Math.min(now.count - 1, Math.round(to / now.page))));
    };
    return PanResponder.create({
      onMoveShouldSetPanResponder: (_, { dx, dy }) => Math.abs(dx) > DRAG_SLOP && Math.abs(dx) > Math.abs(dy),
      onPanResponderGrant: () => {
        hold('tabs', true);
        from = at.current;
        to = from;
      },
      onPanResponderMove: (_, { dx }) => {
        const now = size.current;
        to = Math.max(0, Math.min((now.count - 1) * now.page, from + (dx * now.page) / now.tab));
        scrollTo(to, false);
      },
      onPanResponderTerminationRequest: () => false,
      onPanResponderRelease: settle,
      onPanResponderTerminate: settle,
    });
  }, [hold, goTo, scrollTo]);

  const scroll = useMemo(() => ({ x, page }), [x, page]);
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
    // A tab tapped while the pages were still loading.
    onContentSizeChange: () => {
      if (aim.current !== null) scrollTo(aim.current * size.current.page, false);
    },
    onTouchStart: () => hold('touch', true),
    onTouchEnd: () => hold('touch', false),
    onTouchCancel: () => hold('touch', false),
    onScrollBeginDrag: () => hold('drag', true),
    onScrollEndDrag: () => hold('drag', false),
  } as const;
  return { index, sight, goTo, scroll, pages, tabs: pan.panHandlers };
}

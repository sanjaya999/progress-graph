/** Whether the water card is on the screen, from where it stands on the page and how far that is scrolled. */
import { useMemo, useRef, useState } from 'react';
import type { LayoutChangeEvent, LayoutRectangle, NativeScrollEvent, NativeSyntheticEvent } from 'react-native';

/** Spread `onScroll` and `onLayout` on the page. `place` takes the card's own layout, and that of the view around it, which the card's is measured from. */
export function useSight() {
  const [inSight, setInSight] = useState(false);
  const at = useRef({ scroll: 0, page: 0, around: 0, top: 0, height: 0 });
  const handlers = useMemo(() => {
    const look = () => {
      const { scroll, page, around, top, height } = at.current;
      const begins = around + top - scroll;
      setInSight(height > 0 && begins < page && begins + height > 0);
    };
    return {
      place: (what: 'around' | 'water', { y, height }: LayoutRectangle) => {
        Object.assign(at.current, what === 'around' ? { around: y } : { top: y, height });
        look();
      },
      onScroll: ({ nativeEvent }: NativeSyntheticEvent<NativeScrollEvent>) => {
        at.current.scroll = nativeEvent.contentOffset.y;
        look();
      },
      onLayout: ({ nativeEvent }: LayoutChangeEvent) => {
        at.current.page = nativeEvent.layout.height;
        look();
      },
    };
  }, []);
  return { inSight, ...handlers };
}

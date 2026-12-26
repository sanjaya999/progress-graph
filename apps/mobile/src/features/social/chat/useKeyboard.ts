import { useEffect, useState } from 'react';
import { Keyboard, LayoutAnimation, Platform } from 'react-native';
import type { KeyboardEvent } from 'react-native';

const SHOW = Platform.OS === 'ios' ? 'keyboardWillShow' : 'keyboardDidShow';
const HIDE = Platform.OS === 'ios' ? 'keyboardWillHide' : 'keyboardDidHide';

/** iOS moves the layout along with the keyboard. Android only tells once it has moved. */
function follow({ duration, easing }: KeyboardEvent) {
  if (Platform.OS !== 'ios' || !duration) return;
  LayoutAnimation.configureNext({ duration: Math.max(10, duration), update: { duration: Math.max(10, duration), type: LayoutAnimation.Types[easing] ?? 'keyboard' } });
}

/**
 * How much of a view that reaches the bottom of the screen the keyboard covers. `height` is that
 * view's own: where Android shrinks the window instead, the cover comes out as zero.
 */
export function useKeyboard(height: number): { isOpen: boolean; cover: number } {
  const [top, setTop] = useState<number | null>(null);
  useEffect(() => {
    const subscriptions = [
      Keyboard.addListener(SHOW, (event) => {
        follow(event);
        setTop(event.endCoordinates.screenY);
      }),
      Keyboard.addListener(HIDE, (event) => {
        follow(event);
        setTop(null);
      }),
    ];
    return () => subscriptions.forEach((subscription) => subscription.remove());
  }, []);
  return { isOpen: top !== null, cover: top === null || height === 0 ? 0 : Math.max(0, height - top) };
}

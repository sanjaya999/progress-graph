/** Movement the phone's "remove animations" setting can switch off. */
import { AccessibilityInfo, Animated } from 'react-native';

import { SLIDE_SPRING } from '../components/SlidingPill';

let still = false;
AccessibilityInfo.isReduceMotionEnabled().then((on) => { still = on; }, () => {});
AccessibilityInfo.addEventListener('reduceMotionChanged', (on) => { still = on; });

/** Whether things should take their place at once. Read it when a movement starts. */
export const motionOff = () => still;

/** Brings `value` to `toValue` with the app's spring, or at once when motion is off. Returns how to stop it. */
export function glide(value: Animated.Value, toValue: number): () => void {
  if (still) {
    value.setValue(toValue);
    return () => {};
  }
  const animation = Animated.spring(value, { ...SLIDE_SPRING, toValue });
  animation.start();
  return () => animation.stop();
}

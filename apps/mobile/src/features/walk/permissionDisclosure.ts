/**
 * Google Play wants the app to say what it collects, and get a yes, right before Android asks
 * for location or the step counter. Other builds go straight to Android's question.
 */
import { Alert } from 'react-native';

import { isPlayStoreBuild } from '../../lib/distribution';

function confirmDisclosure(title: string, message: string): Promise<boolean> {
  if (!isPlayStoreBuild) return Promise.resolve(true);
  return new Promise((resolve) => {
    let settled = false;
    const finish = (accepted: boolean) => {
      if (settled) return;
      settled = true;
      resolve(accepted);
    };
    Alert.alert(
      title,
      message,
      [
        { text: 'Not now', style: 'cancel', onPress: () => finish(false) },
        { text: 'Continue', onPress: () => finish(true) },
      ],
      { cancelable: true, onDismiss: () => finish(false) },
    );
  });
}

export function confirmLocationDisclosure(): Promise<boolean> {
  return confirmDisclosure(
    'Location for walks',
    'Progress Graph collects your location on the walk map and while you record, also with the screen off. It draws your route and measures distance. Walks are saved to your account.',
  );
}

export function confirmActivityDisclosure(): Promise<boolean> {
  return confirmDisclosure(
    'Step count',
    'Progress Graph collects your step count to show your day and your walks. Others see it only if you choose to share it.',
  );
}

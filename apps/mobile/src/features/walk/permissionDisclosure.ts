/**
 * Prominent in-app disclosures shown right before Android's runtime location
 * and step-counter prompts so users know what is collected and why.
 */
import { Alert } from 'react-native';

function confirmDisclosure(title: string, message: string): Promise<boolean> {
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
    'Location for walk routes',
    'Progress Graph uses your location only while you record a walk to map your route and distance. Location is not collected when you are not recording. Saved walks back up to your private account.',
  );
}

export function confirmActivityDisclosure(): Promise<boolean> {
  return confirmDisclosure(
    'Step counter for daily steps',
    'Progress Graph reads your phone’s step counter to track your daily steps and walk step counts. Weekly totals are only shared if you turn on step sharing.',
  );
}

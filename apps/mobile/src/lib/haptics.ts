import * as Haptics from 'expo-haptics';
import { Alert, Platform, ToastAndroid } from 'react-native';

export const haptics = {
  tap: () => void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {}),
  select: () => void Haptics.selectionAsync().catch(() => {}),
  success: () => void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {}),
  error: () => void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error).catch(() => {}),
};

/** iOS has no system toast: pass `alert` for messages that must not be lost there. */
export function toast(message: string, { alert = false }: { alert?: boolean } = {}): void {
  if (Platform.OS === 'android') ToastAndroid.show(message, ToastAndroid.SHORT);
  else if (alert) Alert.alert(message);
}

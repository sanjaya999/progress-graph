/**
 * What a call needs from Android: ringing outside the app, staying alive in the background, where it
 * is heard, and showing over the lock screen.
 *
 * Only Android has a native side. Elsewhere every call does nothing.
 */
import { requireOptionalNativeModule } from 'expo';
import type { NativeModule } from 'expo';

export interface RingingCall {
  callId: string;
  conversationId: string;
  title: string;
  video: boolean;
}

export type AudioRouteType = 'bluetooth' | 'wired' | 'earpiece' | 'speaker';

export interface AudioRoutes {
  current: AudioRouteType | null;
  routes: Array<{ type: AudioRouteType; name: string | null }>;
}

export interface CallAction {
  /** `show` opens a ringing call, `open` the running one. */
  type: 'answer' | 'show' | 'open' | 'hangUp';
  callId: string | null;
}

export interface OngoingCall {
  title: string;
  video: boolean;
  answeredAt: number | null;
  /** The camera is on, so it needs to be allowed in the background. */
  camera: boolean;
}

declare class CallServiceNative extends NativeModule<{
  onAction: (action: CallAction) => void;
  onRoutes: (routes: AudioRoutes) => void;
  /** An ordinary phone call began or ended during this call. */
  onPhoneCall: (event: { on: boolean }) => void;
}> {
  showIncoming(call: RingingCall & { until: number }): void;
  ringInApp(call: RingingCall & { until: number }): void;
  stopRinging(): void;
  getRinging(): RingingCall | null;
  takeAction(): CallAction | null;
  setRingback(on: boolean): void;
  showOngoing(call: OngoingCall): Promise<void>;
  stopOngoing(): Promise<void>;
  startAudio(video: boolean): void;
  stopAudio(): void;
  getRoutes(): AudioRoutes;
  chooseRoute(type: AudioRouteType): void;
  setProximity(on: boolean): void;
  isStrained(): boolean;
  callScreenShown(): void;
  callScreenGone(): void;
}

/** Null on iOS and in builds without the module. */
export const callService = requireOptionalNativeModule<CallServiceNative>('CallService');

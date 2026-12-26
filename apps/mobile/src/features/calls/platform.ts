/** WebRTC, the microphone and the camera on a phone. The library loads with the first call. */
import type { CallConnection, CallPlatform, CallStream, CallTrack, IceServer } from '@progress-graph/core';
import { PermissionsAndroid, Platform } from 'react-native';
import type { Permission } from 'react-native';
import type { MediaStream, MediaStreamTrack } from 'react-native-webrtc';

type WebRTC = typeof import('react-native-webrtc');

// eslint-disable-next-line @typescript-eslint/no-require-imports -- its native side starts threads on import
const webrtc = () => require('react-native-webrtc') as WebRTC;

export const videoView = () => webrtc().RTCView;

export type Facing = 'user' | 'environment';

let facing: Facing = 'user';
/** The camera in use, or the one that will be. The front one is shown as a mirror. */
export const cameraFacing = () => facing;

/** A captured track comes in a stream of its own, which is what a view draws. */
const streams = new WeakMap<object, MediaStream>();

/** What `RTCView` draws, or undefined when there is nothing. */
export const streamUrl = (stream: CallStream | null): string | undefined => (stream as unknown as MediaStream | null)?.toURL();
export const trackUrl = (track: CallTrack | null): string | undefined => (track ? streams.get(track)?.toURL() : undefined);

async function allow(permission: Permission): Promise<void> {
  if (Platform.OS !== 'android') return;
  if ((await PermissionsAndroid.request(permission)) !== PermissionsAndroid.RESULTS.GRANTED) throw new Error('Not allowed');
}

async function capture(constraints: Parameters<WebRTC['mediaDevices']['getUserMedia']>[0]): Promise<CallTrack> {
  const stream = await webrtc().mediaDevices.getUserMedia(constraints);
  const [track] = stream.getTracks();
  if (!track) throw new Error('Nothing to record');
  streams.set(track, stream);
  return track as unknown as CallTrack;
}

const picture = (next: Facing) => ({ facingMode: next, width: 1280, height: 720, frameRate: 30 });

export const platform: Omit<CallPlatform, 'schedule' | 'now'> = {
  connect(iceServers: IceServer[]) {
    // The library rewrites what it is given.
    const config = {
      iceServers: iceServers.map((server) => ({ ...server })),
      bundlePolicy: 'max-bundle',
      // Finds new ways through when the phone moves from Wi-Fi to mobile data.
      continualGatheringPolicy: 'gather_continually',
    };
    const { RTCPeerConnection } = webrtc();
    return new RTCPeerConnection(config as unknown as ConstructorParameters<typeof RTCPeerConnection>[0]) as unknown as CallConnection;
  },

  createStream: () => new (webrtc().MediaStream)(undefined) as unknown as CallStream,

  async openMicrophone() {
    await allow(PermissionsAndroid.PERMISSIONS.RECORD_AUDIO);
    return capture({ audio: true });
  },

  async openCamera(choice, current) {
    const next = (choice as Facing | undefined) ?? facing;
    if (current) {
      // A phone with one camera refuses, and keeps the one it has.
      await (current as unknown as MediaStreamTrack).applyConstraints(picture(next)).then(
        () => {
          facing = next;
        },
        () => {},
      );
      return current;
    }
    await allow(PermissionsAndroid.PERMISSIONS.CAMERA);
    const track = await capture({ video: picture(next) });
    facing = next;
    return track;
  },

  closeTrack(track) {
    // Stopping turns the camera light off; releasing frees it.
    (track as unknown as MediaStreamTrack).stop();
    streams.get(track)?.release();
    streams.delete(track);
  },
};

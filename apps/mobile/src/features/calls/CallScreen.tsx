/** The call on the whole screen: ringing, talking and the moment after. */
import { callLine } from '@progress-graph/core';
import type { CallView } from '@progress-graph/core';
import { useKeepAwake } from 'expo-keep-awake';
import { StatusBar } from 'expo-status-bar';
import { Bluetooth, ChevronDown, Ear, Headphones, Mic, MicOff, Phone, PhoneOff, ShieldAlert, SwitchCamera, Video, VideoOff, Volume2 } from 'lucide-react-native';
import type { LucideIcon } from 'lucide-react-native';
import { useEffect, useState } from 'react';
import { AccessibilityInfo, Linking, Pressable, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import type { AudioRoutes, AudioRouteType } from '../../../modules/call-service';
import { T } from '../../components/ui';
import { useChat, useSocialStatus } from '../../lib/social';
import type { Chat } from '../../lib/social';
import { GUTTER, RADIUS, SPACE } from '../../lib/tokens';
import { ChatFace } from '../social/Face';
import { answer, chooseSound, flip, hangUp, minimize, toggleAudio, toggleVideo, useCall } from './call';
import { CallKey } from './CallKey';
import { CALL } from './look';
import { trackUrl } from './platform';
import { OwnTile, PeerTile, SelfPicture, SpeakingFace } from './Tiles';
import type { Person } from './Tiles';

/** The buttons leave a full-screen picture alone after this long. */
const HIDE_MS = 5_000;

const SOUNDS: Record<AudioRouteType, { label: string; icon: LucideIcon }> = {
  earpiece: { label: 'Phone', icon: Ear },
  speaker: { label: 'Speaker', icon: Volume2 },
  bluetooth: { label: 'Bluetooth', icon: Bluetooth },
  wired: { label: 'Headset', icon: Headphones },
};

/** Redraws every second while the time runs. */
function useLine(view: CallView): string {
  const [now, setNow] = useState(Date.now);
  const isRunning = view.phase === 'active';
  useEffect(() => {
    if (!isRunning) return;
    setNow(Date.now());
    const timer = setInterval(() => setNow(Date.now()), 1_000);
    return () => clearInterval(timer);
  }, [isRunning]);
  return callLine(view, now);
}

const nameIn = (chat: Chat | null, userId: string): Person =>
  chat?.others.find(({ person }) => person.id === userId)?.person ?? { name: 'Someone', avatarUrl: null };

export function CallScreen({ view }: { view: CallView }) {
  const { title, facing, isAnswering, sound } = useCall();
  const chat = useChat(view.conversationId);
  const status = useSocialStatus();
  const insets = useSafeAreaInsets();
  const [size, setSize] = useState({ width: 0, height: 0 });
  const [isHidden, setIsHidden] = useState(false);
  const line = useLine(view);

  const name = chat?.title || title || 'Call';
  const [first] = view.peers;
  const isAlone = view.peers.length <= 1;
  const isPicture = isAlone && Boolean(first?.video);
  /** Before anyone is connected, the chat knows whose key changed. */
  const isKeyChanged = first ? first.trust === 'changed' : chat?.kind === 'dm' && Boolean(chat.others[0]?.keyChanged);
  const isGrid = view.peers.length > 1;
  const ownUrl = trackUrl(view.camera);
  const isMirror = facing === 'user';
  const me: Person = status.state === 'ready' ? status.me : { name: 'You', avatarUrl: null };

  useEffect(() => {
    if (!isPicture) {
      setIsHidden(false);
      return;
    }
    if (isHidden) return;
    let isCurrent = true;
    const timer = setTimeout(() => {
      // Someone who listens to the screen needs the buttons to stay.
      void AccessibilityInfo.isScreenReaderEnabled().then((isOn) => {
        if (isCurrent && !isOn) setIsHidden(true);
      });
    }, HIDE_MS);
    return () => {
      isCurrent = false;
      clearTimeout(timer);
    };
  }, [isPicture, isHidden]);

  const isIncoming = view.phase === 'incoming' && !isAnswering;
  const isTalking = view.phase !== 'incoming' && view.phase !== 'ended';
  const top = insets.top + 64;
  const bottom = isHidden ? insets.bottom : insets.bottom + 124;

  return (
    <View style={styles.screen} onLayout={({ nativeEvent: { layout } }) => setSize({ width: layout.width, height: layout.height })}>
      <StatusBar style="light" />
      {isTalking && (view.video || view.peers.some((peer) => peer.video)) ? <StayAwake /> : null}

      {isGrid ? (
        <Grid view={view} chat={chat} me={me} ownUrl={ownUrl} mirror={isMirror} top={top} bottom={insets.bottom + 124} />
      ) : (
        <Pressable
          style={StyleSheet.absoluteFill}
          disabled={!isPicture}
          onPress={() => setIsHidden((was) => !was)}
          accessibilityLabel={isPicture ? (isHidden ? 'Show buttons' : 'Hide buttons') : undefined}
        >
          {isPicture && first ? (
            <PeerTile peer={first} person={nameIn(chat, first.userId)} faceSize={0} named={false} />
          ) : (
            <View style={[styles.center, { paddingTop: insets.top, paddingBottom: insets.bottom + 124 }]}>
              {first || !chat ? (
                <SpeakingFace person={first ? nameIn(chat, first.userId) : { name, avatarUrl: null }} size={132} speaking={Boolean(first?.speaking)} />
              ) : (
                <ChatFace chat={chat} size={132} on={CALL.back} />
              )}
              <T variant="title" color={CALL.ink} numberOfLines={2} style={styles.name}>
                {name}
              </T>
              <T variant="body" color={CALL.ink2} accessibilityLiveRegion={view.phase === 'active' ? 'none' : 'polite'} style={{ textAlign: 'center' }}>
                {isAnswering ? 'Connecting' : line}
              </T>
              {isKeyChanged && view.phase !== 'ended' ? <KeyChanged /> : null}
              {first && !first.audio ? (
                <T variant="caption" color={CALL.ink2}>
                  Muted
                </T>
              ) : null}
            </View>
          )}
        </Pressable>
      )}

      {!isGrid && ownUrl && size.width ? <SelfPicture url={ownUrl} mirror={isMirror} area={{ ...size, top: isHidden ? insets.top : top, bottom }} /> : null}

      {isHidden ? null : (
        <View style={[styles.top, { paddingTop: insets.top + SPACE.sm }]} pointerEvents="box-none">
          {isTalking ? <CallKey icon={ChevronDown} label="Back to the app" size={44} onPress={minimize} /> : <View style={{ width: 44 }} />}
          {isPicture || isGrid ? (
            <View style={{ flex: 1, alignItems: 'center' }}>
              <T variant="strong" color={CALL.ink} numberOfLines={1}>
                {name}
              </T>
              <T variant="caption" color={CALL.ink2} numberOfLines={1}>
                {line}
              </T>
            </View>
          ) : (
            <View style={{ flex: 1 }} />
          )}
          {isTalking && view.video ? <CallKey icon={SwitchCamera} label="Switch camera" size={44} onPress={() => void flip()} /> : <View style={{ width: 44 }} />}
        </View>
      )}

      {isHidden ? null : (
        <View style={[styles.bottom, { paddingBottom: insets.bottom + SPACE.xl }]} pointerEvents="box-none">
          {isIncoming ? (
            <Incoming isVideo={view.isVideo} />
          ) : isTalking || isAnswering ? (
            <>
              <Refusal view={view} />
              {view.isCameraOffered && view.phase !== 'starting' && !view.isCameraBlocked ? (
                <Pressable accessibilityRole="button" onPress={() => void toggleVideo()} style={({ pressed }) => [styles.pill, styles.offer, pressed && styles.pressed]}>
                  <Video size={18} color={CALL.inkOn} strokeWidth={2} />
                  <T variant="label" color={CALL.inkOn}>
                    Turn on camera
                  </T>
                </Pressable>
              ) : null}
              <Keys view={view} sound={sound} disabled={isAnswering} />
            </>
          ) : null}
        </View>
      )}
    </View>
  );
}

/** Nothing connects to them until it is compared and accepted in their profile. */
function KeyChanged() {
  return (
    <View style={styles.warning}>
      <ShieldAlert size={16} color={CALL.ink} strokeWidth={2} />
      <T variant="label" color={CALL.ink} style={{ flexShrink: 1 }}>
        Security code changed. Compare it in their profile.
      </T>
    </View>
  );
}

function StayAwake() {
  useKeepAwake('call');
  return null;
}

function Incoming({ isVideo }: { isVideo: boolean }) {
  return (
    <View style={{ gap: SPACE.xl, alignItems: 'center' }}>
      {isVideo ? (
        <Pressable accessibilityRole="button" onPress={() => void answer(false)} hitSlop={8} style={({ pressed }) => [styles.pill, pressed && styles.pressed]}>
          <T variant="label" color={CALL.ink}>
            Answer without camera
          </T>
        </Pressable>
      ) : null}
      <View style={styles.answers}>
        <CallKey icon={PhoneOff} label="Decline" caption="Decline" size={72} fill={CALL.end} onPress={hangUp} />
        <CallKey icon={isVideo ? Video : Phone} label="Answer" caption="Answer" size={72} fill={CALL.answer} onPress={() => void answer(isVideo)} />
      </View>
    </View>
  );
}

function Keys({ view, sound, disabled }: { view: CallView; sound: AudioRoutes; disabled: boolean }) {
  const [isChoosing, setIsChoosing] = useState(false);
  const isBusy = disabled || view.phase === 'starting';
  const { current, routes } = sound;
  const isSimple = routes.every(({ type }) => type === 'earpiece' || type === 'speaker');
  const { icon, label } = SOUNDS[current ?? 'earpiece'];

  function changeSound() {
    if (!isSimple) setIsChoosing((was) => !was);
    else chooseSound(current === 'speaker' ? 'earpiece' : 'speaker');
  }

  return (
    <View style={{ gap: SPACE.lg }}>
      {isChoosing ? (
        <View style={styles.sounds}>
          {routes.map((route) => (
            <Pressable
              key={route.type}
              accessibilityRole="radio"
              accessibilityState={{ checked: route.type === current }}
              onPress={() => {
                chooseSound(route.type);
                setIsChoosing(false);
              }}
              style={({ pressed }) => [styles.pill, route.type === current && { backgroundColor: CALL.keyOn }, pressed && styles.pressed]}
            >
              <T variant="label" color={route.type === current ? CALL.inkOn : CALL.ink} numberOfLines={1}>
                {route.name ?? SOUNDS[route.type].label}
              </T>
            </Pressable>
          ))}
        </View>
      ) : null}
      <View style={styles.keys}>
        <CallKey icon={view.audio ? Mic : MicOff} label={view.audio ? 'Mute' : 'Unmute'} on={!view.audio} disabled={isBusy} onPress={toggleAudio} />
        <CallKey
          icon={view.video ? Video : VideoOff}
          label={view.video ? 'Turn camera off' : 'Turn camera on'}
          on={view.video}
          disabled={isBusy}
          onPress={() => void toggleVideo()}
        />
        {routes.length > 1 ? (
          <CallKey
            icon={isSimple ? Volume2 : icon}
            label={isSimple ? 'Speaker' : `Sound: ${label}`}
            on={isSimple ? current === 'speaker' : isChoosing}
            onPress={changeSound}
          />
        ) : null}
        <CallKey icon={PhoneOff} label="End call" fill={CALL.end} onPress={hangUp} />
      </View>
    </View>
  );
}

function Refusal({ view }: { view: CallView }) {
  const what = view.isMicrophoneBlocked ? (view.isCameraBlocked ? 'Microphone and camera' : 'Microphone') : view.isCameraBlocked ? 'Camera' : null;
  if (!what || view.phase === 'starting') return null;
  return (
    <Pressable accessibilityRole="button" onPress={() => void Linking.openSettings()} style={({ pressed }) => [styles.pill, styles.refusal, pressed && styles.pressed]}>
      <T variant="label" color={CALL.ink}>
        {what} not allowed · Settings
      </T>
    </Pressable>
  );
}

/** Two to five others and this person: two columns, or one above the other for few. */
function Grid({
  view,
  chat,
  me,
  ownUrl,
  mirror,
  top,
  bottom,
}: {
  view: CallView;
  chat: Chat | null;
  me: Person;
  ownUrl?: string;
  mirror: boolean;
  top: number;
  bottom: number;
}) {
  const rows = Math.ceil((view.peers.length + 1) / 2);
  const isOdd = (view.peers.length + 1) % 2 === 1;
  return (
    <View style={[styles.grid, { paddingTop: top, paddingBottom: bottom }]}>
      {view.peers.map((peer, index) => (
        // With an odd number, the first one has a row alone.
        <View key={`${peer.userId}:${peer.deviceId}`} style={{ width: isOdd && index === 0 ? '100%' : '50%', height: `${100 / rows}%`, padding: 2 }}>
          <PeerTile peer={peer} person={nameIn(chat, peer.userId)} faceSize={72} named />
        </View>
      ))}
      <View style={{ width: '50%', height: `${100 / rows}%`, padding: 2 }}>
        <OwnTile url={ownUrl} mirror={mirror} person={me} muted={!view.audio} faceSize={72} />
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: CALL.back },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: SPACE.sm, paddingHorizontal: GUTTER },
  name: { textAlign: 'center', marginTop: SPACE.lg },
  top: { position: 'absolute', left: 0, right: 0, top: 0, flexDirection: 'row', alignItems: 'center', gap: SPACE.sm, paddingHorizontal: SPACE.lg },
  bottom: { position: 'absolute', left: 0, right: 0, bottom: 0, alignItems: 'center', gap: SPACE.lg, paddingHorizontal: GUTTER },
  keys: { flexDirection: 'row', justifyContent: 'center', gap: SPACE.xl },
  answers: { flexDirection: 'row', justifyContent: 'center', gap: 96 },
  sounds: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'center', gap: SPACE.sm },
  pill: { minHeight: 44, justifyContent: 'center', paddingHorizontal: SPACE.lg, borderRadius: RADIUS.pill, backgroundColor: CALL.key },
  refusal: { alignSelf: 'center' },
  offer: { flexDirection: 'row', alignItems: 'center', gap: SPACE.sm, backgroundColor: CALL.keyOn },
  warning: { flexDirection: 'row', alignItems: 'center', gap: SPACE.sm, marginTop: SPACE.sm, paddingHorizontal: SPACE.lg, paddingVertical: SPACE.sm, borderRadius: RADIUS.pill, backgroundColor: CALL.end },
  pressed: { opacity: 0.7 },
  grid: { flex: 1, flexDirection: 'row', flexWrap: 'wrap' },
});

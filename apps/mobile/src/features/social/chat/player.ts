/** Plays one voice note at a time. Rows of other notes never redraw while one plays. */
import { Audio } from 'expo-av';
import { useSyncExternalStore } from 'react';

const RATES = [1, 1.5, 2] as const;
const TICK_MS = 80;

export interface Playback {
  id: string | null;
  playing: boolean;
  /** Seconds. */
  position: number;
  rate: number;
}

const STOPPED: Playback = { id: null, playing: false, position: 0, rate: 1 };

let state: Playback = STOPPED;
let sound: Audio.Sound | null = null;
/** Rises with every start and stop, so a file that opens late is dropped. */
let turn = 0;
const listeners = new Set<() => void>();

function set(next: Partial<Playback>) {
  state = { ...state, ...next };
  for (const listener of listeners) listener();
}

/** Lets go of the file. The next note keeps the chosen speed. */
export async function stopVoice(): Promise<void> {
  turn++;
  const old = sound;
  sound = null;
  if (state.id) set({ id: null, playing: false, position: 0 });
  await old?.unloadAsync().catch(() => {});
}

export async function toggleVoice(id: string, uri: string): Promise<void> {
  if (state.id === id && sound) {
    if (state.playing) await sound.pauseAsync();
    else await sound.playAsync();
    return;
  }
  const isOpening = state.id === id;
  await stopVoice();
  if (isOpening) return;
  const mine = ++turn;
  set({ id, playing: true, position: 0 });
  try {
    await Audio.setAudioModeAsync({
      allowsRecordingIOS: false,
      playsInSilentModeIOS: true,
      shouldDuckAndroid: true,
      playThroughEarpieceAndroid: false,
      staysActiveInBackground: false,
    });
    const made = await Audio.Sound.createAsync(
      { uri },
      { shouldPlay: true, rate: state.rate, shouldCorrectPitch: true, progressUpdateIntervalMillis: TICK_MS },
      (status) => {
        if (mine !== turn || !status.isLoaded) return;
        if (status.didJustFinish) void stopVoice();
        else set({ playing: status.shouldPlay, position: status.positionMillis / 1000 });
      },
    );
    if (mine === turn) sound = made.sound;
    else await made.sound.unloadAsync();
  } catch (error) {
    if (mine === turn) set({ id: null, playing: false, position: 0 });
    throw error;
  }
}

export function seekVoice(id: string, seconds: number): void {
  if (state.id !== id || !sound) return;
  set({ position: seconds });
  sound.setPositionAsync(seconds * 1000).catch(() => {});
}

export function nextRate(): void {
  const rate = RATES[(RATES.findIndex((known) => known === state.rate) + 1) % RATES.length];
  set({ rate });
  sound?.setRateAsync(rate, true).catch(() => {});
}

const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
};

/** This note's playback, or null while another or none plays. */
export const usePlayback = (id: string): Playback | null => useSyncExternalStore(subscribe, () => (state.id === id ? state : null));

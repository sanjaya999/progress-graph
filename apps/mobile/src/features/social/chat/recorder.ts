/** Records one voice note at a time, at the low rate that keeps it small. */
import { MEDIA_LIMITS } from '@progress-graph/core';
import { Audio } from 'expo-av';
import * as FileSystem from 'expo-file-system';
import { useSyncExternalStore } from 'react';

import type { Attachment } from '../../../lib/social';
import { loudness, waveform } from '../geometry';
import { stopVoice } from './player';

const { bitRate, maxSeconds } = MEDIA_LIMITS.voice;
const TICK_MS = 100;
/** Speech needs no more, and AAC at this bit rate sounds best near it. */
const SAMPLE_RATE = 16_000;
/** Shorter than this is a slip of the finger. */
const MIN_SECONDS = 0.7;
const LIVE_BARS = 40;

const FORMAT: Audio.RecordingOptions = {
  isMeteringEnabled: true,
  android: {
    extension: '.m4a',
    outputFormat: Audio.AndroidOutputFormat.MPEG_4,
    audioEncoder: Audio.AndroidAudioEncoder.AAC,
    sampleRate: SAMPLE_RATE,
    numberOfChannels: 1,
    bitRate,
  },
  ios: {
    extension: '.m4a',
    outputFormat: Audio.IOSOutputFormat.MPEG4AAC,
    audioQuality: Audio.IOSAudioQuality.LOW,
    sampleRate: SAMPLE_RATE,
    numberOfChannels: 1,
    bitRate,
    linearPCMBitDepth: 16,
    linearPCMIsBigEndian: false,
    linearPCMIsFloat: false,
  },
  web: {},
};

export interface Live {
  seconds: number;
  /** The newest loudness readings, 0 to 31, oldest first. */
  bars: readonly number[];
}

const SILENT: Live = { seconds: 0, bars: [] };
let live: Live = SILENT;
const listeners = new Set<() => void>();
function show(next: Live) {
  live = next;
  for (const listener of listeners) listener();
}
const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
};
export const useLive = (): Live => useSyncExternalStore(subscribe, () => live);

let recording: Audio.Recording | null = null;
let levels: number[] = [];
/** The system allows one recorder, so every start and stop waits for the one before. */
let queue: Promise<unknown> = Promise.resolve();
function inTurn<T>(task: () => Promise<T>): Promise<T> {
  const next = queue.then(task, task);
  queue = next.catch(() => {});
  return next;
}

const release = () => Audio.setAudioModeAsync({ allowsRecordingIOS: false, playsInSilentModeIOS: true }).catch(() => {});

async function deleteFile(ended: Audio.Recording): Promise<void> {
  const uri = ended.getURI();
  if (uri) await FileSystem.deleteAsync(uri, { idempotent: true }).catch(() => {});
}

/** False when the phone had to ask first: the press that asked is over by then. */
export function startRecording(onLimit: () => void): Promise<boolean> {
  return inTurn(async () => {
    const known = await Audio.getPermissionsAsync();
    if (!known.granted) {
      const asked = await Audio.requestPermissionsAsync();
      if (!asked.granted) throw new Error('Microphone access is off. Allow it in your phone’s settings.');
      return false;
    }
    await stopVoice();
    await Audio.setAudioModeAsync({ allowsRecordingIOS: true, playsInSilentModeIOS: true });
    levels = [];
    show(SILENT);
    const next = new Audio.Recording();
    let isFull = false;
    next.setProgressUpdateInterval(TICK_MS);
    next.setOnRecordingStatusUpdate((status) => {
      if (!status.isRecording || recording !== next) return;
      const seconds = status.durationMillis / 1000;
      levels.push(loudness(status.metering ?? -160));
      show({ seconds, bars: levels.slice(-LIVE_BARS).map((level) => Math.round(level * 31)) });
      if (seconds >= maxSeconds && !isFull) {
        isFull = true;
        onLimit();
      }
    });
    try {
      await next.prepareToRecordAsync(FORMAT);
      await next.startAsync();
    } catch {
      await next.stopAndUnloadAsync().catch(() => {});
      await deleteFile(next);
      await release();
      throw new Error('Can’t record right now. Another app may be using the microphone.');
    }
    recording = next;
    return true;
  });
}

/** Ends the recording. Null when there was none, it was too short, or `keep` is false. */
export function stopRecording(keep: boolean): Promise<Attachment | null> {
  return inTurn(async () => {
    const ended = recording;
    recording = null;
    if (!ended) return null;
    const { seconds } = live;
    await ended.stopAndUnloadAsync().catch(() => {});
    await release();
    const uri = ended.getURI();
    if (!keep || !uri || seconds < MIN_SECONDS) {
      await deleteFile(ended);
      return null;
    }
    return { uri, kind: 'voice', mime: 'audio/mp4', seconds: Math.min(maxSeconds, Math.round(seconds * 10) / 10), waveform: waveform(levels) };
  });
}

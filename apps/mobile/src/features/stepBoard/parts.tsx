/** What the Walk page and Compare share of the weekly steps. */
import type { StepBoard } from '@progress-graph/core';
import { useFocusEffect } from 'expo-router';
import { useCallback } from 'react';
import { AppState, PermissionsAndroid, Platform, Pressable, StyleSheet, View } from 'react-native';

import { WalkTracker } from '../../../modules/walk-tracker';
import { T } from '../../components/ui';
import { stepBoard } from '../../lib/stepBoard';
import { useTheme, useTint } from '../../lib/theme';
import { quietLook } from '../../lib/tint';
import { RADIUS, SPACE } from '../../lib/tokens';
import { ordinal } from '../social/compare/standing';

export const SHARES_STEPS = 'Everyone sees your first name, last initial and weekly steps.';

export interface Placed {
  name: string;
  avatarUrl: string | null;
  steps: number;
  rank: number;
  isMe: boolean;
}

const steps = (count: number) => count.toLocaleString('en-US');

/** Sends what is due, so the reader's own number is as new as it can be, then reads. */
export async function reloadBoard(): Promise<void> {
  await stepBoard.send();
  await stepBoard.refresh();
}

/** Reads the list again whenever this screen comes to the front. */
export function useFreshBoard(): void {
  useFocusEffect(
    useCallback(() => {
      void reloadBoard();
      const sub = AppState.addEventListener('change', (state) => {
        if (state === 'active') void reloadBoard();
      });
      return () => sub.remove();
    }, []),
  );
}

/** Joining without the step counter would show 0, so ask for it first. Refusing still joins. */
export async function joinBoard(): Promise<void> {
  if (Platform.OS === 'android' && WalkTracker.available) {
    const { hasStepSensor, activityRecognition } = await WalkTracker.getPermissionsStatus();
    if (hasStepSensor && !activityRecognition) await PermissionsAndroid.request(PermissionsAndroid.PERMISSIONS.ACTIVITY_RECOGNITION);
  }
  await stepBoard.join();
}

export const placeLabel = ({ name, steps: count, rank, isMe }: Placed) => `${ordinal(rank)}, ${isMe ? 'You' : name}, ${steps(count)} steps`;

/** Friends as rows. */
export const friendRows = (rows: StepBoard['thisWeek'], myId: string): Placed[] =>
  rows.map(({ person, steps: count, rank }) => ({ name: person.name, avatarUrl: person.avatarUrl, steps: count, rank, isMe: person.id === myId }));

/** A card's button, strong or quiet. */
export function CardButton({ label, isBusy = false, isQuiet = false, onPress }: { label: string; isBusy?: boolean; isQuiet?: boolean; onPress: () => void }) {
  const { colors } = useTheme();
  const tint = useTint();
  const quiet = quietLook(colors);
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ disabled: isBusy, busy: isBusy }}
      disabled={isBusy}
      onPress={onPress}
      style={({ pressed }) => [styles.button, { backgroundColor: isQuiet ? quiet.fill : tint.tone, opacity: pressed || isBusy ? 0.7 : 1 }]}
    >
      <T maxFontSizeMultiplier={1.2} color={isQuiet ? quiet.ink : tint.onTone} style={styles.buttonName}>
        {label}
      </T>
    </Pressable>
  );
}

/** Joined, and nobody else to see yet. */
export function NobodyElse({ hasFriends, onAdd }: { hasFriends: boolean; onAdd: () => void }) {
  return (
    <View style={styles.nobody}>
      <T maxFontSizeMultiplier={1.3} style={styles.words}>
        {hasFriends ? 'No friend has joined yet' : 'No friends yet'}
      </T>
      {hasFriends ? null : <CardButton isQuiet label="Add friends" onPress={onAdd} />}
    </View>
  );
}

const styles = StyleSheet.create({
  button: { minHeight: 52, paddingHorizontal: SPACE.xxl, borderRadius: RADIUS.pill, alignItems: 'center', justifyContent: 'center' },
  buttonName: { fontSize: 16, lineHeight: 22, fontWeight: '700' },
  nobody: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: SPACE.md },
  words: { flexShrink: 1, fontSize: 16, lineHeight: 23 },
});

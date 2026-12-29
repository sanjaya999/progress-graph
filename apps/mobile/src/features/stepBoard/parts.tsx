/** What the Walk page and Compare share of the weekly steps. */
import { useFocusEffect } from 'expo-router';
import { useCallback } from 'react';
import { AppState, PermissionsAndroid, Platform, Pressable, View } from 'react-native';

import { WalkTracker } from '../../../modules/walk-tracker';
import { Button, Row, T } from '../../components/ui';
import { stepBoard } from '../../lib/stepBoard';
import { useTheme } from '../../lib/theme';
import { GUTTER, RADIUS, SPACE } from '../../lib/tokens';
import { ordinal } from '../social/compare/standing';
import { Face } from '../social/Face';

export const SHARES_STEPS = 'Everyone sees your first name, last initial and weekly steps.';

export interface Placed {
  name: string;
  avatarUrl: string | null;
  steps: number;
  rank: number;
  isMe: boolean;
  /** For reporting a stranger's name. */
  report?: string;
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

export function StepRow({ row, onPress }: { row: Placed; onPress?: () => void }) {
  const { colors, surfaces } = useTheme();
  const { isMe } = row;
  const background = isMe ? surfaces.sunken : 'transparent';
  return (
    <Pressable
      accessible
      accessibilityLabel={placeLabel(row)}
      accessibilityHint={onPress ? 'Report this name' : undefined}
      disabled={!onPress}
      onPress={onPress}
      android_ripple={{ color: colors.hairline }}
      style={{ paddingHorizontal: GUTTER, paddingVertical: SPACE.sm + 2, backgroundColor: background }}
    >
      <Row style={{ gap: SPACE.md }}>
        <T variant="strong" color={row.rank === 1 ? colors.ink : colors.ink2} maxFontSizeMultiplier={1.4} style={{ minWidth: 20, fontSize: 17, textAlign: 'center' }}>
          {row.rank}
        </T>
        {/* A photo's circle has the reader's row color, so a ring keeps it a circle there. */}
        <View style={{ margin: -2, borderWidth: 2, borderColor: isMe ? surfaces.canvas : 'transparent', borderRadius: RADIUS.pill }}>
          <Face person={row} size={40} />
        </View>
        <T variant="strong" numberOfLines={1} style={{ flex: 1, fontSize: 16 }}>
          {isMe ? 'You' : row.name}
        </T>
        <T variant="strong" style={{ fontSize: 17 }}>
          {steps(row.steps)}
        </T>
      </Row>
    </Pressable>
  );
}

/** Joined, and nobody else to see yet. */
export function NobodyElse({ hasFriends, onAdd }: { hasFriends: boolean; onAdd: () => void }) {
  return (
    <Row style={{ justifyContent: 'space-between', flexWrap: 'wrap', gap: SPACE.sm, paddingHorizontal: GUTTER, paddingVertical: SPACE.md }}>
      <T variant="label">{hasFriends ? 'No friend has joined yet' : 'No friends yet'}</T>
      {hasFriends ? null : <Button small variant="secondary" label="Add friends" onPress={onAdd} />}
    </Row>
  );
}

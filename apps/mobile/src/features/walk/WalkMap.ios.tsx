/** iOS stub: Walking tracker is Android-only for now. */
import { forwardRef, useImperativeHandle } from 'react';
import { View } from 'react-native';
import type { StyleProp, ViewStyle } from 'react-native';

import type { CleanPoint } from '../../lib/walk/types';

export const OPENFREEMAP_LIGHT = 'https://tiles.openfreemap.org/styles/positron';
export const OPENFREEMAP_DARK = 'https://tiles.openfreemap.org/styles/dark';
export const MAP_ATTRIBUTION = 'OpenFreeMap · OpenStreetMap';

type Lines = ReadonlyArray<ReadonlyArray<readonly [number, number]>>;

export interface WalkMapHandle {
  takeSnapshot: () => Promise<string | null>;
}

export interface WalkMapProps {
  points: readonly CleanPoint[];
  current?: { lat: number; lng: number } | null;
  around?: { lat: number; lng: number } | null;
  followCurrent?: boolean;
  showEndpoints?: boolean;
  spot?: { lat: number; lng: number } | null;
  past?: Lines;
  fresh?: Lines;
  kilometres?: ReadonlyArray<{ km: number; lat: number; lng: number }>;
  creditAbove?: number;
  onMapUnavailable?: (unavailable: boolean) => void;
  showWaitingLabel?: boolean;
  interactive?: boolean;
  style?: StyleProp<ViewStyle>;
}

export const WalkMap = forwardRef<WalkMapHandle, WalkMapProps>(function WalkMap({ style }, ref) {
  useImperativeHandle(ref, () => ({ takeSnapshot: async () => null }));
  return <View style={style} />;
});

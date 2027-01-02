/** A walk's route as a small picture for the list, from its short route: a line, and dashes where it was paused by hand. */
import { Footprints, Watch } from 'lucide-react-native';
import { memo, useMemo } from 'react';
import { StyleSheet, View } from 'react-native';
import Svg, { Path } from 'react-native-svg';

import { useTheme, useTint } from '../../lib/theme';
import { openLook } from '../../lib/tint';
import { RADIUS } from '../../lib/tokens';
import { decodeRoute } from '../../lib/walk/codec';
import { segmentBreaks, simplifyForDrawing } from '../../lib/walk/math';

const SIZE = 60;
/** What the route may take of it. */
const ROOM = 42;

export const RoutePreview = memo(function RoutePreview({ routeEncoded, isOwn }: { routeEncoded: string | null; isOwn: boolean }) {
  const tint = useTint();
  // In the plain theme the row has the card's own gray, so the picture takes a stronger one.
  const look = openLook(tint, useTheme().colors);
  const paths = useMemo(() => pathsOf(routeEncoded), [routeEncoded]);
  const Icon = isOwn ? Footprints : Watch;
  return (
    <View style={[styles.picture, { backgroundColor: look.fill }]}>
      {paths ? (
        <Svg width={SIZE} height={SIZE}>
          {paths.breaks ? <Path d={paths.breaks} fill="none" stroke={tint.tone} strokeOpacity={0.7} strokeWidth={1.8} strokeDasharray="1 4" strokeLinecap="round" /> : null}
          <Path d={paths.line} fill="none" stroke={tint.tone} strokeWidth={2.6} strokeLinecap="round" strokeLinejoin="round" />
        </Svg>
      ) : (
        <Icon size={24} color={tint.tone} strokeWidth={1.8} />
      )}
    </View>
  );
});

function pathsOf(encoded: string | null): { line: string; breaks: string } | null {
  if (!encoded) return null;
  let points;
  try {
    points = simplifyForDrawing(decodeRoute(encoded), 0.00005, 120);
  } catch {
    return null;
  }
  if (points.length < 2) return null;
  const [lats, lngs] = [points.map(({ lat }) => lat), points.map(({ lng }) => lng)];
  const [south, north, west, east] = [Math.min(...lats), Math.max(...lats), Math.min(...lngs), Math.max(...lngs)];
  const narrow = Math.max(0.1, Math.cos((((south + north) / 2) * Math.PI) / 180));
  const scale = ROOM / Math.max(1e-5, (east - west) * narrow, north - south);
  const at = ({ lat, lng }: { lat: number; lng: number }) =>
    `${(SIZE / 2 + (lng - (west + east) / 2) * narrow * scale).toFixed(1)} ${(SIZE / 2 - (lat - (south + north) / 2) * scale).toFixed(1)}`;
  return {
    line: points.map((point, index) => `${index === 0 || points[index - 1].segment !== point.segment ? 'M' : 'L'}${at(point)}`).join(''),
    breaks: segmentBreaks(points).map(([a, b]) => `M${at(a)}L${at(b)}`).join(''),
  };
}

const styles = StyleSheet.create({
  picture: { width: SIZE, height: SIZE, borderRadius: RADIUS.answer, alignItems: 'center', justifyContent: 'center', overflow: 'hidden' },
});

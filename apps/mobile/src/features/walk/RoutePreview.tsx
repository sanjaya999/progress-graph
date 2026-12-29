/**
 * Lightweight SVG route thumbnail for walk feed cards.
 * Uses Douglas-Peucker simplification (drawing only) so a 2-hour walk with
 * thousands of points renders in a single frame with zero jank.
 */
import { memo, useMemo } from 'react';
import { View } from 'react-native';
import Svg, { Circle, Path } from 'react-native-svg';

import { useTheme } from '../../lib/theme';
import { RADIUS } from '../../lib/tokens';
import { decodeRoute } from '../../lib/walk/codec';
import { segmentBreaks, simplifyForDrawing } from '../../lib/walk/math';

interface RoutePreviewProps {
  routeEncoded: string | null;
  width?: number;
  height?: number;
}

export const RoutePreview = memo(function RoutePreview({ routeEncoded, width = 88, height = 68 }: RoutePreviewProps) {
  const { colors, surfaces } = useTheme();

  const geometry = useMemo(() => {
    if (!routeEncoded) return null;
    let decoded;
    try {
      decoded = decodeRoute(routeEncoded);
    } catch {
      return null;
    }
    if (decoded.length < 2) return null;
    const pts = simplifyForDrawing(decoded, 0.00005, 120);
    if (pts.length < 2) return null;

    let minLat = pts[0].lat;
    let maxLat = pts[0].lat;
    let minLng = pts[0].lng;
    let maxLng = pts[0].lng;
    for (const pt of pts) {
      if (pt.lat < minLat) minLat = pt.lat;
      if (pt.lat > maxLat) maxLat = pt.lat;
      if (pt.lng < minLng) minLng = pt.lng;
      if (pt.lng > maxLng) maxLng = pt.lng;
    }

    const midLatRad = (((minLat + maxLat) / 2) * Math.PI) / 180;
    const cosLat = Math.max(0.1, Math.cos(midLatRad));
    const spanX = Math.max(1e-5, (maxLng - minLng) * cosLat);
    const spanY = Math.max(1e-5, maxLat - minLat);

    const pad = 10;
    const drawW = width - pad * 2;
    const drawH = height - pad * 2;
    const scale = Math.min(drawW / spanX, drawH / spanY);
    const offX = pad + (drawW - spanX * scale) / 2;
    const offY = pad + (drawH - spanY * scale) / 2;

    const toX = (lng: number) => offX + (lng - minLng) * cosLat * scale;
    const toY = (lat: number) => offY + (maxLat - lat) * scale;

    let d = '';
    let prevSeg = -1;
    for (const pt of pts) {
      const x = toX(pt.lng).toFixed(1);
      const y = toY(pt.lat).toFixed(1);
      if (pt.segment !== prevSeg) {
        d += `M${x} ${y}`;
        prevSeg = pt.segment;
      } else {
        d += `L${x} ${y}`;
      }
    }

    const start = { x: toX(pts[0].lng), y: toY(pts[0].lat) };
    const end = { x: toX(pts[pts.length - 1].lng), y: toY(pts[pts.length - 1].lat) };
    const breaks = segmentBreaks(pts)
      .map(([a, b]) => `M${toX(a.lng).toFixed(1)} ${toY(a.lat).toFixed(1)}L${toX(b.lng).toFixed(1)} ${toY(b.lat).toFixed(1)}`)
      .join('');
    return { d, breaks, start, end };
  }, [routeEncoded, width, height]);

  return (
    <View
      style={{
        width,
        height,
        borderRadius: RADIUS.md,
        backgroundColor: surfaces.sunken,
        alignItems: 'center',
        justifyContent: 'center',
        overflow: 'hidden',
      }}
    >
      {geometry ? (
        <Svg width={width} height={height}>
          {geometry.breaks ? (
            <Path d={geometry.breaks} fill="none" stroke={colors.ink2} strokeWidth={1.6} strokeDasharray="1 4" strokeLinecap="round" />
          ) : null}
          <Path d={geometry.d} fill="none" stroke={colors.ink} strokeWidth={2.2} strokeLinecap="round" strokeLinejoin="round" />
          <Circle cx={geometry.start.x} cy={geometry.start.y} r={3} fill={colors.done} />
          <Circle cx={geometry.end.x} cy={geometry.end.y} r={3} fill={colors.ink} />
        </Svg>
      ) : (
        <Svg width={width} height={height}>
          <Path
            d={`M16 ${(height * 0.62).toFixed(0)} Q${(width * 0.35).toFixed(0)} ${(height * 0.32).toFixed(0)} ${(width * 0.55).toFixed(0)} ${(height * 0.55).toFixed(0)} T${width - 16} ${(height * 0.38).toFixed(0)}`}
            fill="none"
            stroke={colors.hairline}
            strokeWidth={2}
            strokeDasharray="4 4"
            strokeLinecap="round"
          />
        </Svg>
      )}
    </View>
  );
});

/**
 * OpenFreeMap vector map via MapLibre React Native v10 (old architecture).
 * Supports light (`positron`) and dark (`dark`) styles, draws multi-segment
 * polylines (never bridging pauses), start/end/current markers, and keeps
 * OpenFreeMap / OpenStreetMap attribution visible at all times.
 */
import { Camera, CircleLayer, LineLayer, MapView, ShapeSource } from '@maplibre/maplibre-react-native';
import type { CameraRef, MapViewRef } from '@maplibre/maplibre-react-native';
import { MapPin } from 'lucide-react-native';
import { forwardRef, useCallback, useEffect, useImperativeHandle, useMemo, useRef, useState } from 'react';
import { AppState, StyleSheet, View } from 'react-native';
import type { StyleProp, ViewStyle } from 'react-native';

import { T } from '../../components/ui';
import { useTheme } from '../../lib/theme';
import { RADIUS, SPACE } from '../../lib/tokens';
import { OPENFREEMAP_DARK, OPENFREEMAP_LIGHT, loadMapStyle } from '../../lib/walk/mapStyles';
import { simplifyForDrawing } from '../../lib/walk/math';
import { buildFallbackMapStyle } from '../../lib/walk/offlineMath';
import type { CleanPoint } from '../../lib/walk/types';

export { OPENFREEMAP_LIGHT, OPENFREEMAP_DARK };
export const MAP_ATTRIBUTION = 'OpenFreeMap · OpenStreetMap';

export interface WalkMapHandle {
  takeSnapshot: () => Promise<string | null>;
}

export interface WalkMapProps {
  points: readonly CleanPoint[];
  /** Current live GPS coordinate (shown as a pulsing-style dot while recording). */
  current?: { lat: number; lng: number } | null;
  /** Follow `current` while recording instead of fitting the whole route. */
  followCurrent?: boolean;
  /** Draw start (green) and end (ink) markers for completed walks. */
  showEndpoints?: boolean;
  /** Show centered waiting label when no fix has arrived yet (set false when caller shows a banner). */
  showWaitingLabel?: boolean;
  /** Called when the map style cannot load (e.g. offline with no saved area) and falls back to plain route canvas. */
  onMapUnavailable?: (unavailable: boolean) => void;
  interactive?: boolean;
  style?: StyleProp<ViewStyle>;
}

function buildRouteGeoJson(points: readonly CleanPoint[]): GeoJSON.FeatureCollection {
  const simplified = simplifyForDrawing(points, 0.00003, 400);
  const segments: number[][][] = [];
  let currentSeg = -1;
  for (const pt of simplified) {
    if (pt.segment !== currentSeg) {
      segments.push([[pt.lng, pt.lat]]);
      currentSeg = pt.segment;
    } else {
      segments[segments.length - 1].push([pt.lng, pt.lat]);
    }
  }
  const validSegments = segments.filter((seg) => seg.length >= 2);
  if (validSegments.length === 0) {
    return { type: 'FeatureCollection', features: [] };
  }
  return {
    type: 'FeatureCollection',
    features: [
      {
        type: 'Feature',
        properties: {},
        geometry: {
          type: 'MultiLineString',
          coordinates: validSegments,
        },
      },
    ],
  };
}

function boundsOf(points: readonly CleanPoint[]): { ne: [number, number]; sw: [number, number] } | null {
  if (points.length === 0) return null;
  let minLat = points[0].lat;
  let maxLat = points[0].lat;
  let minLng = points[0].lng;
  let maxLng = points[0].lng;
  for (const pt of points) {
    if (pt.lat < minLat) minLat = pt.lat;
    if (pt.lat > maxLat) maxLat = pt.lat;
    if (pt.lng < minLng) minLng = pt.lng;
    if (pt.lng > maxLng) maxLng = pt.lng;
  }
  // Ensure a non-degenerate box for single-point or very short walks.
  const padLat = Math.max(0.0008, (maxLat - minLat) * 0.15);
  const padLng = Math.max(0.0008, (maxLng - minLng) * 0.15);
  return {
    ne: [maxLng + padLng, maxLat + padLat],
    sw: [minLng - padLng, minLat - padLat],
  };
}

export const WalkMap = forwardRef<WalkMapHandle, WalkMapProps>(function WalkMap(
  { points, current, followCurrent = false, showEndpoints = false, showWaitingLabel = true, onMapUnavailable, interactive = true, style },
  ref,
) {
  const { mode, colors } = useTheme();
  const mapRef = useRef<MapViewRef>(null);
  const cameraRef = useRef<CameraRef>(null);
  const [appActive, setAppActive] = useState(AppState.currentState === 'active');
  const [styleState, setStyleState] = useState<{
    style: string | null;
    usingFallback: boolean;
    epoch: number;
  }>({ style: null, usingFallback: false, epoch: 0 });

  const loadStyleForMode = useCallback(
    (preferFresh = false) => {
      let alive = true;
      void loadMapStyle(mode, { preferFresh }).then(({ style: loaded, isFallback }) => {
        if (!alive) return;
        setStyleState((prev) => {
          if (prev.style === loaded && prev.usingFallback === isFallback) return prev;
          return { style: loaded, usingFallback: isFallback, epoch: prev.epoch + 1 };
        });
        onMapUnavailable?.(isFallback);
      });
      return () => {
        alive = false;
      };
    },
    [mode, onMapUnavailable],
  );

  useEffect(() => loadStyleForMode(false), [loadStyleForMode]);

  useEffect(() => {
    const sub = AppState.addEventListener('change', (state) => {
      const active = state === 'active';
      setAppActive(active);
      if (active && styleState.usingFallback) {
        loadStyleForMode(true);
      }
    });
    return () => sub.remove();
  }, [styleState.usingFallback, loadStyleForMode]);

  const routeShape = useMemo(() => buildRouteGeoJson(points), [points]);
  const bounds = useMemo(() => boundsOf(points), [points]);

  useImperativeHandle(
    ref,
    () => ({
      async takeSnapshot(): Promise<string | null> {
        try {
          if (bounds && cameraRef.current) {
            // Re-fit the full route with generous padding before capturing so user panning/zooming
            // or center-cropping to the 1080x1350 card never clips the line.
            cameraRef.current.fitBounds(bounds.ne, bounds.sw, [56, 56, 56, 56], 0);
            await new Promise((resolve) => setTimeout(resolve, 350));
          }
          const uri = await mapRef.current?.takeSnap(true);
          return uri ?? null;
        } catch {
          return null;
        }
      },
    }),
    [bounds],
  );

  const startShape = useMemo<GeoJSON.FeatureCollection>(() => {
    if (!showEndpoints || points.length === 0) return { type: 'FeatureCollection', features: [] };
    const first = points[0];
    return {
      type: 'FeatureCollection',
      features: [{ type: 'Feature', properties: {}, geometry: { type: 'Point', coordinates: [first.lng, first.lat] } }],
    };
  }, [showEndpoints, points]);

  const endShape = useMemo<GeoJSON.FeatureCollection>(() => {
    if (!showEndpoints || points.length < 2) return { type: 'FeatureCollection', features: [] };
    const last = points[points.length - 1];
    return {
      type: 'FeatureCollection',
      features: [{ type: 'Feature', properties: {}, geometry: { type: 'Point', coordinates: [last.lng, last.lat] } }],
    };
  }, [showEndpoints, points]);

  const currentShape = useMemo<GeoJSON.FeatureCollection>(() => {
    if (!current) return { type: 'FeatureCollection', features: [] };
    return {
      type: 'FeatureCollection',
      features: [{ type: 'Feature', properties: {}, geometry: { type: 'Point', coordinates: [current.lng, current.lat] } }],
    };
  }, [current]);

  const lineColor = colors.primary;

  // Before the first GPS fix arrives, show a calm waiting surface instead of a zoomed-out world map.
  if (!current && !bounds) {
    return (
      <View
        style={[
          styles.container,
          { backgroundColor: colors.sunken, alignItems: 'center', justifyContent: 'center', gap: SPACE.sm },
          style,
        ]}
      >
        {showWaitingLabel ? (
          <>
            <MapPin size={22} color={colors.ink2} />
            <T variant="label">Finding your location…</T>
          </>
        ) : null}
      </View>
    );
  }

  // Wait until the style JSON is resolved before mounting MapView so MapLibre never swaps
  // styles on an already-mounted view (which drops ShapeSource route layers).
  if (!styleState.style) {
    return <View style={[styles.container, { backgroundColor: colors.sunken }, style]} />;
  }

  return (
    <View style={[styles.container, { backgroundColor: colors.sunken }, style]}>
      <MapView
        key={`${mode}-${styleState.usingFallback ? 'plain' : 'tiles'}-${styleState.epoch}`}
        ref={mapRef}
        style={StyleSheet.absoluteFill}
        mapStyle={styleState.style}
        logoEnabled={false}
        attributionEnabled={false}
        compassEnabled={false}
        scrollEnabled={interactive}
        zoomEnabled={interactive}
        rotateEnabled={false}
        pitchEnabled={false}
        onDidFailLoadingMap={() => {
          if (!styleState.usingFallback) {
            setStyleState((prev) => ({
              style: buildFallbackMapStyle(mode === 'dark'),
              usingFallback: true,
              epoch: prev.epoch + 1,
            }));
            onMapUnavailable?.(true);
          }
        }}
      >
          {appActive ? (
            followCurrent && current ? (
              <Camera
                ref={cameraRef}
                centerCoordinate={[current.lng, current.lat]}
                zoomLevel={16}
                animationDuration={0}
              />
            ) : bounds ? (
              <Camera
                ref={cameraRef}
                defaultSettings={{
                  bounds: {
                    ne: bounds.ne,
                    sw: bounds.sw,
                    paddingTop: 40,
                    paddingBottom: 40,
                    paddingLeft: 40,
                    paddingRight: 40,
                  },
                }}
                animationDuration={0}
              />
            ) : (
              <Camera ref={cameraRef} centerCoordinate={[0, 20]} zoomLevel={2} animationDuration={0} />
            )
          ) : null}

          <ShapeSource id="walk-route" shape={routeShape}>
            <LineLayer
              id="walk-route-casing"
              style={{
                lineColor: colors.canvas,
                lineWidth: 7,
                lineCap: 'round',
                lineJoin: 'round',
                lineOpacity: 0.75,
              }}
            />
            <LineLayer
              id="walk-route-line"
              style={{
                lineColor,
                lineWidth: 4.5,
                lineCap: 'round',
                lineJoin: 'round',
              }}
            />
          </ShapeSource>

          {showEndpoints ? (
            <>
              <ShapeSource id="walk-start" shape={startShape}>
                <CircleLayer
                  id="walk-start-dot"
                  style={{
                    circleRadius: 6,
                    circleColor: colors.done,
                    circleStrokeColor: colors.canvas,
                    circleStrokeWidth: 2.5,
                  }}
                />
              </ShapeSource>
              <ShapeSource id="walk-end" shape={endShape}>
                <CircleLayer
                  id="walk-end-dot"
                  style={{
                    circleRadius: 6,
                    circleColor: colors.ink,
                    circleStrokeColor: colors.canvas,
                    circleStrokeWidth: 2.5,
                  }}
                />
              </ShapeSource>
            </>
          ) : null}

          {current ? (
            <ShapeSource id="walk-current" shape={currentShape}>
              <CircleLayer
                id="walk-current-halo"
                style={{
                  circleRadius: 14,
                  circleColor: colors.primary,
                  circleOpacity: 0.18,
                }}
              />
              <CircleLayer
                id="walk-current-dot"
                style={{
                  circleRadius: 7,
                  circleColor: colors.primary,
                  circleStrokeColor: colors.canvas,
                  circleStrokeWidth: 3,
                }}
              />
            </ShapeSource>
          ) : null}
        </MapView>

      {/* Required OpenFreeMap & OpenStreetMap attribution kept visible on every map. */}
      <View
        pointerEvents="none"
        style={[
          styles.attribution,
          { backgroundColor: mode === 'dark' ? 'rgba(0,0,0,0.68)' : 'rgba(255,255,255,0.82)' },
        ]}
      >
        <T variant="caption" style={{ fontSize: 10, lineHeight: 13 }}>
          {MAP_ATTRIBUTION}
        </T>
      </View>
    </View>
  );
});

const styles = StyleSheet.create({
  container: {
    overflow: 'hidden',
    position: 'relative',
  },
  attribution: {
    position: 'absolute',
    right: SPACE.sm,
    bottom: SPACE.sm,
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderRadius: RADIUS.sm,
  },
});

/**
 * OpenFreeMap vector map via MapLibre React Native v10 (old architecture).
 * Supports light (`positron`) and dark (`dark`) styles painted in the theme's colors, draws
 * multi-segment polylines with dashes across pauses, earlier walks, what was new, kilometres and
 * the start, end and current place, and keeps OpenFreeMap / OpenStreetMap attribution visible at all times.
 */
import { Camera, CircleLayer, LineLayer, MapView, ShapeSource, SymbolLayer } from '@maplibre/maplibre-react-native';
import type { CameraRef, MapViewRef } from '@maplibre/maplibre-react-native';
import { MapPin } from 'lucide-react-native';
import { forwardRef, useCallback, useEffect, useImperativeHandle, useMemo, useRef, useState } from 'react';
import { AppState, PixelRatio, StyleSheet, View } from 'react-native';
import type { StyleProp, ViewStyle } from 'react-native';

import { T } from '../../components/ui';
import { useTheme } from '../../lib/theme';
import { RADIUS, SPACE } from '../../lib/tokens';
import { mapLook, paintMap } from '../../lib/walk/mapLook';
import { OPENFREEMAP_DARK, OPENFREEMAP_LIGHT, isMapServerReachable, loadMapStyle } from '../../lib/walk/mapStyles';
import { segmentBreaks, simplifyForDrawing } from '../../lib/walk/math';
import { buildFallbackMapStyle, tileLayerIds } from '../../lib/walk/offlineMath';
import type { CleanPoint } from '../../lib/walk/types';

export { OPENFREEMAP_LIGHT, OPENFREEMAP_DARK };
export const MAP_ATTRIBUTION = 'OpenFreeMap · OpenStreetMap';

/** The first look waits for tiles to be read and drawn. */
const FIRST_LOOK_MS = 4_000;
const NEXT_LOOK_MS = 10_000;
const LOOK_TIMEOUT_MS = 2_500;

/** Whether tiles are drawn on the map now, or null when it does not answer. */
async function drawsTiles(map: MapViewRef | null, size: { width: number; height: number }, layerIds: string[]): Promise<boolean | null> {
  if (!map || size.width <= 0 || size.height <= 0) return null;
  const [width, height] = [PixelRatio.getPixelSizeForLayoutSize(size.width), PixelRatio.getPixelSizeForLayoutSize(size.height)];
  /** `share` of the map around its middle, as top, right, bottom, left. */
  const look = async (share: number): Promise<boolean> => {
    const [x, y] = [(width * (1 - share)) / 2, (height * (1 - share)) / 2];
    const { features } = await map.queryRenderedFeaturesInRect([y, width - x, height - y, x], undefined, layerIds);
    return features.length > 0;
  };
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([
      // The middle often answers. The whole map of a city would be a long list.
      look(0.25).then((found) => found || look(1)),
      new Promise<null>((resolve) => {
        timer = setTimeout(() => resolve(null), LOOK_TIMEOUT_MS);
      }),
    ]);
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

type Lines = ReadonlyArray<ReadonlyArray<readonly [number, number]>>;

export interface WalkMapHandle {
  takeSnapshot: () => Promise<string | null>;
}

export interface WalkMapProps {
  points: readonly CleanPoint[];
  /** Current live GPS coordinate (shown as a pulsing-style dot while recording). */
  current?: { lat: number; lng: number } | null;
  /** Shown, without a dot, until `current` is known. */
  around?: { lat: number; lng: number } | null;
  /** Follow `current` while recording instead of fitting the whole route. */
  followCurrent?: boolean;
  /** Draw a ring where it began and a dot where it ended, for completed walks. */
  showEndpoints?: boolean;
  /** Where the finger is along a completed walk; the dot stands there instead of at the end. */
  spot?: { lat: number; lng: number } | null;
  /** Lines of [lng, lat]: earlier walks, faint and under everything, and the parts of this one that are new. */
  past?: Lines;
  fresh?: Lines;
  /** Full kilometres, by their number. */
  kilometres?: ReadonlyArray<{ km: number; lat: number; lng: number }>;
  /** How far the attribution stands above the lower edge, where something covers that. */
  creditAbove?: number;
  /** Show centered waiting label when no fix has arrived yet (set false when caller shows a banner). */
  showWaitingLabel?: boolean;
  /**
   * Called with true when there is no map here without internet: the style cannot load and the route
   * is drawn on a plain canvas, or the style is on the phone but the tiles of this place are not.
   */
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

function buildBreaksGeoJson(points: readonly CleanPoint[]): GeoJSON.FeatureCollection {
  return {
    type: 'FeatureCollection',
    features: segmentBreaks(points).map(([a, b]) => ({
      type: 'Feature',
      properties: {},
      geometry: { type: 'LineString', coordinates: [[a.lng, a.lat], [b.lng, b.lat]] },
    })),
  };
}

const linesShape = (lines: Lines): GeoJSON.FeatureCollection => ({
  type: 'FeatureCollection',
  features: lines.length ? [{ type: 'Feature', properties: {}, geometry: { type: 'MultiLineString', coordinates: lines as unknown as number[][][] } }] : [],
});

const placeShape = (places: ReadonlyArray<{ lat: number; lng: number; km?: number }>): GeoJSON.FeatureCollection => ({
  type: 'FeatureCollection',
  features: places.map(({ lat, lng, km }) => ({ type: 'Feature', properties: km === undefined ? {} : { km: String(km) }, geometry: { type: 'Point', coordinates: [lng, lat] } })),
});

const NO_LINES: Lines = [];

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
  { points, current, around = null, followCurrent = false, showEndpoints = false, spot, past = NO_LINES, fresh = NO_LINES, kilometres, creditAbove = SPACE.sm, showWaitingLabel = true, onMapUnavailable, interactive = true, style },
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

  const sizeRef = useRef({ width: 0, height: 0 });
  const tileLayers = useMemo(() => (styleState.style && !styleState.usingFallback ? tileLayerIds(styleState.style) : []), [styleState]);
  const center = current ?? around;
  const isMapShown = Boolean(center || points.length > 0);

  // MapLibre does not say that tiles are missing, so look whether any are drawn. Only with nothing
  // drawn and no answer from the map server is the map offline; else it is still loading.
  useEffect(() => {
    if (!onMapUnavailable || !appActive || !isMapShown || tileLayers.length === 0) return;
    let alive = true;
    let timer: ReturnType<typeof setTimeout>;
    const draws = () => drawsTiles(mapRef.current, sizeRef.current, tileLayers);
    const look = async () => {
      let drawn = await draws();
      const isOffline = drawn === false && !(await isMapServerReachable());
      // Tiles may have arrived while the server was asked.
      if (isOffline && alive) drawn = await draws();
      if (!alive) return;
      if (drawn !== null) onMapUnavailable(isOffline && !drawn);
      timer = setTimeout(() => void look(), NEXT_LOOK_MS);
    };
    timer = setTimeout(() => void look(), FIRST_LOOK_MS);
    return () => {
      alive = false;
      clearTimeout(timer);
    };
  }, [onMapUnavailable, appActive, isMapShown, tileLayers]);

  const routeShape = useMemo(() => buildRouteGeoJson(points), [points]);
  const breaksShape = useMemo(() => buildBreaksGeoJson(points), [points]);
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

  const startShape = useMemo(() => placeShape(showEndpoints ? points.slice(0, 1) : []), [showEndpoints, points]);
  const end = showEndpoints && points.length > 1 ? (spot ?? points[points.length - 1]) : null;
  const endShape = useMemo(() => placeShape(end ? [end] : []), [end]);
  const currentShape = useMemo(() => placeShape(current ? [current] : []), [current]);
  const pastShape = useMemo(() => linesShape(past), [past]);
  const freshShape = useMemo(() => linesShape(fresh), [fresh]);
  const kmShape = useMemo(() => placeShape(kilometres ?? []), [kilometres]);

  const look = useMemo(() => mapLook(mode, colors), [mode, colors]);
  const painted = useMemo(() => (styleState.style ? paintMap(styleState.style, look) : null), [styleState.style, look]);

  // Before the first GPS fix arrives, show a calm waiting surface instead of a zoomed-out world map.
  if (!center && !bounds) {
    return (
      <View
        style={[
          styles.container,
          { backgroundColor: look.land, alignItems: 'center', justifyContent: 'center', gap: SPACE.sm },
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
  if (!painted) {
    return <View style={[styles.container, { backgroundColor: look.land }, style]} />;
  }

  return (
    <View
      // Its own view: React would reuse the waiting one above, which has been laid out already and never says its size.
      key="map"
      style={[styles.container, { backgroundColor: look.land }, style]}
      onLayout={({ nativeEvent: { layout } }) => {
        sizeRef.current = { width: layout.width, height: layout.height };
      }}
    >
      <MapView
        key={`${look.land}-${look.trail}-${styleState.usingFallback ? 'plain' : 'tiles'}-${styleState.epoch}`}
        ref={mapRef}
        style={StyleSheet.absoluteFill}
        mapStyle={painted}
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
            followCurrent && center ? (
              <Camera
                ref={cameraRef}
                centerCoordinate={[center.lng, center.lat]}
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

          <ShapeSource id="walk-past" shape={pastShape}>
            <LineLayer id="walk-past-line" style={{ lineColor: look.trail, lineWidth: 3.5, lineOpacity: 0.22, lineCap: 'round', lineJoin: 'round' }} />
          </ShapeSource>
          <ShapeSource id="walk-breaks" shape={breaksShape}>
            <LineLayer
              id="walk-breaks-line"
              style={{ lineColor: look.trail, lineWidth: 3.5, lineOpacity: 0.7, lineCap: 'round', lineDasharray: [0.2, 2] }}
            />
          </ShapeSource>
          <ShapeSource id="walk-route" shape={routeShape}>
            <LineLayer id="walk-route-casing" style={{ lineColor: look.under, lineWidth: 9, lineCap: 'round', lineJoin: 'round' }} />
            <LineLayer id="walk-route-line" style={{ lineColor: look.trail, lineWidth: 5, lineCap: 'round', lineJoin: 'round' }} />
          </ShapeSource>
          <ShapeSource id="walk-fresh" shape={freshShape}>
            <LineLayer id="walk-fresh-line" style={{ lineColor: look.fresh, lineWidth: 5, lineCap: 'round', lineJoin: 'round' }} />
          </ShapeSource>

          {showEndpoints ? (
            <>
              <ShapeSource id="walk-start" shape={startShape}>
                <CircleLayer id="walk-start-dot" style={{ circleRadius: 4.5, circleColor: colors.canvas, circleStrokeColor: look.trail, circleStrokeWidth: 3 }} />
              </ShapeSource>
              <ShapeSource id="walk-km" shape={kmShape}>
                <CircleLayer id="walk-km-dot" style={{ circleRadius: 12, circleColor: look.under }} />
                <SymbolLayer
                  id="walk-km-number"
                  style={{
                    // The plain canvas has no letters of its own.
                    textField: styleState.usingFallback ? '' : ['get', 'km'],
                    // Without `literal` the phone reads a list as a formula and draws no number.
                    textFont: ['literal', ['Noto Sans Bold']] as unknown as string[],
                    textSize: 13,
                    textColor: colors.ink,
                    textAllowOverlap: true,
                    textIgnorePlacement: true,
                  }}
                />
              </ShapeSource>
              <ShapeSource id="walk-end" shape={endShape}>
                <CircleLayer id="walk-end-dot" style={{ circleRadius: 7.5, circleColor: colors.ink, circleStrokeColor: look.under, circleStrokeWidth: 4 }} />
              </ShapeSource>
            </>
          ) : null}

          {current ? (
            <ShapeSource id="walk-current" shape={currentShape}>
              <CircleLayer id="walk-current-halo" style={{ circleRadius: 26, circleColor: look.trail, circleOpacity: 0.28 }} />
              <CircleLayer id="walk-current-dot" style={{ circleRadius: 9, circleColor: colors.ink, circleStrokeColor: look.under, circleStrokeWidth: 5 }} />
            </ShapeSource>
          ) : null}
        </MapView>

      {/* Required OpenFreeMap & OpenStreetMap attribution kept visible on every map. */}
      <View
        pointerEvents="none"
        style={[
          styles.attribution,
          { bottom: creditAbove, backgroundColor: mode === 'dark' ? 'rgba(0,0,0,0.68)' : 'rgba(255,255,255,0.82)' },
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
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderRadius: RADIUS.sm,
  },
});

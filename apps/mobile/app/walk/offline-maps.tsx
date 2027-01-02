/**
 * Offline maps manager: pan/zoom OpenFreeMap under a frame, see the most a
 * download can take within OpenFreeMap's 3,000-tile / 50 MB limits, download
 * once for both light and dark modes, cancel, or delete saved areas.
 */
import { Camera, LineLayer, LocationManager, MapView, ShapeSource } from '@maplibre/maplibre-react-native';
import type { MapViewRef } from '@maplibre/maplibre-react-native';
import { Trash2 } from 'lucide-react-native';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Alert, Pressable, ScrollView, StyleSheet, View, useWindowDimensions } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import Svg, { Path } from 'react-native-svg';

import { BackHeader, HeaderIcon } from '../../src/components/BackHeader';
import { useCardWidth } from '../../src/components/graph/GraphCard';
import { TonalGroup } from '../../src/components/TonalGroup';
import { ProgressBar, T } from '../../src/components/ui';
import { MAP_ATTRIBUTION } from '../../src/features/walk/WalkMap';
import { haptics } from '../../src/lib/haptics';
import { useTheme, useTint } from '../../src/lib/theme';
import { quietLook } from '../../src/lib/tint';
import { GUTTER, JOINT, RADIUS, SPACE } from '../../src/lib/tokens';
import { previewLines } from '../../src/lib/walk/ground';
import { mapLook, paintMap } from '../../src/lib/walk/mapLook';
import { loadMapStyle } from '../../src/lib/walk/mapStyles';
import {
  cancelOfflineDownload,
  clearOfflineMapsError,
  deleteOfflineArea,
  refreshOfflineAreas,
  startOfflineDownload,
  useOfflineMapsStore,
} from '../../src/lib/walk/offlineMaps';
import {
  buildFallbackMapStyle,
  formatBytesShort,
  validateOfflineSelection,
} from '../../src/lib/walk/offlineMath';
import type { GeoBounds } from '../../src/lib/walk/offlineMath';
import { realWalks } from '../../src/lib/walk/ride';
import { useWalkStore } from '../../src/lib/walk/store';

const FRAME_INSET_FRAC = 0.16;

function shrinkBoundsToFrame(ne: [number, number], sw: [number, number]): GeoBounds {
  const latSpan = ne[1] - sw[1];
  const lngSpan = ne[0] - sw[0];
  return {
    north: ne[1] - latSpan * FRAME_INSET_FRAC,
    south: sw[1] + latSpan * FRAME_INSET_FRAC,
    east: ne[0] - lngSpan * FRAME_INSET_FRAC,
    west: sw[0] + lngSpan * FRAME_INSET_FRAC,
  };
}

export default function OfflineMapsScreen() {
  const { colors, surfaces, mode } = useTheme();
  const tint = useTint();
  const insets = useSafeAreaInsets();
  const { height } = useWindowDimensions();
  const width = useCardWidth();
  const store = useOfflineMapsStore();
  const { walks } = useWalkStore();

  const mapRef = useRef<MapViewRef>(null);
  const [styleState, setStyleState] = useState<{
    style: string | null;
    usingFallback: boolean;
    epoch: number;
  }>({ style: null, usingFallback: false, epoch: 0 });
  const [initialCamera, setInitialCamera] = useState<{ center: [number, number]; zoom: number } | null>(null);
  const [frameBounds, setFrameBounds] = useState<GeoBounds | null>(null);

  // Pick initial camera before mounting: current/last known location -> last walk -> wide world view.
  useEffect(() => {
    let alive = true;
    const lastWalkCenter = (): [number, number] | null => {
      const start = walks.filter((walk) => walk.deletedAt === null).map(previewLines).find((lines) => lines.length)?.[0][0];
      return start ? [start[0], start[1]] : null;
    };

    void LocationManager.getLastKnownLocation()
      .then((loc) => {
        if (!alive) return;
        if (loc?.coords && Number.isFinite(loc.coords.longitude) && Number.isFinite(loc.coords.latitude)) {
          setInitialCamera({ center: [loc.coords.longitude, loc.coords.latitude], zoom: 12.5 });
          return;
        }
        const walkPos = lastWalkCenter();
        if (walkPos) {
          setInitialCamera({ center: walkPos, zoom: 12.5 });
        } else {
          setInitialCamera({ center: [0, 20], zoom: 1.5 });
        }
      })
      .catch(() => {
        if (!alive) return;
        const walkPos = lastWalkCenter();
        setInitialCamera(walkPos ? { center: walkPos, zoom: 12.5 } : { center: [0, 20], zoom: 1.5 });
      });

    return () => {
      alive = false;
    };
    // Resolve once on open using the walks already in store.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    void refreshOfflineAreas();
    clearOfflineMapsError();
    let alive = true;
    void loadMapStyle(mode).then(({ style, isFallback }) => {
      if (!alive) return;
      setStyleState((prev) => {
        if (prev.style === style && prev.usingFallback === isFallback) return prev;
        return { style, usingFallback: isFallback, epoch: prev.epoch + 1 };
      });
    });
    return () => {
      alive = false;
    };
  }, [mode]);

  const readVisibleFrame = useCallback(async () => {
    try {
      const visible = await mapRef.current?.getVisibleBounds();
      if (!visible || visible.length < 2) return;
      const [ne, sw] = visible as [[number, number], [number, number]];
      if (Number.isFinite(ne[0]) && Number.isFinite(ne[1]) && Number.isFinite(sw[0]) && Number.isFinite(sw[1])) {
        setFrameBounds(shrinkBoundsToFrame(ne, sw));
      }
    } catch {
      // Map not laid out yet.
    }
  }, []);

  const selection = useMemo(() => {
    if (!frameBounds) return null;
    return validateOfflineSelection(frameBounds, 0, store.maxZoom);
  }, [frameBounds, store.maxZoom]);

  const handleDownload = () => {
    if (!frameBounds || !selection || !selection.ok || store.active) return;
    haptics.tap();
    Alert.alert(
      'Download offline map?',
      `Up to ${formatBytesShort(selection.estimatedBytes)}. Use Wi-Fi if you are on mobile data.`,
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Download',
          onPress: () => {
            void startOfflineDownload(frameBounds);
          },
        },
      ],
    );
  };

  const handleDelete = (name: string, label: string) => {
    Alert.alert(`Delete ${label}?`, 'This offline map will be removed from this phone.', [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Delete',
        style: 'destructive',
        onPress: () => {
          void deleteOfflineArea(name);
        },
      },
    ]);
  };

  const mapHeight = Math.min(300, Math.max(200, Math.round(height * 0.38)));
  const look = useMemo(() => mapLook(mode, colors), [mode, colors]);
  const painted = useMemo(() => (styleState.style ? paintMap(styleState.style, look) : null), [styleState.style, look]);
  // Your walks, to see what should be inside the frame.
  const trails = useMemo<GeoJSON.FeatureCollection>(() => {
    const coordinates = realWalks(walks).flatMap(previewLines) as unknown as number[][][];
    return { type: 'FeatureCollection', features: coordinates.length ? [{ type: 'Feature', properties: {}, geometry: { type: 'MultiLineString', coordinates } }] : [] };
  }, [walks]);
  const isTooLarge = selection !== null && !selection.ok;
  const canDownload = selection !== null && selection.ok;
  const quiet = quietLook(colors);

  return (
    <View style={{ flex: 1, backgroundColor: surfaces.canvas, paddingTop: insets.top, paddingLeft: insets.left, paddingRight: insets.right }}>
      <BackHeader title="Offline maps" />

      <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={{ paddingBottom: insets.bottom + SPACE.xxl }}>
        <View style={[styles.map, { height: mapHeight, backgroundColor: look.land }]}>
          {painted && initialCamera ? (
            <MapView
              key={`${look.land}-${look.trail}-${styleState.usingFallback ? 'plain' : 'tiles'}-${styleState.epoch}`}
              ref={mapRef}
              style={StyleSheet.absoluteFill}
              mapStyle={painted}
              logoEnabled={false}
              attributionEnabled={false}
              compassEnabled={false}
              rotateEnabled={false}
              pitchEnabled={false}
              onDidFinishLoadingMap={() => void readVisibleFrame()}
              onRegionDidChange={() => void readVisibleFrame()}
              onDidFailLoadingMap={() => {
                if (!styleState.usingFallback) {
                  setStyleState((prev) => ({
                    style: buildFallbackMapStyle(mode === 'dark'),
                    usingFallback: true,
                    epoch: prev.epoch + 1,
                  }));
                }
              }}
            >
              <Camera
                defaultSettings={{
                  centerCoordinate: initialCamera.center,
                  zoomLevel: initialCamera.zoom,
                }}
                animationDuration={0}
              />
              <ShapeSource id="offline-trails" shape={trails}>
                <LineLayer id="offline-trails-line" style={{ lineColor: look.trail, lineWidth: 3, lineOpacity: 0.6, lineCap: 'round', lineJoin: 'round' }} />
              </ShapeSource>
            </MapView>
          ) : null}
          <Frame width={width} height={mapHeight} color={isTooLarge ? colors.miss : tint.tone} />
          <View pointerEvents="none" style={[styles.attribution, { backgroundColor: mode === 'dark' ? 'rgba(0,0,0,0.68)' : 'rgba(255,255,255,0.82)' }]}>
            <T variant="caption" style={{ fontSize: 10, lineHeight: 13 }}>
              {MAP_ATTRIBUTION}
            </T>
          </View>
        </View>

        <View style={[styles.size, { backgroundColor: surfaces.card }]}>
          {store.active ? (
            <>
              <View style={styles.line}>
                <T accessibilityLiveRegion="polite" maxFontSizeMultiplier={1.3} style={[styles.figure, styles.fill]}>
                  {`Downloading, ${store.active.percentage}%`}
                </T>
                <Pressable accessibilityRole="button" onPress={() => void cancelOfflineDownload()} style={({ pressed }) => [styles.cancel, { opacity: pressed ? 0.6 : 1 }]}>
                  <T maxFontSizeMultiplier={1.2} color={colors.primary} style={styles.cancelName}>
                    Cancel
                  </T>
                </Pressable>
              </View>
              <ProgressBar height={14} percent={store.active.percentage} color={tint.tone} />
              <T maxFontSizeMultiplier={1.3} color={colors.ink2} style={styles.text}>
                {`${store.active.label}, ${formatBytesShort(store.active.completedBytes)} so far`}
              </T>
            </>
          ) : (
            <>
              <T accessibilityLiveRegion="polite" maxFontSizeMultiplier={1.3} color={isTooLarge ? colors.miss : undefined} style={styles.figure}>
                {!selection ? 'Move the map under the frame' : selection.ok ? `Up to ${formatBytesShort(selection.estimatedBytes)}` : selection.reason}
              </T>
              <T maxFontSizeMultiplier={1.3} color={colors.ink2} style={styles.text}>
                Move the map until your walks fit the frame. Light and dark included.
              </T>
            </>
          )}
        </View>
        {store.error ? (
          <T accessibilityRole="alert" maxFontSizeMultiplier={1.3} color={colors.miss} style={styles.error}>
            {store.error}
          </T>
        ) : null}

        {store.active ? null : (
          <Pressable
            accessibilityRole="button"
            accessibilityState={{ disabled: !canDownload }}
            disabled={!canDownload}
            onPress={handleDownload}
            style={({ pressed }) => [styles.download, { backgroundColor: canDownload ? tint.tone : quiet.fill, transform: [{ scale: pressed ? 0.98 : 1 }] }]}
          >
            <T maxFontSizeMultiplier={1.2} color={canDownload ? tint.onTone : colors.ink2} style={styles.downloadName}>
              Download
            </T>
          </Pressable>
        )}

        <T accessibilityRole="header" maxFontSizeMultiplier={1.3} style={styles.heading}>
          Saved areas
        </T>
        {store.areas.length === 0 ? (
          <T maxFontSizeMultiplier={1.3} color={colors.ink2} style={styles.none}>
            None yet
          </T>
        ) : (
          <TonalGroup>
            {store.areas.map((area) => (
              <View key={area.name} style={styles.area}>
                <View style={styles.fill}>
                  <T maxFontSizeMultiplier={1.3} style={styles.areaName}>
                    {area.label}
                  </T>
                  <T maxFontSizeMultiplier={1.3} color={colors.ink2} style={styles.text}>
                    {`${formatBytesShort(area.sizeBytes)}, ${area.tileCount.toLocaleString('en-US')} tiles`}
                  </T>
                </View>
                <HeaderIcon label={`Delete ${area.label}`} onPress={() => handleDelete(area.name, area.label)}>
                  <Trash2 size={21} color={colors.miss} strokeWidth={2} />
                </HeaderIcon>
              </View>
            ))}
          </TonalGroup>
        )}
      </ScrollView>
    </View>
  );
}

/** What is downloaded: the part of the map inside it. Its edges are those `shrinkBoundsToFrame` counts with. */
function Frame({ width, height, color }: { width: number; height: number; color: string }) {
  const { colors } = useTheme();
  const [x, y] = [width * FRAME_INSET_FRAC, height * FRAME_INSET_FRAC];
  const [wide, tall, r] = [width - 2 * x, height - 2 * y, 14];
  const inner = `M${x + r} ${y}h${wide - 2 * r}a${r} ${r} 0 0 1 ${r} ${r}v${tall - 2 * r}a${r} ${r} 0 0 1 ${-r} ${r}h${2 * r - wide}a${r} ${r} 0 0 1 ${-r} ${-r}v${2 * r - tall}a${r} ${r} 0 0 1 ${r} ${-r}Z`;
  return (
    <View pointerEvents="none" style={StyleSheet.absoluteFill}>
      <Svg width={width} height={height}>
        <Path d={`M0 0H${width}V${height}H0Z${inner}`} fill={colors.canvas} fillOpacity={0.55} fillRule="evenodd" />
        <Path d={inner} fill="none" stroke={color} strokeWidth={2.5} />
      </Svg>
    </View>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  map: {
    marginHorizontal: SPACE.lg,
    overflow: 'hidden',
    borderTopLeftRadius: RADIUS.ribbon,
    borderTopRightRadius: RADIUS.ribbon,
    borderBottomLeftRadius: RADIUS.sm,
    borderBottomRightRadius: RADIUS.sm,
  },
  attribution: {
    position: 'absolute',
    right: SPACE.sm,
    bottom: SPACE.sm,
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderRadius: RADIUS.sm,
  },
  size: {
    gap: 2,
    marginHorizontal: SPACE.lg,
    marginTop: JOINT,
    paddingHorizontal: SPACE.xl,
    paddingTop: 14,
    paddingBottom: SPACE.lg,
    borderTopLeftRadius: RADIUS.sm,
    borderTopRightRadius: RADIUS.sm,
    borderBottomLeftRadius: RADIUS.ribbon,
    borderBottomRightRadius: RADIUS.ribbon,
  },
  line: { flexDirection: 'row', alignItems: 'center' },
  figure: { fontSize: 20, lineHeight: 26, fontWeight: '700' },
  text: { fontSize: 14, lineHeight: 20 },
  cancel: { height: 48, justifyContent: 'center', paddingHorizontal: SPACE.sm },
  cancelName: { fontSize: 16, lineHeight: 22, fontWeight: '700' },
  error: { paddingHorizontal: GUTTER, paddingTop: SPACE.md, fontSize: 15, lineHeight: 21 },
  download: { height: 72, marginHorizontal: SPACE.lg, marginTop: SPACE.sm, borderRadius: RADIUS.sheet, alignItems: 'center', justifyContent: 'center' },
  downloadName: { fontSize: 21, lineHeight: 28, fontWeight: '700' },
  heading: { paddingHorizontal: GUTTER, paddingTop: 30, paddingBottom: SPACE.md, fontSize: 22, lineHeight: 28, fontWeight: '700', letterSpacing: -0.2 },
  none: { paddingHorizontal: GUTTER, fontSize: 16, lineHeight: 22 },
  area: { minHeight: 74, flexDirection: 'row', alignItems: 'center', paddingLeft: SPACE.xl, paddingRight: 10, paddingVertical: SPACE.sm },
  areaName: { fontSize: 17, lineHeight: 23, fontWeight: '500' },
});

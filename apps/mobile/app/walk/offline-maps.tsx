/**
 * Offline maps manager: pan/zoom OpenFreeMap under a frame, see tile & size
 * estimate within OpenFreeMap's 3,000-tile / 50 MB limits, download once for
 * both light and dark modes, cancel, update, or delete saved areas.
 */
import { Camera, LocationManager, MapView } from '@maplibre/maplibre-react-native';
import type { MapViewRef } from '@maplibre/maplibre-react-native';
import { router } from 'expo-router';
import { ArrowLeft, Download, RefreshCw, Trash2, X } from 'lucide-react-native';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Alert, ScrollView, StyleSheet, View, useWindowDimensions } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Button, Divider, IconButton, ProgressBar, Row, Section, T } from '../../src/components/ui';
import { MAP_ATTRIBUTION } from '../../src/features/walk/WalkMap';
import { haptics } from '../../src/lib/haptics';
import { useTheme } from '../../src/lib/theme';
import { GUTTER, HAIRLINE, RADIUS, SPACE } from '../../src/lib/tokens';
import { loadMapStyle } from '../../src/lib/walk/mapStyles';
import {
  cancelOfflineDownload,
  clearOfflineMapsError,
  deleteOfflineArea,
  refreshOfflineAreas,
  startOfflineDownload,
  updateOfflineArea,
  useOfflineMapsStore,
} from '../../src/lib/walk/offlineMaps';
import {
  buildFallbackMapStyle,
  formatBytesShort,
  validateOfflineSelection,
} from '../../src/lib/walk/offlineMath';
import type { GeoBounds } from '../../src/lib/walk/offlineMath';
import { decodeRoute } from '../../src/lib/walk/codec';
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
  const insets = useSafeAreaInsets();
  const { height, fontScale } = useWindowDimensions();
  const isLargeText = fontScale >= 1.4;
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
      for (const w of walks) {
        if (w.deletedAt !== null) continue;
        const encoded = w.previewRoute ?? w.routeEncoded;
        if (!encoded) continue;
        try {
          const pts = decodeRoute(encoded);
          if (pts.length > 0) return [pts[0].lng, pts[0].lat];
        } catch {
          // Try next walk.
        }
      }
      return null;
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
      `About ${formatBytesShort(selection.estimatedBytes)} (${selection.tileCount.toLocaleString()} tiles). Use Wi-Fi if you are on mobile data.`,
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

  const mapHeight = Math.min(340, Math.max(200, Math.round(height * (isLargeText ? 0.32 : 0.42))));

  return (
    <View style={{ flex: 1, backgroundColor: surfaces.canvas, paddingTop: insets.top }}>
      {/* Header */}
      <Row style={{ paddingHorizontal: GUTTER, paddingVertical: SPACE.sm, gap: SPACE.sm }}>
        <IconButton icon={ArrowLeft} label="Back" onPress={() => router.back()} />
        <T variant="heading" accessibilityRole="header" style={{ flex: 1 }} numberOfLines={1}>
          Offline maps
        </T>
      </Row>

      <ScrollView contentContainerStyle={{ paddingBottom: Math.max(SPACE.xxl, insets.bottom + SPACE.xl) }}>
        {/* Area picker map with frame */}
        <View style={{ paddingHorizontal: GUTTER, paddingTop: SPACE.xs, gap: SPACE.sm }}>
          <View
            style={{
              height: mapHeight,
              borderRadius: RADIUS.lg,
              overflow: 'hidden',
              borderWidth: HAIRLINE,
              borderColor: colors.hairline,
              backgroundColor: colors.sunken,
              position: 'relative',
            }}
          >
            {styleState.style && initialCamera ? (
              <MapView
                key={`${mode}-${styleState.usingFallback ? 'plain' : 'tiles'}-${styleState.epoch}`}
                ref={mapRef}
                style={StyleSheet.absoluteFill}
                mapStyle={styleState.style}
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
              </MapView>
            ) : null}

            {/* Selection frame */}
            <View pointerEvents="none" style={StyleSheet.absoluteFill}>
              <View
                style={{
                  position: 'absolute',
                  top: `${FRAME_INSET_FRAC * 100}%`,
                  bottom: `${FRAME_INSET_FRAC * 100}%`,
                  left: `${FRAME_INSET_FRAC * 100}%`,
                  right: `${FRAME_INSET_FRAC * 100}%`,
                  borderWidth: 2,
                  borderRadius: RADIUS.md,
                  borderColor: selection && !selection.ok ? colors.miss : colors.primary,
                }}
              />
            </View>

            {/* Attribution */}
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

          {/* Live tile/size estimate or limit warning */}
          <Row style={{ justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: SPACE.xs }}>
            <T variant="caption" color={selection && !selection.ok ? colors.miss : colors.ink2}>
              {!selection
                ? 'Move map under frame'
                : selection.ok
                  ? `~${formatBytesShort(selection.estimatedBytes)} · ${selection.tileCount.toLocaleString()} tiles`
                  : selection.reason}
            </T>
            <T variant="caption">Light &amp; dark included</T>
          </Row>

          {/* One-line error message */}
          {store.error ? (
            <T variant="caption" color={colors.miss} accessibilityRole="alert">
              {store.error}
            </T>
          ) : null}

          {/* Active download progress or Download CTA */}
          {store.active ? (
            <View
              style={{
                padding: SPACE.md,
                borderRadius: RADIUS.md,
                borderWidth: HAIRLINE,
                borderColor: colors.hairline,
                backgroundColor: surfaces.raised,
                gap: SPACE.sm,
              }}
            >
              <Row style={{ justifyContent: 'space-between', alignItems: 'center', gap: SPACE.sm }}>
                <T variant="strong" style={{ flex: 1 }} numberOfLines={1}>
                  {store.active.updating ? `Updating ${store.active.label}` : `Downloading ${store.active.label}`}
                </T>
                <T variant="caption">
                  {store.active.percentage}% · {formatBytesShort(store.active.completedBytes)}
                </T>
              </Row>
              <ProgressBar percent={store.active.percentage} color={colors.primary} />
              <Button
                small
                variant="secondary"
                icon={X}
                label="Cancel"
                onPress={() => void cancelOfflineDownload()}
              />
            </View>
          ) : (
            <Button
              icon={Download}
              label="Download"
              disabled={!selection || !selection.ok}
              onPress={handleDownload}
            />
          )}
        </View>

        {/* Saved areas */}
        <View style={{ marginTop: SPACE.lg }}>
          <Divider />
        </View>
        <Section title="Saved areas">
          {store.areas.length === 0 ? (
            <View style={{ paddingHorizontal: GUTTER, paddingBottom: SPACE.lg }}>
              <T variant="caption">No saved areas yet.</T>
            </View>
          ) : (
            store.areas.map((area, idx) => (
              <View key={area.name}>
                {idx > 0 ? <Divider inset={GUTTER} /> : null}
                <Row
                  style={{
                    paddingHorizontal: GUTTER,
                    paddingVertical: SPACE.md,
                    justifyContent: 'space-between',
                    alignItems: 'center',
                    gap: SPACE.sm,
                    flexWrap: isLargeText ? 'wrap' : 'nowrap',
                  }}
                >
                  <View style={{ flex: 1, minWidth: 140, gap: 2 }}>
                    <T variant="strong">{area.label}</T>
                    <T variant="caption">
                      {formatBytesShort(area.sizeBytes)} · {area.tileCount.toLocaleString()} tiles
                    </T>
                  </View>
                  <Row style={{ gap: SPACE.xs }}>
                    <Button
                      small
                      variant="secondary"
                      icon={RefreshCw}
                      label="Update"
                      disabled={Boolean(store.active)}
                      onPress={() => void updateOfflineArea(area)}
                    />
                    <IconButton
                      icon={Trash2}
                      label={`Delete ${area.label}`}
                      color={colors.miss}
                      size={36}
                      onPress={() => handleDelete(area.name, area.label)}
                    />
                  </Row>
                </Row>
              </View>
            ))
          )}
        </Section>
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  attribution: {
    position: 'absolute',
    right: SPACE.sm,
    bottom: SPACE.sm,
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderRadius: RADIUS.sm,
  },
});

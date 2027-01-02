/** The sheet that makes a picture of a walk to share, with the first and last 200 m hidden unless the person wants them. */
import * as Sharing from 'expo-sharing';
import { Share2 } from 'lucide-react-native';
import { useEffect, useMemo, useState } from 'react';
import type { RefObject } from 'react';
import { Image, View, useWindowDimensions } from 'react-native';

import { WalkTracker } from '../../../../modules/walk-tracker';
import { Button, Row, Sheet, T, Toggle } from '../../../components/ui';
import { longDate } from '../../../lib/format';
import { toast } from '../../../lib/haptics';
import { useTheme } from '../../../lib/theme';
import { GUTTER, HAIRLINE, RADIUS, SPACE } from '../../../lib/tokens';
import {
  evaluateShareRoute,
  formatCaloriesEstimate,
  formatDistanceKm,
  formatPace,
  formatSpeed,
  formatTime12h,
  formatWalkClock,
  formatWalkSteps,
  simplifyForDrawing,
} from '../../../lib/walk/math';
import { isRide } from '../../../lib/walk/ride';
import { updateWalkSettings, useWalkStore } from '../../../lib/walk/store';
import type { CleanPoint, WalkRecord } from '../../../lib/walk/types';
import { MAP_ATTRIBUTION } from '../WalkMap';
import type { WalkMapHandle } from '../WalkMap';

export function ShareSheet({ visible, walk, route, map, onClose }: { visible: boolean; walk: WalkRecord; route: readonly CleanPoint[]; map: RefObject<WalkMapHandle>; onClose: () => void }) {
  const { colors, surfaces, mode } = useTheme();
  const { width: screenWidth, height: screenHeight, fontScale } = useWindowDimensions();
  const isLargeText = fontScale >= 1.5 || (fontScale >= 1.25 && screenWidth <= 380);
  const ride = isRide(walk);
  const hideEnds = useWalkStore().settings.shareHideEnds;
  const setHideEnds = (next: boolean) => {
    void updateWalkSettings({ shareHideEnds: next }).catch(() => {});
  };
  const [shareUri, setShareUri] = useState<string | null>(null);
  const [renderingShare, setRenderingShare] = useState(false);

  const shareEval = useMemo(() => evaluateShareRoute(route, hideEnds, 200), [route, hideEnds]);

  // Render preview image whenever the share modal opens or privacy toggle flips.
  useEffect(() => {
    if (!visible || !WalkTracker.available) return;
    let active = true;
    setRenderingShare(true);
    (async () => {
      try {
        const drawn = simplifyForDrawing(shareEval.points, 0.00004, 300);
        // Only attach a live map snapshot when user opted to include full route (so 200m trim is never bypassed by map tiles).
        const snap = !hideEnds ? await map.current?.takeSnapshot() : null;
        const uri = await WalkTracker.renderShareCard({
          title: walk.title,
          dateLabel: `${longDate(walk.dateKey)} · ${formatTime12h(walk.startedAt)}`,
          distanceLabel: formatDistanceKm(walk.distanceM),
          timeLabel: formatWalkClock(walk.movingMs),
          paceLabel: ride ? formatSpeed(walk.avgPaceSecPerKm) : formatPace(walk.avgPaceSecPerKm),
          stepsLabel: formatWalkSteps(walk.steps, walk.distanceM, walk.stepsCounted),
          caloriesLabel: formatCaloriesEstimate(ride ? null : walk.caloriesKcal),
          dark: mode === 'dark',
          accentColor: colors.primary,
          points: drawn.map((pt) => ({ lat: pt.lat, lng: pt.lng, segment: pt.segment })),
          mapSnapshotPath: snap,
          attribution: snap ? MAP_ATTRIBUTION : '',
          showEndpoints: !hideEnds,
        });
        if (active) setShareUri(uri);
      } catch {
        if (active) setShareUri(null);
      } finally {
        if (active) setRenderingShare(false);
      }
    })();
    return () => {
      active = false;
    };
  }, [visible, hideEnds, shareEval.points, walk, ride, mode, colors.primary, map]);

  const handleShareNow = async () => {
    if (!shareUri) return;
    try {
      await Sharing.shareAsync(shareUri, { mimeType: 'image/png', dialogTitle: walk.title });
    } catch {
      toast('Could not share image', { alert: true });
    }
  };

  return (
    <Sheet visible={visible} onClose={onClose} title="Share walk">
      <View style={{ gap: SPACE.md }}>
        <Row style={{ justifyContent: 'space-between', gap: SPACE.md }}>
          <View style={{ flex: 1 }}>
            <T variant="strong">Hide start and end</T>
            <T variant="caption">Cuts 200 m off both ends</T>
          </View>
          <Toggle label="Hide start and end" value={hideEnds} onChange={setHideEnds} />
        </Row>

        {(() => {
          const maxH = isLargeText
            ? Math.min(240, Math.max(170, Math.round(screenHeight * 0.3)))
            : Math.min(340, Math.max(220, Math.round(screenHeight * 0.42)));
          const maxW = Math.max(160, screenWidth - GUTTER * 2);
          const previewW = Math.min(maxW, Math.round(maxH * (1080 / 1350)));
          const previewH = Math.round(previewW * (1350 / 1080));
          return (
            <View style={{ alignItems: 'center', gap: SPACE.xs }}>
              <View
                accessible
                accessibilityRole="image"
                accessibilityLabel={
                  shareUri
                    ? `Walk share card preview for ${walk.title}, ${formatDistanceKm(walk.distanceM)}, ${formatWalkClock(walk.movingMs)}`
                    : renderingShare
                      ? 'Preparing share image'
                      : 'Share preview unavailable'
                }
                style={{
                  width: previewW,
                  height: previewH,
                  borderRadius: RADIUS.lg,
                  backgroundColor: surfaces.sunken,
                  borderWidth: HAIRLINE,
                  borderColor: colors.hairline,
                  overflow: 'hidden',
                  alignItems: 'center',
                  justifyContent: 'center',
                }}
              >
                {shareUri ? (
                  <Image source={{ uri: shareUri }} style={{ width: '100%', height: '100%' }} resizeMode="cover" />
                ) : (
                  <T variant="caption">{renderingShare ? 'Preparing image…' : 'Preview unavailable'}</T>
                )}
              </View>
              {hideEnds ? (
                <T variant="caption" style={{ textAlign: 'center' }}>
                  {shareEval.hiddenBecauseShort
                    ? 'Route hidden — too short to cut both ends'
                    : '200 m hidden at each end'}
                </T>
              ) : null}
            </View>
          );
        })()}

        <Button
          icon={Share2}
          label="Share image"
          loading={renderingShare}
          disabled={!shareUri}
          onPress={handleShareNow}
        />
      </View>
    </Sheet>
  );
}

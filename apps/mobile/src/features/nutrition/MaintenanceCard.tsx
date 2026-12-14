import { displayWeight } from '@progress-graph/core';
import type { NutritionTarget, WeightUnit } from '@progress-graph/core';
import { useEffect, useMemo, useState } from 'react';
import { View } from 'react-native';

import { DetailRow } from '../../components/DetailRow';
import { Button, ErrorBanner, Loading, ProgressBar, Row, T } from '../../components/ui';
import { api, errorMessage } from '../../lib/api';
import { formatNumber } from '../../lib/format';
import { haptics, toast } from '../../lib/haptics';
import { useResource } from '../../lib/hooks';
import {
  estimateMaintenance,
  maintenanceProgressPercent,
  maintenanceProgressText,
} from '../../lib/maintenance';
import { usePreferences } from '../../lib/preferences';
import { useTheme } from '../../lib/theme';
import { GUTTER, HAIRLINE, RADIUS, SPACE } from '../../lib/tokens';
import type { WeightGoal } from '../../lib/weightGoal';

function formatWeeklyTrend(weeklyTrendKg: number, unit: WeightUnit): string {
  const amount = displayWeight(Math.abs(weeklyTrendKg), unit);
  const sign = amount < 0.05 ? '' : weeklyTrendKg > 0 ? '+' : '−';
  return `${sign}${amount.toFixed(1)} ${unit}/wk`;
}

/**
 * Compact card showing estimated maintenance calories (TDEE) from recent food
 * logs and smoothed body-weight trend, with one-tap target update.
 */
export function MaintenanceCard({
  today,
  target,
  goal,
  refreshSignal,
  onTargetSaved,
}: {
  today: string;
  target: NutritionTarget | undefined;
  goal: WeightGoal | null;
  /** Incremented after nutrition or weight mutations that bypass the outbox. */
  refreshSignal: number;
  onTargetSaved: () => void;
}) {
  const { colors, surfaces } = useTheme();
  const unit = usePreferences().preferences.weightUnit;
  // Key starts with `analytics:` so nutrition and weight outbox ops invalidate it automatically.
  const analytics = useResource(`analytics:maintenance:${today}`, () => api.analytics({ range: '30d', dateKey: today }));
  const reloadAnalytics = analytics.reload;
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (refreshSignal > 0) void reloadAnalytics();
  }, [refreshSignal, reloadAnalytics]);

  const estimate = useMemo(() => {
    if (!analytics.data) return null;
    return estimateMaintenance({
      intake: analytics.data.nutritionTrend,
      weights: analytics.data.weightSeries,
      goal,
      asOfDateKey: today,
      excludeIntakeDateKey: today,
    });
  }, [analytics.data, goal, today]);

  if (!estimate) {
    return (
      <DetailRow title="Maintenance">
        {analytics.error ? <ErrorBanner message={analytics.error} onRetry={reloadAnalytics} /> : <Loading />}
      </DetailRow>
    );
  }

  const cardStyle = {
    marginHorizontal: GUTTER,
    marginTop: SPACE.xs,
    paddingHorizontal: SPACE.lg,
    paddingVertical: SPACE.md,
    borderRadius: RADIUS.md,
    borderWidth: HAIRLINE,
    borderColor: colors.hairline,
    backgroundColor: surfaces.raised,
  } as const;

  if (estimate.status === 'insufficient') {
    return (
      <DetailRow title="Maintenance" detail={maintenanceProgressText(estimate)}>
        <View style={[cardStyle, { gap: SPACE.sm }]}>
          <T variant="label">{maintenanceProgressText(estimate)}</T>
          <ProgressBar height={4} percent={maintenanceProgressPercent(estimate)} />
        </View>
      </DetailRow>
    );
  }

  const alreadySet = target !== undefined && target.calories === estimate.suggestedTargetKcal;
  const trendText = formatWeeklyTrend(estimate.weeklyTrendKg, unit);
  const deltaText =
    estimate.dailyDeltaKcal < 0
      ? `−${formatNumber(Math.abs(estimate.dailyDeltaKcal))} kcal/d`
      : estimate.dailyDeltaKcal > 0
        ? `+${formatNumber(estimate.dailyDeltaKcal)} kcal/d`
        : 'Maintain';

  const applyTarget = async () => {
    if (!target) return;
    setSaving(true);
    try {
      await api.nutrition.saveTarget({ ...target, calories: estimate.suggestedTargetKcal });
      haptics.success();
      toast(`Target set to ${formatNumber(estimate.suggestedTargetKcal)} kcal`);
      onTargetSaved();
    } catch (error) {
      haptics.error();
      toast(errorMessage(error), { alert: true });
    } finally {
      setSaving(false);
    }
  };

  return (
    <DetailRow title="Maintenance" detail={`≈ ${formatNumber(estimate.maintenanceKcal)} kcal/day`}>
      <View style={[cardStyle, { gap: SPACE.sm }]}>
        <T variant="strong">
          {`Maintenance ≈ ${formatNumber(estimate.maintenanceKcal)} kcal ±${formatNumber(estimate.uncertaintyKcal)}`}
        </T>
        <Row style={{ justifyContent: 'space-between', alignItems: 'center', gap: SPACE.md }}>
          <T variant="caption" style={{ flex: 1 }}>
            {`Trend ${trendText} · ${deltaText}`}
          </T>
          {target ? (
            <Button
              small
              variant={alreadySet ? 'secondary' : 'primary'}
              label={
                alreadySet
                  ? `${formatNumber(estimate.suggestedTargetKcal)} set`
                  : `Set ${formatNumber(estimate.suggestedTargetKcal)}`
              }
              disabled={alreadySet}
              loading={saving}
              onPress={() => void applyTarget()}
            />
          ) : null}
        </Row>
      </View>
    </DetailRow>
  );
}

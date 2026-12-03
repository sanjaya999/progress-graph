import { FlexWidget, TextWidget } from 'react-native-android-widget';

import type { WidgetSummaryResponse } from '../lib/api';
import { formatNumber, shortDate } from '../lib/format';
import { PALETTES } from '../lib/palette';
import type { ThemeMode } from '../lib/palette';
import { hydrationOf } from '../lib/water';
import { APP_URI, cardStyle } from './shared';

interface Props {
  mode: ThemeMode;
  summary: WidgetSummaryResponse;
  offline: boolean;
  outdated: boolean;
  /** Widget width in dp. */
  width: number;
}

const PADDING = 16;

export function WaterWidget({ mode, summary, offline, outdated, width }: Props) {
  const colors = PALETTES[mode];
  const nutrition = summary.nutrition;
  const water = hydrationOf(nutrition?.waterMl ?? 0, nutrition?.waterPercent ?? 0, summary.waterTargetMl);
  const reached = water.percent !== null && water.percent >= 100;
  // Widget layouts take no percentages, so the bar is sized in dp.
  const track = Math.max(0, (width > 0 ? width : 250) - PADDING * 2);
  const fill = water.percent === null ? 0 : Math.round((track * Math.min(100, water.percent)) / 100);
  const status = outdated
    ? `Synced ${shortDate(summary.dateKey)}`
    : `${water.percent === null ? '' : `${Math.round(water.percent)}%`}${offline ? ' · offline' : ''}`;
  // Nothing logged yet means the whole target is left.
  const surplus = nutrition?.surplusCalories ?? 0;
  const calories =
    surplus > 0
      ? `${formatNumber(surplus)} kcal over`
      : `${formatNumber(nutrition?.remainingCalories ?? summary.calorieTarget)} kcal left`;

  return (
    <FlexWidget
      clickAction="OPEN_URI"
      clickActionData={{ uri: `${APP_URI}nutrition` }}
      style={{ ...cardStyle(colors), paddingHorizontal: PADDING, paddingVertical: 12, justifyContent: 'space-between' }}
    >
      <FlexWidget style={{ flexDirection: 'row', width: 'match_parent', justifyContent: 'space-between' }}>
        <TextWidget text="Hydration" style={{ fontSize: 12, fontWeight: '600', color: colors.ink2 }} />
        <TextWidget
          text={status}
          maxLines={1}
          style={{ fontSize: 12, fontWeight: '700', color: reached && !outdated ? colors.done : colors.ink }}
        />
      </FlexWidget>

      <FlexWidget style={{ flexDirection: 'row', alignItems: 'flex-end' }}>
        <TextWidget
          text={formatNumber(water.ml)}
          maxLines={1}
          style={{ fontSize: 28, fontWeight: '700', color: colors.ink }}
        />
        <TextWidget
          text={water.targetMl === null ? 'ml' : `/ ${formatNumber(water.targetMl)} ml`}
          maxLines={1}
          style={{ fontSize: 13, fontWeight: '600', color: colors.ink2, marginLeft: 6, marginBottom: 5 }}
        />
      </FlexWidget>

      <FlexWidget style={{ width: track, height: 8, borderRadius: 4, backgroundColor: colors.sunken }}>
        {fill > 0 ? (
          <FlexWidget
            style={{ width: Math.max(8, fill), height: 8, borderRadius: 4, backgroundColor: reached ? colors.done : colors.primary }}
          />
        ) : null}
      </FlexWidget>

      <FlexWidget style={{ flexDirection: 'row', width: 'match_parent', justifyContent: 'space-between' }}>
        <TextWidget
          text={calories}
          maxLines={1}
          style={{ fontSize: 12, fontWeight: '700', color: surplus > 0 ? colors.miss : colors.ink }}
        />
        <TextWidget
          text={`${formatNumber(nutrition?.protein ?? 0)} g protein`}
          maxLines={1}
          style={{ fontSize: 12, color: colors.ink2 }}
        />
      </FlexWidget>
    </FlexWidget>
  );
}

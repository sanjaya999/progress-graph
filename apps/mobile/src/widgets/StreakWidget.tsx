import type { TrendStatus } from '@progress-graph/core';
import { FlexWidget, TextWidget } from 'react-native-android-widget';

import type { WidgetSummaryResponse } from '../lib/api';
import { shortDate, trendOf } from '../lib/format';
import { PALETTES, scoreColor } from '../lib/palette';
import type { ThemeMode } from '../lib/palette';
import { APP_URI, cardStyle } from './shared';

interface Props {
  mode: ThemeMode;
  summary: WidgetSummaryResponse;
  offline: boolean;
  outdated: boolean;
  /** Widget height in dp. */
  height: number;
}

const TREND_ARROW: Record<TrendStatus, string> = { climbing: '▲', steady: '–', declining: '▼' };

export function StreakWidget({ mode, summary, offline, outdated, height }: Props) {
  const colors = PALETTES[mode];
  const days = summary.streakDays;
  const best = summary.bestStreakDays;
  const personalBest = days > 0 && best !== undefined && days >= best;
  // The caption needs about 20dp; the smallest 2×2 cells don't have it.
  const showCaption = height === 0 || height >= 130;
  const caption =
    (days === 0 ? 'Check in to start one' : personalBest ? 'Personal best' : best === undefined ? 'Keep it going' : `Best ${best}d`) +
    (offline ? ' · offline' : '');
  const rate = summary.todayCompletionRate;
  const today = outdated ? `Synced ${shortDate(summary.dateKey)}` : `${summary.todayDoneCount}/${summary.todayTotalCount} done`;
  const trend = trendOf(summary.delta7d);
  const trendInk = { climbing: colors.done, steady: colors.semi, declining: colors.miss }[trend];

  return (
    <FlexWidget
      clickAction="OPEN_URI"
      clickActionData={{ uri: APP_URI }}
      style={{ ...cardStyle(colors), paddingHorizontal: 14, paddingVertical: 12, justifyContent: 'space-between' }}
    >
      <TextWidget text="Day streak" maxLines={1} style={{ fontSize: 12, fontWeight: '600', color: colors.ink2 }} />

      <FlexWidget style={{ width: 'match_parent' }}>
        <FlexWidget style={{ flexDirection: 'row', alignItems: 'flex-end' }}>
          <TextWidget text={String(days)} maxLines={1} style={{ fontSize: 40, fontWeight: '700', color: colors.ink }} />
          <TextWidget
            text={days === 1 ? 'day' : 'days'}
            style={{ fontSize: 13, fontWeight: '600', color: colors.ink2, marginLeft: 4, marginBottom: 8 }}
          />
        </FlexWidget>
        {showCaption ? (
          <TextWidget
            text={caption}
            maxLines={1}
            truncate="END"
            style={{ fontSize: 11, fontWeight: '700', color: personalBest ? colors.done : colors.ink2 }}
          />
        ) : null}
      </FlexWidget>

      <FlexWidget style={{ flexDirection: 'row', width: 'match_parent', justifyContent: 'space-between' }}>
        <TextWidget
          text={today}
          maxLines={1}
          style={{
            fontSize: 12,
            fontWeight: '700',
            color: outdated || rate === null ? colors.ink2 : scoreColor(colors, rate),
          }}
        />
        <TextWidget
          text={`${TREND_ARROW[trend]} ${summary.momentumIndex.toFixed(1)}`}
          maxLines={1}
          style={{ fontSize: 12, fontWeight: '700', color: trendInk }}
        />
      </FlexWidget>
    </FlexWidget>
  );
}

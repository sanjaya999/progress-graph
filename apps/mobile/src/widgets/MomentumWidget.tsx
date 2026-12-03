import { FlexWidget, TextWidget } from 'react-native-android-widget';

import type { WidgetSummaryResponse } from '../lib/api';
import { TREND_LABEL, shortDate, signedDelta, trendOf, weekdayInitial } from '../lib/format';
import { PALETTES, scoreColor } from '../lib/palette';
import type { ThemeMode } from '../lib/palette';
import { APP_URI, cardStyle } from './shared';

interface Props {
  mode: ThemeMode;
  summary: WidgetSummaryResponse;
  offline: boolean;
  outdated: boolean;
  /** Widget size in dp. */
  width: number;
  height: number;
}

export function MomentumWidget({ mode, summary, offline, outdated, width, height }: Props) {
  const colors = PALETTES[mode];
  const trend = trendOf(summary.delta7d);
  const trendInk = { climbing: colors.done, steady: colors.semi, declining: colors.miss }[trend];
  const trendWash = { climbing: colors.doneSoft, steady: colors.semiSoft, declining: colors.missSoft }[trend];
  const showBars = width >= 220;
  // The streak line takes 16dp from the bars.
  const barMax = Math.max(28, Math.min(96, height - 90));
  // Snapshots cached before 1.1 carry no best streak.
  const streak =
    summary.bestStreakDays === undefined
      ? `🔥 ${summary.streakDays}d`
      : `🔥 ${summary.streakDays}d · Best ${summary.bestStreakDays}d`;
  const today = summary.todayCompletionRate;
  const footer = outdated
    ? `Synced ${shortDate(summary.dateKey)}`
    : `Today ${today === null ? '—' : `${Math.round(today)}%`}${offline ? ' · offline' : ''}`;

  return (
    <FlexWidget
      clickAction="OPEN_URI"
      clickActionData={{ uri: APP_URI }}
      style={{ ...cardStyle(colors), flexDirection: 'row', paddingHorizontal: 16, paddingVertical: 12 }}
    >
      <FlexWidget style={{ flex: 1, height: 'match_parent', justifyContent: 'space-between' }}>
        <TextWidget text="Momentum" style={{ fontSize: 12, fontWeight: '600', color: colors.ink2 }} />
        <TextWidget
          text={summary.momentumIndex.toFixed(1)}
          maxLines={1}
          style={{ fontSize: 32, fontWeight: '700', color: colors.ink }}
        />
        <FlexWidget
          style={{ backgroundColor: trendWash, borderRadius: 12, paddingHorizontal: 8, paddingVertical: 3 }}
        >
          <TextWidget
            text={`${signedDelta(summary.delta7d)} ${TREND_LABEL[trend]}`}
            maxLines={1}
            style={{ fontSize: 12, fontWeight: '700', color: trendInk }}
          />
        </FlexWidget>
      </FlexWidget>

      <FlexWidget style={{ height: 'match_parent', alignItems: 'flex-end', justifyContent: 'space-between' }}>
        <FlexWidget style={{ alignItems: 'flex-end' }}>
          <TextWidget text={footer} maxLines={1} style={{ fontSize: 12, fontWeight: '600', color: colors.ink }} />
          <TextWidget
            text={streak}
            maxLines={1}
            style={{ fontSize: 11, fontWeight: '700', color: colors.ink2, marginTop: 2 }}
          />
        </FlexWidget>
        {showBars ? (
          <FlexWidget style={{ flexDirection: 'row', alignItems: 'flex-end', flexGap: 5 }}>
            {summary.sparkline7d.map((point) => (
              <FlexWidget key={point.dateKey} style={{ width: 12, alignItems: 'center' }}>
                <FlexWidget
                  style={{
                    width: 10,
                    // Days without a score keep a stub so all seven stay readable.
                    height:
                      point.completionRate === null
                        ? 4
                        : Math.max(6, Math.round((point.completionRate / 100) * barMax)),
                    borderRadius: 3,
                    backgroundColor:
                      point.completionRate === null ? colors.strong : scoreColor(colors, point.completionRate),
                  }}
                />
                <TextWidget
                  text={weekdayInitial(point.dateKey)}
                  style={{ fontSize: 9, color: colors.ink2, marginTop: 3 }}
                />
              </FlexWidget>
            ))}
          </FlexWidget>
        ) : null}
      </FlexWidget>
    </FlexWidget>
  );
}

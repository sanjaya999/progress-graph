import { PRIORITY_LABEL, priorityOfWeight } from '@progress-graph/core';
import type { CheckInStatus } from '@progress-graph/core';
import { FlexWidget, TextWidget } from 'react-native-android-widget';

import type { WidgetSummaryResponse } from '../lib/api';
import { formatNumber, shortDate } from '../lib/format';
import { PALETTES } from '../lib/palette';
import type { Palette, ThemeMode } from '../lib/palette';
import { APP_URI, cardStyle } from './shared';

interface Props {
  mode: ThemeMode;
  summary: WidgetSummaryResponse;
  offline: boolean;
  outdated: boolean;
  /** Widget height in dp. */
  height: number;
  /** False swaps the nutrition footer for the streak. */
  nutritionEnabled: boolean;
}

function statusMark(colors: Palette, status: CheckInStatus) {
  switch (status) {
    case 'done':
      return { glyph: '✓', color: colors.done };
    case 'semi_done':
      return { glyph: '◐', color: colors.semi };
    case 'not_done':
      return { glyph: '✕', color: colors.miss };
    default:
      return { glyph: '○', color: colors.ink3 };
  }
}

export function TodaySnapshotWidget({ mode, summary, offline, outdated, height, nutritionEnabled }: Props) {
  const colors = PALETTES[mode];
  // Three rows need about 120dp; shorter widgets show two.
  const rows = height > 0 && height < 118 ? 2 : 3;
  const goals = summary.topGoals.slice(0, rows);
  const nutrition = nutritionEnabled ? summary.nutrition : null;
  const over = (nutrition?.surplusCalories ?? 0) > 0;
  const calories = !nutritionEnabled
    ? `🔥 ${summary.streakDays}d streak`
    : nutrition
      ? over
        ? `${formatNumber(nutrition.surplusCalories)} kcal over`
        : `${formatNumber(nutrition.remainingCalories)} kcal left`
      : 'No nutrition yet';
  const protein = !nutritionEnabled
    ? summary.bestStreakDays === undefined
      ? ''
      : `Best ${summary.bestStreakDays}d`
    : nutrition
      ? `${formatNumber(nutrition.protein)} g protein · ${Math.round(nutrition.proteinPercent)}%`
      : '';
  const title = outdated
    ? `${shortDate(summary.dateKey)} · open to sync`
    : `Today · ${summary.todayDoneCount}/${summary.todayTotalCount} done${offline ? ' · offline' : ''}`;
  const score = summary.todayCompletionRate;

  return (
    <FlexWidget style={{ ...cardStyle(colors), paddingHorizontal: 16, paddingVertical: 10 }}>
      <FlexWidget
        clickAction="OPEN_URI"
        clickActionData={{ uri: `${APP_URI}plans` }}
        style={{ flex: 1, width: 'match_parent' }}
      >
        <FlexWidget style={{ flexDirection: 'row', width: 'match_parent', justifyContent: 'space-between' }}>
          <TextWidget text={title} maxLines={1} style={{ fontSize: 13, fontWeight: '700', color: colors.ink }} />
          <TextWidget
            text={score === null || outdated ? '' : `${Math.round(score)}%`}
            style={{ fontSize: 13, fontWeight: '700', color: colors.ink }}
          />
        </FlexWidget>
        {goals.length === 0 ? (
          <TextWidget
            text="No goals yet. Tap to add one."
            style={{ fontSize: 12, color: colors.ink2, marginTop: 6 }}
          />
        ) : (
          goals.map((goal) => {
            const mark = statusMark(colors, outdated ? 'pending' : goal.status);
            const priority = priorityOfWeight(goal.weight);
            return (
              <FlexWidget
                key={goal.id}
                style={{ flexDirection: 'row', width: 'match_parent', alignItems: 'center', marginTop: 3 }}
              >
                <TextWidget
                  text={mark.glyph}
                  style={{ fontSize: 12, fontWeight: '700', color: mark.color, width: 18 }}
                />
                <FlexWidget style={{ flex: 1 }}>
                  <TextWidget
                    text={goal.title}
                    maxLines={1}
                    truncate="END"
                    style={{ fontSize: 12, color: colors.ink }}
                  />
                </FlexWidget>
                <TextWidget
                  text={priority === 'medium' ? '' : PRIORITY_LABEL[priority]}
                  style={{ fontSize: 11, color: colors.ink2, marginLeft: 8 }}
                />
              </FlexWidget>
            );
          })
        )}
      </FlexWidget>

      <FlexWidget style={{ width: 'match_parent', height: 1, backgroundColor: colors.hairline }} />

      <FlexWidget
        clickAction="OPEN_URI"
        clickActionData={{ uri: nutritionEnabled ? `${APP_URI}nutrition` : APP_URI }}
        style={{ flexDirection: 'row', width: 'match_parent', justifyContent: 'space-between', paddingTop: 6 }}
      >
        <TextWidget
          text={calories}
          maxLines={1}
          style={{ fontSize: 13, fontWeight: '700', color: over ? colors.miss : colors.ink }}
        />
        <TextWidget text={protein} maxLines={1} style={{ fontSize: 12, color: colors.ink2 }} />
      </FlexWidget>
    </FlexWidget>
  );
}

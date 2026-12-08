import { PRIORITY_LABEL, priorityOfWeight } from '@progress-graph/core';
import type { CheckInStatus } from '@progress-graph/core';
import { FlexWidget, TextWidget } from 'react-native-android-widget';

import { formatNumber } from '../lib/format';
import type { Palette } from '../lib/palette';
import { Card, Header, TYPE, routeUri } from './kit';
import type { Look } from './look';
import { freshness } from './views';
import type { Facts } from './views';

const PADDING = 16;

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

/** The 4×2 day at a glance: the top goals and their check-ins, with calories and protein below. */
export function TodaySnapshotWidget({ look, facts, height }: { look: Look; facts: Facts; height: number }) {
  const { colors } = look;
  const { summary } = facts;
  const note = freshness(summary.dateKey, facts.today, facts.offline);
  const outdated = summary.dateKey !== facts.today;
  // Three rows need about 150dp; shorter widgets show two.
  const rows = height > 0 && height < 150 ? 2 : 3;
  const goals = summary.topGoals.slice(0, rows);
  const nutrition = facts.nutritionEnabled ? summary.nutrition : null;
  const surplus = nutrition?.surplusCalories ?? 0;
  const left = facts.nutritionEnabled
    ? surplus > 0
      ? `${formatNumber(surplus)} kcal over`
      : `${formatNumber(nutrition?.remainingCalories ?? summary.calorieTarget)} kcal left`
    : `${summary.streakDays}-day streak`;
  const right = facts.nutritionEnabled
    ? `${formatNumber(nutrition?.protein ?? 0)} g protein`
    : summary.bestStreakDays === undefined
      ? ''
      : `Best ${summary.bestStreakDays}`;
  const label =
    summary.todayTotalCount === 0 ? 'Today' : `Today · ${summary.todayDoneCount}/${summary.todayTotalCount} done`;

  return (
    <Card look={look} route="plans" padding={PADDING} style={{ justifyContent: 'space-between' }}>
      <FlexWidget style={{ width: 'match_parent' }}>
        <Header look={look} label={label} note={note} />
        {goals.length === 0 ? (
          <TextWidget text="No goals yet. Tap to add one." style={{ ...TYPE.body, color: colors.ink2, marginTop: 8 }} />
        ) : (
          goals.map((goal) => {
            const mark = statusMark(colors, outdated ? 'pending' : goal.status);
            const priority = priorityOfWeight(goal.weight);
            return (
              <FlexWidget
                key={goal.id}
                style={{ flexDirection: 'row', width: 'match_parent', alignItems: 'center', marginTop: 6 }}
              >
                <TextWidget text={mark.glyph} style={{ fontSize: 13, fontWeight: '700', color: mark.color, width: 20 }} />
                <FlexWidget style={{ flex: 1 }}>
                  <TextWidget
                    text={goal.title}
                    maxLines={1}
                    truncate="END"
                    style={{ fontSize: 13, fontWeight: '500', color: colors.ink }}
                  />
                </FlexWidget>
                {priority === 'medium' ? null : (
                  <TextWidget
                    text={PRIORITY_LABEL[priority]}
                    style={{ ...TYPE.note, color: colors.ink3, marginLeft: 8 }}
                  />
                )}
              </FlexWidget>
            );
          })
        )}
      </FlexWidget>

      <FlexWidget
        clickAction="OPEN_URI"
        clickActionData={{ uri: routeUri(facts.nutritionEnabled ? 'nutrition' : '') }}
        style={{
          flexDirection: 'row',
          width: 'match_parent',
          justifyContent: 'space-between',
          borderTopWidth: 1,
          borderTopColor: colors.hairline,
          paddingTop: 8,
        }}
      >
        <TextWidget
          text={left}
          maxLines={1}
          style={{ ...TYPE.support, color: surplus > 0 ? colors.miss : colors.ink }}
        />
        <TextWidget text={right} maxLines={1} style={{ ...TYPE.support, color: colors.ink2 }} />
      </FlexWidget>
    </Card>
  );
}

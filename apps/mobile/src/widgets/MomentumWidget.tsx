import { FlexWidget, TextWidget } from 'react-native-android-widget';

import { weekdayInitial } from '../lib/format';
import { Card, Header, Hero, TYPE, toneColor } from './kit';
import type { Look } from './look';
import { momentumView, scoreTone } from './views';
import type { Facts } from './views';

const PADDING = 16;

/** The 4×2 Momentum: the 2×2 tile's number and change, with the last seven days beside them. */
export function MomentumWidget({ look, facts, width, height }: { look: Look; facts: Facts; width: number; height: number }) {
  const { colors } = look;
  const { summary } = facts;
  const tile = momentumView(facts);
  const h = height > 0 ? height : 150;
  const showBars = width === 0 || width >= 220;
  const showToday = h >= 150;
  // Label and weekday initials take about 70dp of the height.
  const barMax = Math.max(24, Math.min(88, h - 2 * PADDING - 52));
  const rate = summary.todayCompletionRate;
  // An older snapshot's day is in the note; its score isn't today's.
  const today = summary.dateKey !== facts.today ? null : rate === null ? 'Today —' : `Today ${Math.round(rate)}%`;

  return (
    <Card look={look} route="" padding={PADDING} style={{ justifyContent: 'space-between' }}>
      <Header look={look} label={tile.label} note={tile.note} />
      <FlexWidget style={{ flexDirection: 'row', width: 'match_parent', alignItems: 'flex-end' }}>
        <FlexWidget style={{ flex: 1 }}>
          <Hero look={look} value={tile.hero} unit={null} tone="ink" size={h < 130 ? 30 : 38} />
          <TextWidget
            text={tile.support ?? ''}
            maxLines={1}
            style={{ ...TYPE.support, color: toneColor(colors, tile.supportTone) }}
          />
          {showToday && today ? (
            <TextWidget
              text={`${today} · ${summary.streakDays}-day streak`}
              maxLines={1}
              truncate="END"
              style={{ ...TYPE.body, color: colors.ink2, marginTop: 2 }}
            />
          ) : null}
        </FlexWidget>
        {showBars ? (
          <FlexWidget style={{ flexDirection: 'row', alignItems: 'flex-end', flexGap: 6 }}>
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
                      point.completionRate === null ? colors.strong : toneColor(colors, scoreTone(point.completionRate)),
                  }}
                />
                <TextWidget
                  text={weekdayInitial(point.dateKey)}
                  style={{ fontSize: 9, fontWeight: '600', color: colors.ink3, marginTop: 4 }}
                />
              </FlexWidget>
            ))}
          </FlexWidget>
        ) : null}
      </FlexWidget>
    </Card>
  );
}

import type { OutcomeDistribution } from '@progress-graph/core';
import { View } from 'react-native';

import { Row, T } from '../../components/ui';
import { useTheme } from '../../lib/theme';
import { RADIUS } from '../../lib/tokens';

/** Done / Semi / Miss as shares of the goal weight that was scored. */
export function OutcomeBar({ outcomes }: { outcomes: OutcomeDistribution }) {
  const { colors, surfaces } = useTheme();
  const parts = [
    { label: 'Done', percent: outcomes.donePercent, count: outcomes.doneCount, color: colors.done },
    { label: 'Semi', percent: outcomes.semiDonePercent, count: outcomes.semiDoneCount, color: colors.semi },
    { label: 'Miss', percent: outcomes.notDonePercent, count: outcomes.notDoneCount, color: colors.miss },
  ];

  return (
    <View style={{ gap: 14 }}>
      <Row
        style={{ gap: 2, height: 14, borderRadius: RADIUS.pill, overflow: 'hidden', backgroundColor: surfaces.sunken }}
      >
        {parts
          .filter((part) => part.percent > 0)
          .map((part) => (
            <View key={part.label} style={{ flex: part.percent, height: 14, backgroundColor: part.color }} />
          ))}
      </Row>
      <Row style={{ gap: 12 }}>
        {parts.map((part) => (
          <View key={part.label} style={{ flex: 1, gap: 2 }}>
            <Row style={{ gap: 6 }}>
              <View style={{ width: 8, height: 8, borderRadius: RADIUS.mark, backgroundColor: part.color }} />
              <T variant="label">{part.label}</T>
            </Row>
            <T variant="heading">{`${Math.round(part.percent)}%`}</T>
            <T variant="caption">{`${part.count} ${part.count === 1 ? 'check-in' : 'check-ins'}`}</T>
          </View>
        ))}
      </Row>
    </View>
  );
}

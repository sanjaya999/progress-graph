import { View } from 'react-native';

import { Row, T } from '../components/ui';
import { useTheme } from '../lib/theme';
import { CONTROL, HAIRLINE, RADIUS, SPACE } from '../lib/tokens';

/** "Streak 4d · Best 12d". Null while loading, so the line keeps its height. */
export function StreakCounter({ streak }: { streak: { current: number; best: number } | null }) {
  const { colors } = useTheme();
  return (
    <View
      accessible
      accessibilityLabel={
        streak ? `Current streak ${streak.current} days, best streak ${streak.best} days` : 'Loading streak'
      }
      style={{ flexDirection: 'row', minHeight: CONTROL.buttonSmall }}
    >
      <Row
        style={{
          gap: SPACE.sm,
          height: CONTROL.buttonSmall,
          paddingHorizontal: SPACE.md,
          borderRadius: RADIUS.pill,
          borderWidth: HAIRLINE,
          borderColor: colors.hairline,
        }}
      >
        <T variant="strong" style={{ fontWeight: '700' }}>
          {streak ? `Streak ${streak.current}d` : 'Streak —'}
        </T>
        <View style={{ width: HAIRLINE, height: 14, backgroundColor: colors.hairline }} />
        <T variant="label">{streak ? `Best ${streak.best}d` : 'Best —'}</T>
      </Row>
    </View>
  );
}

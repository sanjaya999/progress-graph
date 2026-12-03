import { View } from 'react-native';

import { Row, T } from '../components/ui';
import { useTheme } from '../lib/theme';

/** "🔥 4d · Best 12d". Null while loading, so the line keeps its height. */
export function StreakCounter({ streak }: { streak: { current: number; best: number } | null }) {
  const { colors } = useTheme();
  return (
    <View
      accessible
      accessibilityLabel={
        streak ? `Current streak ${streak.current} days, best streak ${streak.best} days` : 'Loading streak'
      }
      style={{ flexDirection: 'row', minHeight: 34 }}
    >
      <Row style={{ gap: 8, height: 34, paddingHorizontal: 14, borderRadius: 17, borderWidth: 1, borderColor: colors.hairline }}>
        <T variant="strong" style={{ fontWeight: '700' }}>
          {streak ? `🔥 ${streak.current}d` : '🔥 —'}
        </T>
        <View style={{ width: 1, height: 14, backgroundColor: colors.hairline }} />
        <T variant="label">{streak ? `Best ${streak.best}d` : 'Best —'}</T>
      </Row>
    </View>
  );
}

import { SOCIAL_LIMITS } from '@progress-graph/core';
import { View } from 'react-native';

import { Field, T } from '../../../components/ui';
import { useTheme } from '../../../lib/theme';
import { SPACE } from '../../../lib/tokens';
import type { UsernameState } from './useUsername';

const NOTE = {
  empty: 'Friends find you by this',
  checking: 'Checking',
  free: 'Available',
  mine: 'Yours',
  taken: 'Taken',
  unknown: 'Can’t check right now',
} as const;

export function UsernameField({ value, onChange, status }: { value: string; onChange: (value: string) => void; status: UsernameState }) {
  const { colors } = useTheme();
  const bad = status.state === 'taken' || (status.state === 'invalid' && value.trim().length >= SOCIAL_LIMITS.usernameMin);
  const note =
    status.state !== 'invalid' ? NOTE[status.state] : bad ? status.reason : `At least ${SOCIAL_LIMITS.usernameMin} characters`;
  return (
    <View style={{ gap: SPACE.xs + 2 }}>
      <Field
        label="Username"
        value={value}
        onChangeText={(text) => onChange(text.replace(/\s|@/g, '').toLowerCase())}
        maxLength={SOCIAL_LIMITS.usernameMax}
        autoCapitalize="none"
        autoCorrect={false}
        autoComplete="off"
        spellCheck={false}
        returnKeyType="done"
        style={bad ? { borderColor: colors.miss } : undefined}
      />
      <T variant="caption" color={bad ? colors.miss : status.state === 'free' ? colors.done : undefined} accessibilityLiveRegion="polite">
        {note}
      </T>
    </View>
  );
}

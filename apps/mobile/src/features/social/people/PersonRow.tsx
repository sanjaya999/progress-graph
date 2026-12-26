import type { SocialPerson } from '@progress-graph/core';
import { memo } from 'react';
import type { ReactNode } from 'react';
import { Pressable, View } from 'react-native';
import type { ColorValue } from 'react-native';

import { T } from '../../../components/ui';
import { useTheme } from '../../../lib/theme';
import { GUTTER, SPACE } from '../../../lib/tokens';
import { Face } from '../Face';

/** A face, a name and a username, with whatever acts on them at the end. */
export const PersonRow = memo(function PersonRow({
  person,
  detail,
  online,
  onPress,
  right,
  role = 'button',
  checked,
  on,
}: {
  person: SocialPerson;
  /** In place of the username. */
  detail?: string;
  online?: boolean;
  onPress?: () => void;
  right?: ReactNode;
  role?: 'button' | 'checkbox';
  checked?: boolean;
  on?: ColorValue;
}) {
  const { colors } = useTheme();
  const second = detail ?? (person.username ? `@${person.username}` : '');
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', paddingRight: GUTTER }}>
      <Pressable
        disabled={!onPress}
        onPress={onPress}
        accessibilityRole={onPress ? role : undefined}
        accessibilityState={checked === undefined ? undefined : { checked }}
        accessibilityLabel={[person.name, second, online ? 'online' : ''].filter(Boolean).join(', ')}
        android_ripple={{ color: colors.hairline }}
        style={{ flex: 1, flexDirection: 'row', alignItems: 'center', gap: SPACE.md, paddingLeft: GUTTER, paddingRight: SPACE.md, paddingVertical: SPACE.sm + 2 }}
      >
        <Face person={person} size={46} online={online} on={on} />
        <View style={{ flex: 1 }}>
          <T variant="strong" numberOfLines={1} style={{ fontSize: 16 }}>
            {person.name}
          </T>
          {second ? (
            <T variant="label" numberOfLines={1} style={{ fontWeight: '400' }}>
              {second}
            </T>
          ) : null}
        </View>
      </Pressable>
      {right}
    </View>
  );
});

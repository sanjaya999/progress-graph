/** People as faces: one, or two overlapping for a group, with an online dot and an unread count. */
import type { SocialPerson } from '@progress-graph/core';
import { memo } from 'react';
import type { ReactNode } from 'react';
import { StyleSheet, View } from 'react-native';
import type { ColorValue } from 'react-native';

import { Avatar, T } from '../../components/ui';
import type { Chat } from '../../lib/social';
import { useTheme } from '../../lib/theme';
import { RADIUS } from '../../lib/tokens';

type Faced = Pick<SocialPerson, 'name' | 'avatarUrl'>;

export const firstName = (name: string) => name.trim().split(/\s+/)[0] || name;

export const Face = memo(function Face({
  person,
  size = 44,
  online = false,
  /** The surface behind, which rings the dot. */
  on,
}: {
  person: Faced;
  size?: number;
  online?: boolean;
  on?: ColorValue;
}) {
  const { colors, surfaces } = useTheme();
  const dot = Math.max(10, Math.round(size * 0.26));
  return (
    <View style={{ width: size, height: size }}>
      <Avatar name={person.name} uri={person.avatarUrl} size={size} />
      {online ? (
        <View
          style={[
            styles.dot,
            { width: dot, height: dot, backgroundColor: colors.done, borderColor: on ?? surfaces.canvas, borderWidth: size > 30 ? 2 : 1.5 },
          ]}
        />
      ) : null}
    </View>
  );
});

/** Two faces in the space of one, the first in front. */
export const GroupFace = memo(function GroupFace({ people, size = 44, on }: { people: readonly Faced[]; size?: number; on?: ColorValue }) {
  const { surfaces } = useTheme();
  const small = Math.round(size * 0.68);
  if (people.length < 2) return <Face person={people[0] ?? { name: '', avatarUrl: null }} size={size} />;
  return (
    <View style={{ width: size, height: size }}>
      <View style={styles.back}>
        <Avatar name={people[1].name} uri={people[1].avatarUrl} size={small} />
      </View>
      <View style={[styles.front, { borderColor: on ?? surfaces.canvas }]}>
        <Avatar name={people[0].name} uri={people[0].avatarUrl} size={small} />
      </View>
    </View>
  );
});

export function ChatFace({ chat, size = 44, on }: { chat: Chat; size?: number; on?: ColorValue }) {
  const [other] = chat.others;
  if (chat.kind === 'dm' && other) return <Face person={other.person} size={size} online={other.online} on={on} />;
  return <GroupFace people={chat.others.map((member) => member.person)} size={size} on={on} />;
}

/** A row of small overlapping faces, such as who has read a message. */
export function FacePile({ people, size = 16, max = 5, on }: { people: readonly Faced[]; size?: number; max?: number; on?: ColorValue }) {
  const { surfaces } = useTheme();
  const shown = people.slice(0, max);
  return (
    <View style={styles.pile}>
      {shown.map((person, index) => (
        <View key={index} style={[styles.ring, { borderColor: on ?? surfaces.canvas, marginLeft: index ? -size * 0.35 : 0 }]}>
          <Avatar name={person.name} uri={person.avatarUrl} size={size} />
        </View>
      ))}
      {people.length > max ? (
        <T variant="caption" style={{ marginLeft: 3, fontSize: 11 }}>
          +{people.length - max}
        </T>
      ) : null}
    </View>
  );
}

/** How many are unread, in the primary color. Muted chats use the quiet one. */
export function Count({ value, quiet = false }: { value: number; quiet?: boolean }) {
  const { colors, surfaces } = useTheme();
  if (value <= 0) return null;
  return (
    <View style={[styles.count, { backgroundColor: quiet ? surfaces.sunken : surfaces.primary }]}>
      <T
        variant="caption"
        maxFontSizeMultiplier={1.3}
        color={quiet ? colors.ink2 : colors.onPrimary}
        style={{ fontSize: 11, lineHeight: 14, fontWeight: '700' }}
      >
        {value > 99 ? '99+' : value}
      </T>
    </View>
  );
}

/** Puts a count on the corner of a face. */
export function Badged({ value, quiet, children }: { value: number; quiet?: boolean; children: ReactNode }) {
  const { surfaces } = useTheme();
  return (
    <View>
      {children}
      {value > 0 ? (
        <View style={[styles.badge, { borderColor: surfaces.canvas }]}>
          <Count value={value} quiet={quiet} />
        </View>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  dot: { position: 'absolute', right: 0, bottom: 0, borderRadius: RADIUS.pill },
  back: { position: 'absolute', right: 0, top: 0 },
  front: { position: 'absolute', left: -2, bottom: -2, borderWidth: 2, borderRadius: RADIUS.pill },
  pile: { flexDirection: 'row', alignItems: 'center' },
  ring: { borderWidth: 1, borderRadius: RADIUS.pill },
  count: { minWidth: 20, height: 20, paddingHorizontal: 5, borderRadius: RADIUS.pill, alignItems: 'center', justifyContent: 'center' },
  badge: { position: 'absolute', top: -5, right: -5, borderWidth: 2, borderRadius: RADIUS.pill },
});

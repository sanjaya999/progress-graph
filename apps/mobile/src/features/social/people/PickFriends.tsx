/** Friends with a check each, for a new group or more members. */
import type { SocialPerson } from '@progress-graph/core';
import { Check } from 'lucide-react-native';
import { useCallback, useMemo, useState } from 'react';
import type { ReactElement } from 'react';
import { FlatList, View } from 'react-native';

import { EmptyState, Field, Loading } from '../../../components/ui';
import { haptics } from '../../../lib/haptics';
import { usePeople } from '../../../lib/social';
import { useTheme } from '../../../lib/theme';
import { GUTTER, RADIUS, SPACE } from '../../../lib/tokens';
import { PersonRow } from './PersonRow';

export function PickFriends({
  picked,
  onToggle,
  exclude,
  limit,
  header,
}: {
  picked: ReadonlySet<string>;
  onToggle: (id: string) => void;
  exclude?: ReadonlySet<string>;
  /** Most that can be picked. */
  limit: number;
  header?: ReactElement;
}) {
  const { friends, loading } = usePeople();
  const [query, setQuery] = useState('');
  const everyone = useMemo(
    () => friends.filter((person) => !exclude?.has(person.id)).sort((a, b) => a.name.localeCompare(b.name)),
    [friends, exclude],
  );
  const wanted = query.trim().toLowerCase();
  const shown = wanted ? everyone.filter((person) => person.name.toLowerCase().includes(wanted) || person.username.includes(wanted)) : everyone;
  const full = picked.size >= limit;

  const renderItem = useCallback(
    ({ item }: { item: SocialPerson }) => {
      const on = picked.has(item.id);
      return (
        <PersonRow
          person={item}
          role="checkbox"
          checked={on}
          onPress={
            on || !full
              ? () => {
                  haptics.select();
                  onToggle(item.id);
                }
              : undefined
          }
          right={<Tick on={on} />}
        />
      );
    },
    [picked, full, onToggle],
  );

  return (
    <FlatList
      data={shown}
      extraData={picked}
      keyExtractor={(person) => person.id}
      renderItem={renderItem}
      keyboardShouldPersistTaps="handled"
      style={{ flex: 1 }}
      contentContainerStyle={{ paddingBottom: SPACE.xxl }}
      ListHeaderComponent={
        <View>
          {header}
          {everyone.length > 7 ? (
            <View style={{ paddingHorizontal: GUTTER, paddingVertical: SPACE.sm }}>
              <Field placeholder="Find a friend" value={query} onChangeText={setQuery} autoCorrect={false} />
            </View>
          ) : null}
        </View>
      }
      ListEmptyComponent={loading ? <Loading /> : <EmptyState text={wanted ? 'No match' : 'No one else to add'} />}
    />
  );
}

function Tick({ on }: { on: boolean }) {
  const { colors, surfaces } = useTheme();
  return (
    <View
      importantForAccessibility="no-hide-descendants"
      style={{
        width: 26,
        height: 26,
        borderRadius: RADIUS.pill,
        alignItems: 'center',
        justifyContent: 'center',
        borderWidth: on ? 0 : 2,
        borderColor: colors.strong,
        backgroundColor: on ? surfaces.primary : 'transparent',
      }}
    >
      {on ? <Check size={16} color={colors.onPrimary} strokeWidth={3} /> : null}
    </View>
  );
}

/** A set that toggles, for `PickFriends`. */
export function usePicked(): [ReadonlySet<string>, (id: string) => void, () => void] {
  const [picked, setPicked] = useState<ReadonlySet<string>>(new Set());
  const toggle = useCallback((id: string) => {
    setPicked((current) => {
      const next = new Set(current);
      if (!next.delete(id)) next.add(id);
      return next;
    });
  }, []);
  const clear = useCallback(() => setPicked(new Set()), []);
  return [picked, toggle, clear];
}

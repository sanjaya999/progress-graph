import { SOCIAL_LIMITS } from '@progress-graph/core';
import { router } from 'expo-router';
import { useMemo, useState } from 'react';
import { KeyboardAvoidingView, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Button, Field, T } from '../../../components/ui';
import { haptics } from '../../../lib/haptics';
import { social, usePeople } from '../../../lib/social';
import { GUTTER, SPACE } from '../../../lib/tokens';
import { GroupFace } from '../Face';
import { Page, PageHeader, useAction } from '../kit';
import { PickFriends, usePicked } from '../people/PickFriends';

export function NewGroup() {
  const insets = useSafeAreaInsets();
  const { friends } = usePeople();
  const [picked, toggle] = usePicked();
  const [title, setTitle] = useState('');
  const { busy, run } = useAction();
  const people = useMemo(() => friends.filter((person) => picked.has(person.id)), [friends, picked]);
  const create = () =>
    run('create', async () => {
      const id = await social.createGroup(title.trim(), [...picked]);
      haptics.success();
      router.replace({ pathname: '/chat/[id]', params: { id } });
    });
  return (
    <Page>
      <PageHeader title="New group" />
      <KeyboardAvoidingView behavior="padding" style={{ flex: 1 }}>
        <PickFriends
          picked={picked}
          onToggle={toggle}
          limit={SOCIAL_LIMITS.groupMembers - 1}
          header={
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: SPACE.lg, padding: GUTTER }}>
              {people.length ? <GroupFace people={people} size={60} /> : null}
              <View style={{ flex: 1 }}>
                <Field placeholder="Group name (optional)" value={title} onChangeText={setTitle} maxLength={SOCIAL_LIMITS.groupTitle} />
              </View>
            </View>
          }
        />
        <View style={{ paddingHorizontal: GUTTER, paddingTop: SPACE.sm, paddingBottom: insets.bottom + SPACE.md, gap: SPACE.sm }}>
          <T variant="caption" style={{ textAlign: 'center' }}>
            {picked.size ? `${picked.size} picked` : 'Pick friends'}
          </T>
          <Button label="Create" disabled={picked.size === 0} loading={busy === 'create'} onPress={() => void create()} />
        </View>
      </KeyboardAvoidingView>
    </Page>
  );
}

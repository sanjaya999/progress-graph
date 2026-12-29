import { useState } from 'react';
import type { ReactNode } from 'react';
import { RefreshControl, ScrollView } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { MenuHost } from '../../components/Dropdown';
import { useTheme } from '../../lib/theme';
import { SPACE } from '../../lib/tokens';
import { Page, PageHeader } from '../social/kit';
import { reloadBoard } from './parts';
import { StepBoardList } from './StepBoardList';

/** The weekly steps as a page: the leaderboard, and Compare with its own choice in `above`. */
export function StepBoardPage({ title, myId, withEveryone, above }: { title: string; myId: string; withEveryone?: boolean; above?: ReactNode }) {
  const { colors } = useTheme();
  const insets = useSafeAreaInsets();
  const [refreshing, setRefreshing] = useState(false);
  const pull = async () => {
    setRefreshing(true);
    await reloadBoard();
    setRefreshing(false);
  };
  return (
    <MenuHost>
      <Page>
        <PageHeader title={title} />
        <ScrollView
          contentContainerStyle={{ paddingBottom: insets.bottom + SPACE.xxl }}
          refreshControl={<RefreshControl refreshing={refreshing} onRefresh={() => void pull()} colors={[colors.ink]} progressBackgroundColor={colors.sheet} />}
        >
          {above}
          <StepBoardList myId={myId} withEveryone={withEveryone} />
        </ScrollView>
      </Page>
    </MenuHost>
  );
}

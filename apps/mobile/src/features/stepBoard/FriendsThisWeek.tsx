/** The Walk page's short group: the first three friends by steps this week, and the reader's own place. */
import { stepBoardTop } from '@progress-graph/core';
import { router } from 'expo-router';
import { ChevronRight } from 'lucide-react-native';
import { Pressable, View } from 'react-native';

import { Button, Divider, Row, Section, T } from '../../components/ui';
import { useAuth } from '../../lib/auth';
import { haptics } from '../../lib/haptics';
import { usePeople, useSocialStatus } from '../../lib/social';
import { useStepBoard } from '../../lib/stepBoard';
import { useTheme } from '../../lib/theme';
import { GUTTER, SPACE } from '../../lib/tokens';
import { useAction } from '../social/kit';
import { joinBoard, NobodyElse, placeLabel, SHARES_STEPS, StepRow, useFreshBoard } from './parts';

export function FriendsThisWeek() {
  const { account, status: auth } = useAuth();
  const { colors } = useTheme();
  const { state: social } = useSocialStatus();
  const { friends, loading } = usePeople();
  const { board, status } = useStepBoard();
  const { busy, run } = useAction();
  useFreshBoard();

  // Offline mode has no friends, and an older server has no list.
  if (auth !== 'signedIn' || !account || !board || status === 'missing') return null;
  const hasFriends = friends.length > 0;

  let body;
  if (board.joined) {
    const top = stepBoardTop(board.thisWeek, account.id);
    body = (
      <>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={`Friends this week. ${top.map((row) => placeLabel(row, row.person.id === account.id)).join('. ')}`}
          accessibilityHint="Shows everyone"
          android_ripple={{ color: colors.hairline }}
          onPress={() => router.push({ pathname: '/compare', params: { view: 'steps' } })}
        >
          {top.map((row) => (
            <StepRow key={row.person.id} row={row} isMe={row.person.id === account.id} />
          ))}
        </Pressable>
        {board.thisWeek.length === 1 ? <NobodyElse hasFriends={hasFriends} /> : null}
      </>
    );
  } else if (social === 'setup' || (social === 'ready' && !loading && !hasFriends)) {
    body = <NobodyElse hasFriends={false} />;
  } else if (hasFriends || social === 'locked') {
    body = (
      <Row style={{ justifyContent: 'space-between', flexWrap: 'wrap', gap: SPACE.sm, paddingHorizontal: GUTTER }}>
        <T variant="label" style={{ flexShrink: 1 }}>
          {SHARES_STEPS}
        </T>
        <Button small label="Join" loading={busy === 'join'} onPress={() => void run('join', () => joinBoard().then(haptics.success))} />
      </Row>
    );
  } else return null;

  return (
    <>
      <Divider />
      <Section title="Friends this week" action={board.joined ? <ChevronRight size={18} color={colors.ink3} /> : undefined}>
        <View style={{ paddingBottom: SPACE.lg }}>{body}</View>
      </Section>
    </>
  );
}

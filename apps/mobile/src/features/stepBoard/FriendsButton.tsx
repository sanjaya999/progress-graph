/** The Walk page's way to the friends' weekly steps: one button, and everything else in its sheet. */
import { router } from 'expo-router';
import { UsersRound } from 'lucide-react-native';
import { useState } from 'react';
import { View } from 'react-native';

import { IconButton, Sheet } from '../../components/ui';
import { useAuth } from '../../lib/auth';
import { usePeople, useSocialStatus } from '../../lib/social';
import { useStepBoard } from '../../lib/stepBoard';
import { CONTROL, GUTTER, SPACE } from '../../lib/tokens';
import { NobodyElse, useFreshBoard } from './parts';
import { StepBoardList } from './StepBoardList';

const TITLE = 'Friends this week';

export function FriendsButton() {
  const { account, status: auth } = useAuth();
  const { state: social } = useSocialStatus();
  const { friends, loading } = usePeople();
  const { board, status } = useStepBoard();
  const [open, setOpen] = useState(false);
  useFreshBoard();

  // Offline mode has no friends, and an older server has no list.
  if (auth !== 'signedIn' || !account || !board || status === 'missing') return null;
  const isAlone = !board.joined && (social === 'setup' || (social === 'ready' && !loading && friends.length === 0));
  const addFriends = () => {
    setOpen(false);
    router.push('/people');
  };

  return (
    <>
      <IconButton icon={UsersRound} label={TITLE} size={CONTROL.button} onPress={() => setOpen(true)} />
      <Sheet visible={open} onClose={() => setOpen(false)} title={TITLE}>
        <View style={{ marginHorizontal: -GUTTER, marginVertical: -SPACE.md }}>
          {isAlone ? <NobodyElse hasFriends={false} onAdd={addFriends} /> : <StepBoardList myId={account.id} onAddFriends={addFriends} />}
        </View>
      </Sheet>
    </>
  );
}

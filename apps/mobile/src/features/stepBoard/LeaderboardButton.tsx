/** The Walk page's way to the weekly steps: one button, and everything else in its sheet. */
import { router } from 'expo-router';
import { Trophy } from 'lucide-react-native';
import { useState } from 'react';
import { View } from 'react-native';

import { IconButton, Sheet } from '../../components/ui';
import { useAuth } from '../../lib/auth';
import { useStepBoard } from '../../lib/stepBoard';
import { CONTROL, GUTTER, SPACE } from '../../lib/tokens';
import { useFreshBoard } from './parts';
import { StepBoardList } from './StepBoardList';

const TITLE = 'Leaderboard';

export function LeaderboardButton() {
  const { account, status: auth } = useAuth();
  const { board, status } = useStepBoard();
  const [open, setOpen] = useState(false);
  useFreshBoard();

  // Offline mode has nobody to compare with, and an older server has no list.
  if (auth !== 'signedIn' || !account || !board || status === 'missing') return null;
  const leaveFor = (path: '/people' | '/social-setup') => {
    setOpen(false);
    router.push(path);
  };

  return (
    <>
      <IconButton icon={Trophy} label={TITLE} size={CONTROL.button} onPress={() => setOpen(true)} />
      <Sheet visible={open} onClose={() => setOpen(false)} title={TITLE}>
        <View style={{ marginHorizontal: -GUTTER, marginVertical: -SPACE.md }}>
          <StepBoardList myId={account.id} withEveryone onLeave={leaveFor} />
        </View>
      </Sheet>
    </>
  );
}

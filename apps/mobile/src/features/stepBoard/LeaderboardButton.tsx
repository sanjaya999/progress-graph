/** The Walk page's way to the weekly steps. */
import { router } from 'expo-router';
import { Trophy } from 'lucide-react-native';

import { IconButton } from '../../components/ui';
import { useAuth } from '../../lib/auth';
import { useStepBoard } from '../../lib/stepBoard';
import { CONTROL } from '../../lib/tokens';
import { useFreshBoard } from './parts';

export function LeaderboardButton() {
  const { account, status: auth } = useAuth();
  const { board, status } = useStepBoard();
  useFreshBoard();
  // Offline mode has nobody to compare with, and an older server has no list.
  if (auth !== 'signedIn' || !account || !board || status === 'missing') return null;
  return <IconButton icon={Trophy} label="Leaderboard" size={CONTROL.button} onPress={() => router.push('/leaderboard')} />;
}

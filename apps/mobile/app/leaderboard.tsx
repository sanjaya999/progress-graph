import { Redirect } from 'expo-router';

import { Loading } from '../src/components/ui';
import { Page } from '../src/features/social/kit';
import { StepBoardPage } from '../src/features/stepBoard/StepBoardPage';
import { useAuth } from '../src/lib/auth';

/** Weekly steps of everyone or of friends. Opened from the Walk page. */
export default function LeaderboardScreen() {
  const { account, status } = useAuth();
  if (status === 'loading') return <Page><Loading /></Page>;
  // Offline mode has nobody to compare with.
  if (status !== 'signedIn' || !account) return <Redirect href="/" />;
  return <StepBoardPage title="Leaderboard" myId={account.id} withEveryone />;
}

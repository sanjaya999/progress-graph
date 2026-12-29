/** This week's and last week's steps: everyone or friends in the Walk page's sheet, friends in Compare. */
import { useEffect, useState } from 'react';
import type { ReactNode } from 'react';
import { View } from 'react-native';

import { WalkTracker } from '../../../modules/walk-tracker';
import { Button, Divider, EmptyState, ListRow, Loading, Segmented, Toggle } from '../../components/ui';
import { haptics } from '../../lib/haptics';
import { usePeople, useSocialStatus } from '../../lib/social';
import { stepBoard, useStepBoard } from '../../lib/stepBoard';
import { GUTTER, SPACE } from '../../lib/tokens';
import { useAction } from '../social/kit';
import { joinBoard, NobodyElse, reloadBoard, SHARES_STEPS, StepRow, useFreshBoard } from './parts';
import type { Placed } from './parts';

type Scope = 'everyone' | 'friends';
const SCOPES: ReadonlyArray<{ value: Scope; label: string }> = [
  { value: 'everyone', label: 'Global' },
  { value: 'friends', label: 'Friends' },
];
type Week = 'thisWeek' | 'lastWeek';
const WEEKS: ReadonlyArray<{ value: Week; label: string }> = [
  { value: 'thisWeek', label: 'This week' },
  { value: 'lastWeek', label: 'Last week' },
];

export function StepBoardList({
  myId,
  withEveryone = false,
  onLeave,
}: {
  myId: string;
  withEveryone?: boolean;
  /** Opens another page, so a sheet can close first. */
  onLeave: (path: '/people' | '/social-setup') => void;
}) {
  const { board, status, everyone, everyoneStatus } = useStepBoard();
  const { state: social } = useSocialStatus();
  const { friends } = usePeople();
  const [choice, setChoice] = useState<Scope>('everyone');
  const [week, setWeek] = useState<Week>('thisWeek');
  const { busy, run } = useAction();
  useFreshBoard();
  const joined = board?.joined ?? false;
  useEffect(() => {
    // Again with every new reading of the friends' list, which follows the page and the app.
    if (withEveryone && joined) void stepBoard.refreshEveryone();
  }, [withEveryone, joined, board]);

  if (!board) {
    if (status === 'loading') return <Loading />;
    if (status === 'missing') return <EmptyState text="Not available yet" />;
    return <CannotLoad onRetry={reloadBoard} />;
  }
  if (!joined) {
    if (social === 'setup') return <EmptyState text="Choose your name first" action={<Button label="Set up profile" onPress={() => onLeave('/social-setup')} />} />;
    // An iPhone counts nothing here, so joining from it would only show a 0.
    if (!WalkTracker.available) return <EmptyState text="Join on your Android phone" />;
    return <EmptyState text={SHARES_STEPS} action={<Button label="Join" loading={busy === 'join'} onPress={() => void run('join', () => joinBoard().then(haptics.success))} />} />;
  }

  // An older server knows friends only.
  const hasScopes = withEveryone && everyoneStatus !== 'missing';
  const scope = hasScopes ? choice : 'friends';
  const setShown = (isShown: boolean) => void run('shown', () => stepBoard.setShown(isShown));

  let list: ReactNode;
  if (scope === 'friends') {
    const rows = board[week].map(({ person, ...row }): Placed => ({ ...row, name: person.name, avatarUrl: person.avatarUrl, isMe: person.id === myId }));
    list = (
      <>
        <Rows rows={rows} />
        {week === 'thisWeek' && rows.length === 1 ? <NobodyElse hasFriends={friends.length > 0} onAdd={() => onLeave('/people')} /> : null}
        <Switch label="Share my steps" detail="Friends see your weekly total. Off deletes it everywhere." onChange={() => void run('leave', stepBoard.leave)} />
      </>
    );
  } else if (!everyone) {
    list = everyoneStatus === 'failed' ? <CannotLoad onRetry={stepBoard.refreshEveryone} /> : <Loading />;
  } else if (!everyone.isShown) {
    list = <EmptyState text={SHARES_STEPS} action={<Button label="Show me" loading={busy === 'shown'} onPress={() => setShown(true)} />} />;
  } else {
    list = (
      <>
        <Rows rows={everyone[week].map(({ person, ...row }): Placed => ({ ...row, avatarUrl: person?.avatarUrl ?? null }))} />
        <Switch label="Show me in Global" detail={SHARES_STEPS} onChange={setShown} />
      </>
    );
  }

  return (
    <View>
      <View style={{ paddingHorizontal: GUTTER, paddingTop: SPACE.md, paddingBottom: SPACE.lg, gap: SPACE.md }}>
        {hasScopes ? <Segmented options={SCOPES} value={scope} onChange={setChoice} /> : null}
        <Segmented options={WEEKS} value={week} onChange={setWeek} />
      </View>
      {list}
    </View>
  );
}

function Rows({ rows }: { rows: readonly Placed[] }) {
  if (rows.length === 0) return <EmptyState text="No steps last week" />;
  return rows.map((row, index) => (
    // Strangers come without an id, and nothing in a row is kept between readings.
    <View key={index}>
      {index ? <Divider inset={GUTTER} /> : null}
      <StepRow row={row} />
    </View>
  ));
}

function Switch({ label, detail, onChange }: { label: string; detail: string; onChange: (on: boolean) => void }) {
  return (
    <View style={{ marginTop: SPACE.xl }}>
      <Divider />
      <ListRow title={label} detail={detail} right={<Toggle label={label} value onChange={onChange} />} />
    </View>
  );
}

function CannotLoad({ onRetry }: { onRetry: () => Promise<void> }) {
  return <EmptyState text="Can’t load steps" action={<Button small variant="secondary" label="Retry" onPress={() => void onRetry()} />} />;
}

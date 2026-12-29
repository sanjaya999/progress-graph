/** This week's and last week's steps: everyone or friends on the leaderboard, friends in Compare. */
import { router } from 'expo-router';
import { useEffect, useState } from 'react';
import type { ReactNode } from 'react';
import { View } from 'react-native';

import { WalkTracker } from '../../../modules/walk-tracker';
import { Dropdown } from '../../components/Dropdown';
import { Button, Divider, EmptyState, ListRow, Loading, Row, Toggle } from '../../components/ui';
import { haptics } from '../../lib/haptics';
import { usePeople, useSocialStatus } from '../../lib/social';
import { stepBoard, useStepBoard } from '../../lib/stepBoard';
import { GUTTER, SPACE } from '../../lib/tokens';
import { useAction } from '../social/kit';
import { ReportSheet } from '../social/people/ReportSheet';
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

export function StepBoardList({ myId, withEveryone = false }: { myId: string; withEveryone?: boolean }) {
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
    if (social === 'setup') return <EmptyState text="Choose your name first" action={<Button label="Set up profile" onPress={() => router.push('/social-setup')} />} />;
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
        {week === 'thisWeek' && rows.length === 1 ? <NobodyElse hasFriends={friends.length > 0} onAdd={() => router.push('/people')} /> : null}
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
      <Row style={{ flexWrap: 'wrap', gap: SPACE.sm, paddingHorizontal: GUTTER, paddingVertical: SPACE.lg }}>
        {hasScopes ? <Dropdown label="Who" options={SCOPES} value={scope} onChange={setChoice} /> : null}
        <Dropdown label="When" options={WEEKS} value={week} onChange={setWeek} />
      </Row>
      {list}
    </View>
  );
}

function Rows({ rows }: { rows: readonly Placed[] }) {
  const [reported, setReported] = useState<Placed | null>(null);
  const [reporting, setReporting] = useState(false);
  const report = (row: Placed) => {
    setReported(row);
    setReporting(true);
  };
  if (rows.length === 0) return <EmptyState text="No steps last week" />;
  return (
    <>
      {rows.map((row, index) => (
        // Strangers come without an id, and nothing in a row is kept between readings.
        <View key={index}>
          {index ? <Divider inset={GUTTER} /> : null}
          <StepRow row={row} onPress={row.report ? () => report(row) : undefined} />
        </View>
      ))}
      <ReportSheet
        key={reported?.report}
        name={reported?.name ?? ''}
        hint="You won’t see them here again."
        visible={reporting}
        onSend={(reason, note) => stepBoard.report(reported?.report ?? '', reason, note)}
        onClose={() => setReporting(false)}
      />
    </>
  );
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

/** Everyone who joined, this week and last week: in the Walk page's sheet, and in Compare. */
import { useState } from 'react';
import { View } from 'react-native';

import { WalkTracker } from '../../../modules/walk-tracker';
import { Button, Divider, EmptyState, ListRow, Loading, Segmented, Toggle } from '../../components/ui';
import { haptics } from '../../lib/haptics';
import { usePeople } from '../../lib/social';
import { stepBoard, useStepBoard } from '../../lib/stepBoard';
import { GUTTER, SPACE } from '../../lib/tokens';
import { useAction } from '../social/kit';
import { joinBoard, NobodyElse, reloadBoard, SHARES_STEPS, StepRow, useFreshBoard } from './parts';

type Week = 'thisWeek' | 'lastWeek';
const WEEKS: ReadonlyArray<{ value: Week; label: string }> = [
  { value: 'thisWeek', label: 'This week' },
  { value: 'lastWeek', label: 'Last week' },
];

export function StepBoardList({ myId, onAddFriends }: { myId: string; onAddFriends: () => void }) {
  const { board, status } = useStepBoard();
  const { friends } = usePeople();
  const [week, setWeek] = useState<Week>('thisWeek');
  const { busy, run } = useAction();
  useFreshBoard();

  if (!board) {
    if (status === 'loading') return <Loading />;
    if (status === 'missing') return <EmptyState text="Not available yet" />;
    return <EmptyState text="Can’t load steps" action={<Button small variant="secondary" label="Retry" onPress={() => void reloadBoard()} />} />;
  }
  if (!board.joined) {
    // An iPhone counts nothing here, so joining from it would only show a 0.
    if (!WalkTracker.available) return <EmptyState text="Join on your Android phone" />;
    return <EmptyState text={SHARES_STEPS} action={<Button label="Join" loading={busy === 'join'} onPress={() => void run('join', () => joinBoard().then(haptics.success))} />} />;
  }

  const rows = board[week];
  return (
    <View>
      <View style={{ paddingHorizontal: GUTTER, paddingTop: SPACE.md, paddingBottom: SPACE.lg }}>
        <Segmented options={WEEKS} value={week} onChange={setWeek} />
      </View>
      {rows.map((row, index) => (
        <View key={row.person.id}>
          {index ? <Divider inset={GUTTER} /> : null}
          <StepRow row={row} isMe={row.person.id === myId} />
        </View>
      ))}
      {rows.length === 0 ? <EmptyState text="Nobody took part last week" /> : null}
      {week === 'thisWeek' && rows.length === 1 ? <NobodyElse hasFriends={friends.length > 0} onAdd={onAddFriends} /> : null}
      <View style={{ marginTop: SPACE.xl }}>
        <Divider />
        <ListRow
          title="Share my steps"
          detail="Friends see your weekly total. Off deletes it."
          right={<Toggle label="Share my steps" value onChange={() => void run('leave', stepBoard.leave)} />}
        />
      </View>
    </View>
  );
}

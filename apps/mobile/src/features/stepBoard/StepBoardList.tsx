/** This week's and last week's steps: friends or everyone on the leaderboard, friends in Compare. */
import { router } from 'expo-router';
import { useEffect, useState } from 'react';
import type { ReactNode } from 'react';
import { StyleSheet, View } from 'react-native';

import { WalkTracker } from '../../../modules/walk-tracker';
import { Figure, RangeRow, useCardWidth } from '../../components/graph/GraphCard';
import { TextTabs } from '../../components/TextTabs';
import { Button, EmptyState, Loading, T, Toggle } from '../../components/ui';
import { haptics } from '../../lib/haptics';
import { usePeople, useSocialStatus } from '../../lib/social';
import { stepBoard, useStepBoard } from '../../lib/stepBoard';
import { gapToNext } from '../../lib/stepBoard/lanes';
import { useTheme, useTint } from '../../lib/theme';
import { quietOn } from '../../lib/tint';
import { JOINT, RADIUS, SPACE } from '../../lib/tokens';
import { ordinal } from '../social/compare/standing';
import { useAction } from '../social/kit';
import { Lanes } from './Lanes';
import { CardButton, friendRows, joinBoard, NobodyElse, reloadBoard, SHARES_STEPS, useFreshBoard } from './parts';
import type { Placed } from './parts';

type Scope = 'everyone' | 'friends';
const SCOPES: ReadonlyArray<{ value: Scope; label: string }> = [
  { value: 'friends', label: 'Friends' },
  { value: 'everyone', label: 'Global' },
];
type Week = 'thisWeek' | 'lastWeek';
const WEEKS: ReadonlyArray<{ value: Week; label: string; spoken: string }> = [
  { value: 'thisWeek', label: 'This week', spoken: 'This week' },
  { value: 'lastWeek', label: 'Last week', spoken: 'Last week' },
];

export function StepBoardList({ myId, withEveryone = false }: { myId: string; withEveryone?: boolean }) {
  const { board, status, everyone, everyoneStatus } = useStepBoard();
  const { state: social } = useSocialStatus();
  const { friends } = usePeople();
  const [choice, setChoice] = useState<Scope>('friends');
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
    if (social === 'setup') return <Plea text="Choose your name first" action={<CardButton label="Set up profile" onPress={() => router.push('/social-setup')} />} />;
    // An iPhone counts nothing here, so joining from it would only show a 0.
    if (!WalkTracker.available) return <Plea text="Join on your Android phone" />;
    return <Plea text={SHARES_STEPS} action={<CardButton label="Join" isBusy={busy === 'join'} onPress={() => void run('join', () => joinBoard().then(haptics.success))} />} />;
  }

  // An older server knows friends only.
  const hasScopes = withEveryone && everyoneStatus !== 'missing';
  const scope = hasScopes ? choice : 'friends';
  const setShown = (isShown: boolean) => void run('shown', () => stepBoard.setShown(isShown));

  let list: ReactNode;
  if (scope === 'friends') {
    const rows = friendRows(board[week], myId);
    list = (
      <>
        <Board rows={rows} of={`of ${rows.length}`} week={week} onWeek={setWeek}>
          {week === 'thisWeek' && rows.length === 1 ? <NobodyElse hasFriends={friends.length > 0} onAdd={() => router.push('/people')} /> : null}
        </Board>
        <Switch label="Share my steps" detail="Friends see your weekly total. Off deletes it everywhere." onChange={() => void run('leave', stepBoard.leave)} />
      </>
    );
  } else if (!everyone) {
    list = everyoneStatus === 'failed' ? <CannotLoad onRetry={stepBoard.refreshEveryone} /> : <Loading />;
  } else if (!everyone.isShown) {
    list = <Plea text={SHARES_STEPS} action={<CardButton label="Show me" isBusy={busy === 'shown'} onPress={() => setShown(true)} />} />;
  } else {
    const rows = everyone[week].map(({ person, ...row }): Placed => ({ ...row, avatarUrl: person?.avatarUrl ?? null }));
    list = (
      <>
        {/* The server lists the first of everyone, so how many there are is not known. */}
        <Board rows={rows} of="of everyone" week={week} onWeek={setWeek} />
        <Switch label="Show me in Global" detail={SHARES_STEPS} onChange={setShown} />
      </>
    );
  }

  return (
    <View>
      {hasScopes ? <TextTabs label="Who" size={22} options={SCOPES} value={scope} onChange={setChoice} /> : null}
      <View style={styles.list}>{list}</View>
    </View>
  );
}

const SIDE = SPACE.lg;

/** The card: the reader's place, everyone's lane, and the week. */
function Board({ rows, of, week, onWeek, children }: { rows: readonly Placed[]; of: string; week: Week; onWeek: (week: Week) => void; children?: ReactNode }) {
  const { colors } = useTheme();
  const tint = useTint();
  const width = useCardWidth();
  const me = rows.find((row) => row.isMe);
  const figure = me ? ordinal(me.rank) : '–';
  return (
    <View style={[styles.board, { backgroundColor: tint.stage }]}>
      <View accessible accessibilityLabel={me ? `You are ${figure} ${of}, ${gapToNext(rows)}` : 'No steps last week'} style={styles.headline}>
        <Figure size={54}>{figure}</Figure>
        <View style={styles.fill}>
          <T numberOfLines={1} maxFontSizeMultiplier={1.15} style={styles.unit}>
            {me ? of : 'no steps of yours'}
          </T>
          <T numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.7} maxFontSizeMultiplier={1.15} color={tint.tone} style={styles.beside}>
            {me ? gapToNext(rows) : 'in that week'}
          </T>
        </View>
      </View>
      <View style={styles.lanes}>
        <Lanes rows={rows} width={width - 2 * SIDE} isOnStage />
        {children ? <View style={styles.more}>{children}</View> : null}
      </View>
      <View style={styles.weeks}>
        <RangeRow options={WEEKS} value={week} onChange={onWeek} color={tint.tone} quiet={quietOn(tint.stage, colors)} />
      </View>
    </View>
  );
}

/** What to do before there is a list, on the same card. */
function Plea({ text, action }: { text: string; action?: ReactNode }) {
  const tint = useTint();
  return (
    <View style={[styles.plea, { backgroundColor: tint.stage }]}>
      <T maxFontSizeMultiplier={1.3} style={styles.pleaText}>
        {text}
      </T>
      {action}
    </View>
  );
}

function Switch({ label, detail, onChange }: { label: string; detail: string; onChange: (on: boolean) => void }) {
  const { colors, surfaces } = useTheme();
  return (
    <View style={[styles.switch, { backgroundColor: surfaces.card }]}>
      <View style={styles.fill}>
        <T maxFontSizeMultiplier={1.3} style={styles.switchName}>
          {label}
        </T>
        <T maxFontSizeMultiplier={1.3} color={colors.ink2} style={styles.switchText}>
          {detail}
        </T>
      </View>
      <Toggle label={label} value onChange={onChange} />
    </View>
  );
}

function CannotLoad({ onRetry }: { onRetry: () => Promise<void> }) {
  return <EmptyState text="Can’t load steps" action={<Button small variant="secondary" label="Retry" onPress={() => void onRetry()} />} />;
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  list: { paddingTop: SPACE.sm },
  board: {
    marginHorizontal: SPACE.lg,
    paddingTop: SPACE.lg,
    borderTopLeftRadius: RADIUS.ribbon,
    borderTopRightRadius: RADIUS.ribbon,
    borderBottomLeftRadius: RADIUS.sm,
    borderBottomRightRadius: RADIUS.sm,
  },
  headline: { flexDirection: 'row', alignItems: 'baseline', gap: 10, paddingLeft: 20, paddingRight: SPACE.md, paddingBottom: SPACE.lg },
  unit: { fontSize: 15, lineHeight: 20, fontWeight: '500' },
  beside: { fontSize: 16, lineHeight: 24, fontWeight: '500' },
  lanes: { paddingHorizontal: SIDE },
  more: { paddingTop: SPACE.lg, paddingLeft: SPACE.xs },
  weeks: { paddingLeft: SPACE.sm, paddingTop: SPACE.sm, paddingBottom: 6 },
  plea: { marginHorizontal: SPACE.lg, padding: SPACE.xl, gap: SPACE.xxl, borderRadius: RADIUS.ribbon },
  pleaText: { fontSize: 22, lineHeight: 30, fontWeight: '700', letterSpacing: -0.2 },
  switch: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 14,
    marginHorizontal: SPACE.lg,
    marginTop: JOINT,
    paddingVertical: 14,
    paddingLeft: SPACE.xl,
    paddingRight: SPACE.lg,
    borderTopLeftRadius: RADIUS.sm,
    borderTopRightRadius: RADIUS.sm,
    borderBottomLeftRadius: RADIUS.ribbon,
    borderBottomRightRadius: RADIUS.ribbon,
  },
  switchName: { fontSize: 17, lineHeight: 23, fontWeight: '500' },
  switchText: { fontSize: 14, lineHeight: 19 },
});

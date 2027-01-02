/** Friends on the Walk page: the first lanes of this week's steps, and the way to all of them. */
import { router } from 'expo-router';
import { ChevronRight } from 'lucide-react-native';
import { memo } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';

import { WalkTracker } from '../../../../modules/walk-tracker';
import { useCardWidth } from '../../../components/graph/GraphCard';
import { T } from '../../../components/ui';
import { useAuth } from '../../../lib/auth';
import { haptics } from '../../../lib/haptics';
import { usePeople, useSocialStatus } from '../../../lib/social';
import { useStepBoard } from '../../../lib/stepBoard';
import { gapToNext, lanesAtHome } from '../../../lib/stepBoard/lanes';
import { useTheme } from '../../../lib/theme';
import { GUTTER, RADIUS, SPACE } from '../../../lib/tokens';
import { ordinal } from '../../social/compare/standing';
import { useAction } from '../../social/kit';
import { Lanes } from '../../stepBoard/Lanes';
import { CardButton, friendRows, joinBoard, NobodyElse, SHARES_STEPS, useFreshBoard } from '../../stepBoard/parts';

const SIDE = 14;

export const FriendsCard = memo(function FriendsCard() {
  const { account, status: auth } = useAuth();
  const { board, status } = useStepBoard();
  const { state: social } = useSocialStatus();
  const { friends } = usePeople();
  const { colors, surfaces } = useTheme();
  const { busy, run } = useAction();
  const width = useCardWidth();
  useFreshBoard();
  // Offline mode has nobody to compare with, and an older server has no list.
  if (auth !== 'signedIn' || !account || !board || status === 'missing') return null;

  const rows = board.joined ? friendRows(board.thisWeek, account.id) : [];
  const me = rows.find((row) => row.isMe);
  const isAlone = rows.length < 2;
  return (
    <>
      <View style={styles.head}>
        <T accessibilityRole="header" maxFontSizeMultiplier={1.3} style={styles.heading}>
          Friends
        </T>
        <Pressable accessibilityRole="button" accessibilityLabel="Leaderboard" onPress={() => router.push('/leaderboard')} style={({ pressed }) => [styles.all, { opacity: pressed ? 0.6 : 1 }]}>
          <T maxFontSizeMultiplier={1.3} color={colors.primary} style={styles.allName}>
            Leaderboard
          </T>
          <ChevronRight size={20} color={colors.primary} strokeWidth={2.2} />
        </Pressable>
      </View>
      <View style={[styles.card, { backgroundColor: surfaces.card }]}>
        {!board.joined ? (
          <View style={styles.join}>
            <T maxFontSizeMultiplier={1.3} style={styles.text}>
              {social === 'setup' ? 'Choose your name, then see who walks more.' : `See who walks more this week. ${SHARES_STEPS}`}
            </T>
            {social === 'setup' ? (
              <CardButton label="Set up profile" onPress={() => router.push('/social-setup')} />
            ) : WalkTracker.available ? (
              <CardButton label="Join" isBusy={busy === 'join'} onPress={() => void run('join', () => joinBoard().then(haptics.success))} />
            ) : null}
          </View>
        ) : isAlone ? (
          <View style={styles.alone}>
            <NobodyElse hasFriends={friends.length > 0} onAdd={() => router.push('/people')} />
          </View>
        ) : (
          <>
            {me ? (
              <T numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.75} maxFontSizeMultiplier={1.3} style={styles.place}>
                {`${ordinal(me.rank)}, ${gapToNext(rows)}`}
              </T>
            ) : null}
            <Lanes rows={lanesAtHome(rows)} width={width - 2 * SIDE} />
          </>
        )}
      </View>
    </>
  );
});

const styles = StyleSheet.create({
  head: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingTop: 22, paddingBottom: 2, paddingLeft: GUTTER, paddingRight: SPACE.xs },
  heading: { fontSize: 22, lineHeight: 28, fontWeight: '700', letterSpacing: -0.2 },
  all: { height: 48, flexDirection: 'row', alignItems: 'center', gap: 2, paddingHorizontal: 10 },
  allName: { fontSize: 15, lineHeight: 20, fontWeight: '700' },
  card: { marginHorizontal: SPACE.lg, paddingHorizontal: SIDE, paddingTop: SIDE, paddingBottom: SPACE.md, borderRadius: RADIUS.ribbon },
  place: { paddingHorizontal: 6, paddingBottom: SPACE.sm, fontSize: 16, lineHeight: 22, fontWeight: '500' },
  join: { alignItems: 'flex-start', gap: SPACE.lg, paddingHorizontal: 6, paddingTop: 6, paddingBottom: SPACE.sm },
  alone: { paddingLeft: 6, paddingBottom: 2 },
  text: { fontSize: 16, lineHeight: 23 },
});

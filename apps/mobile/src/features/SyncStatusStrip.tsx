/**
 * One line about changes not yet on the server, floating above the bottom of the
 * screen so it never moves the content under the user's thumb. Hidden while
 * online and fully synced.
 */
import { useEffect, useState } from 'react';
import { Alert, Animated, Pressable } from 'react-native';

import { Row, T } from '../components/ui';
import { errorMessage } from '../lib/api';
import { formatAmount, shortDate } from '../lib/format';
import { toast } from '../lib/haptics';
import type { OutboxOp } from '../lib/outbox';
import { outbox, useSyncStatus } from '../lib/sync';
import { QUIET_NOTICE_DELAY_MS, changeCount, syncNotice } from '../lib/syncNotice';
import type { SyncAction, SyncNotice } from '../lib/syncNotice';
import { useTheme } from '../lib/theme';
import { GUTTER, HAIRLINE, RADIUS, SPACE } from '../lib/tokens';

/** Critically damped: settles without overshoot on every 120Hz frame. */
const ENTER_SPRING = { stiffness: 400, damping: 40, mass: 1 };

function describe(op: OutboxOp): string {
  switch (op.kind) {
    case 'checkin.upsert':
      return `Check-in for ${op.periodKey}`;
    case 'checkin.delete':
      return `Cleared check-in for ${op.periodKey}`;
    case 'water.add':
      return `Water +${op.amountMl} ml on ${shortDate(op.dateKey)}`;
    case 'water.remove':
      return `Undo water ${op.amountMl} ml on ${shortDate(op.dateKey)}`;
    case 'nutrition.add':
      return `${op.name} on ${shortDate(op.dateKey)}`;
    case 'nutrition.remove':
      return `Delete ${op.name} on ${shortDate(op.dateKey)}`;
    case 'weight.save':
      return `Weigh-in ${formatAmount(op.weightKg)} kg on ${shortDate(op.dateKey)}`;
    case 'weight.remove':
      return `Delete weigh-in on ${shortDate(op.dateKey)}`;
    case 'note.save':
      return `${op.field === 'gratitude' ? 'Gratitude' : 'Reflection'} for ${shortDate(op.dateKey)}`;
    case 'workout.create':
      return `${op.title} on ${shortDate(op.dateKey)}`;
    case 'workout.update':
      return `${op.title} on ${shortDate(op.dateKey)}, continued`;
    case 'workout.delete':
      return `Delete ${op.title} on ${shortDate(op.dateKey)}`;
    case 'task.create':
      return `Goal “${op.title}”`;
    case 'task.update':
      return `Change to “${op.label}”`;
    case 'task.delete':
      return `Delete “${op.label}”`;
  }
}

const report = (error: unknown) => toast(errorMessage(error), { alert: true });
const retry = () => outbox.retry().catch(report);

/** Lists what the server refused and why, and offers to drop it, or also to send it again. */
function askAboutBlocked(blocked: ReturnType<typeof useSyncStatus>['blocked'], withRetry: boolean) {
  Alert.alert(
    withRetry ? `${changeCount(blocked.length)} couldn’t sync` : `Discard ${changeCount(blocked.length)}?`,
    blocked.map((entry) => `${describe(entry.op)}: ${entry.blocked?.message}`).join('\n'),
    [
      { text: 'Keep', style: 'cancel' },
      { text: 'Discard', style: 'destructive', onPress: () => void outbox.discardBlocked().catch(report) },
      ...(withRetry ? [{ text: 'Retry', onPress: () => void retry() }] : []),
    ],
  );
}

/**
 * Holds back a quiet notice until it has lasted `QUIET_NOTICE_DELAY_MS`. Once the
 * strip is showing it stays until everything has synced, so it never flickers.
 */
function useSteadyNotice(notice: SyncNotice | null): SyncNotice | null {
  const [revealed, setRevealed] = useState(false);
  // Adjusting state while rendering: the strip appears or clears in the same frame as the status.
  if (notice === null && revealed) setRevealed(false);
  if (notice?.urgent && !revealed) setRevealed(true);
  const waiting = notice !== null && !revealed;
  useEffect(() => {
    if (!waiting) return;
    const timer = setTimeout(() => setRevealed(true), QUIET_NOTICE_DELAY_MS);
    return () => clearTimeout(timer);
  }, [waiting]);
  return revealed ? notice : null;
}

/** Rises into place once, when the strip first appears. */
function useEnterMotion(): Animated.Value {
  const [enter] = useState(() => new Animated.Value(0));
  useEffect(() => {
    Animated.spring(enter, { ...ENTER_SPRING, toValue: 1, useNativeDriver: true }).start();
  }, [enter]);
  return enter;
}

/** The same news as one short line of text, for a page where nothing may float over the content. */
export function useSyncLine(): { text: string; failed: boolean; onPress?: () => void } | null {
  const notice = useSteadyNotice(syncNotice(useSyncStatus()));
  const { blocked } = useSyncStatus();
  if (!notice) return null;
  const failed = blocked.length > 0;
  const onPress = failed ? () => askAboutBlocked(blocked, true) : notice.actions.includes('retry') ? () => void retry() : undefined;
  return { text: notice.short, failed, onPress };
}

export function SyncStatusStrip() {
  const notice = useSteadyNotice(syncNotice(useSyncStatus()));
  return notice ? <FloatingNotice notice={notice} /> : null;
}

function FloatingNotice({ notice }: { notice: SyncNotice }) {
  const { colors, surfaces } = useTheme();
  const enter = useEnterMotion();
  const { blocked } = useSyncStatus();

  const actions: Record<SyncAction, { label: string; onPress: () => void }> = {
    retry: { label: 'Retry', onPress: retry },
    discard: { label: 'Discard', onPress: () => askAboutBlocked(blocked, false) },
  };

  return (
    <Animated.View
      style={{
        position: 'absolute',
        left: GUTTER,
        right: GUTTER,
        bottom: SPACE.md,
        opacity: enter,
        transform: [{ translateY: enter.interpolate({ inputRange: [0, 1], outputRange: [SPACE.lg, 0] }) }],
      }}
    >
      <Row
        style={{
          paddingHorizontal: SPACE.lg,
          paddingVertical: SPACE.md,
          gap: SPACE.lg,
          borderRadius: RADIUS.md,
          borderWidth: HAIRLINE,
          borderColor: colors.hairline,
          backgroundColor: surfaces.sheet,
        }}
      >
        <T
          variant="label"
          numberOfLines={1}
          style={{ flex: 1 }}
          color={blocked.length ? colors.ink : undefined}
          accessibilityLiveRegion="polite"
        >
          {notice.label}
        </T>
        {notice.actions.map((key) => actions[key]).map((action) => (
          <Pressable key={action.label} accessibilityRole="button" hitSlop={8} onPress={action.onPress}>
            <T variant="label" color={colors.ink} style={{ fontWeight: '700' }}>
              {action.label}
            </T>
          </Pressable>
        ))}
      </Row>
    </Animated.View>
  );
}

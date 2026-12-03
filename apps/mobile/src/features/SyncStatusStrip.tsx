/** One hairline line about changes not yet on the server. Hidden while online and fully synced. */
import { useEffect, useState } from 'react';
import { Alert, Pressable, View } from 'react-native';

import { Divider, Row, T } from '../components/ui';
import { errorMessage } from '../lib/api';
import { formatAmount, shortDate } from '../lib/format';
import { toast } from '../lib/haptics';
import type { OutboxOp } from '../lib/outbox';
import { outbox, useSyncStatus } from '../lib/sync';
import { QUIET_NOTICE_DELAY_MS, changeCount, syncNotice } from '../lib/syncNotice';
import type { SyncAction, SyncNotice } from '../lib/syncNotice';
import { useTheme } from '../lib/theme';
import { GUTTER } from '../lib/tokens';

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
    case 'weight.save':
      return `Weigh-in ${formatAmount(op.weightKg)} kg on ${shortDate(op.dateKey)}`;
    case 'note.save':
      return `Reflection for ${shortDate(op.dateKey)}`;
    case 'workout.create':
      return `${op.title} on ${shortDate(op.dateKey)}`;
  }
}

const report = (error: unknown) => toast(errorMessage(error), { alert: true });
const retry = () => outbox.retry().catch(report);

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

export function SyncStatusStrip() {
  const { colors } = useTheme();
  const status = useSyncStatus();
  const { blocked } = status;
  const notice = useSteadyNotice(syncNotice(status));
  if (!notice) return null;

  const discard = () =>
    Alert.alert(
      `Discard ${changeCount(blocked.length)}?`,
      blocked.map((entry) => `${describe(entry.op)}: ${entry.blocked?.message}`).join('\n'),
      [
        { text: 'Keep', style: 'cancel' },
        { text: 'Discard', style: 'destructive', onPress: () => void outbox.discardBlocked().catch(report) },
      ],
    );

  const actions: Record<SyncAction, { label: string; onPress: () => void }> = {
    retry: { label: 'Retry', onPress: retry },
    discard: { label: 'Discard', onPress: discard },
  };

  return (
    <View>
      <Divider />
      <Row style={{ paddingHorizontal: GUTTER, paddingVertical: 10, gap: 16 }}>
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
      <Divider />
    </View>
  );
}

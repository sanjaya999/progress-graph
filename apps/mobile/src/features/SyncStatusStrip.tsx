/** One hairline line about changes not yet on the server. Hidden while online and fully synced. */
import { Alert, Pressable, View } from 'react-native';

import { Divider, GUTTER, Row, T } from '../components/ui';
import { errorMessage } from '../lib/api';
import { formatAmount, shortDate } from '../lib/format';
import { toast } from '../lib/haptics';
import type { OutboxOp } from '../lib/outbox';
import { outbox, useSyncStatus } from '../lib/sync';
import { useTheme } from '../lib/theme';

const changes = (count: number) => `${count} ${count === 1 ? 'change' : 'changes'}`;

function describe(op: OutboxOp): string {
  switch (op.kind) {
    case 'checkin.upsert':
      return `Check-in for ${op.periodKey}`;
    case 'checkin.delete':
      return `Cleared check-in for ${op.periodKey}`;
    case 'water.add':
      return `Water +${op.amountMl} ml on ${shortDate(op.dateKey)}`;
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

export function SyncStatusStrip() {
  const { colors } = useTheme();
  const { offline, syncing, pending, blocked } = useSyncStatus();

  const discard = () =>
    Alert.alert(
      `Discard ${changes(blocked.length)}?`,
      blocked.map((entry) => `${describe(entry.op)}: ${entry.blocked?.message}`).join('\n'),
      [
        { text: 'Keep', style: 'cancel' },
        { text: 'Discard', style: 'destructive', onPress: () => void outbox.discardBlocked().catch(report) },
      ],
    );

  let label: string;
  let actions: Array<{ label: string; onPress: () => void }> = [];
  if (blocked.length) {
    label = `${changes(blocked.length)} couldn’t sync`;
    actions = [
      { label: 'Retry', onPress: retry },
      { label: 'Discard', onPress: discard },
    ];
  } else if (offline) {
    label = pending ? `Offline · ${pending} pending sync` : 'Offline · Showing saved data';
  } else if (syncing) {
    label = `Syncing ${changes(pending)}…`;
  } else if (pending) {
    label = `${changes(pending)} waiting to sync`;
    actions = [{ label: 'Retry', onPress: retry }];
  } else {
    return null;
  }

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
          {label}
        </T>
        {actions.map((action) => (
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

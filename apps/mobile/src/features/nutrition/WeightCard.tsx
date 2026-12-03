import { addDays } from '@progress-graph/core';
import { useEffect, useState } from 'react';
import { Alert, View } from 'react-native';

import { LineChart } from '../../components/charts';
import { Button, ErrorBanner, Field, Row, T } from '../../components/ui';
import { api, errorMessage } from '../../lib/api';
import type { ServerWeightLog } from '../../lib/api';
import { formatAmount, longDate, parsePositive, shortDate } from '../../lib/format';
import { haptics, toast } from '../../lib/haptics';
import { useResource } from '../../lib/hooks';
import { outbox, savedLabel, useSyncStatus } from '../../lib/sync';
import { GUTTER } from '../../lib/tokens';
import { scheduleWidgetRefresh } from '../../widgets/refreshWidgets';

export function WeightCard({
  dateKey,
  entry,
  onSaved,
  onChanged,
}: {
  dateKey: string;
  /** The weigh-in already stored for this date. */
  entry: ServerWeightLog | null | undefined;
  /** Receives the weigh-in as it will appear once synced. */
  onSaved: (entry: ServerWeightLog) => void;
  /** After a weigh-in was removed. */
  onChanged: () => void;
}) {
  // A queued save for this date would bring a removed weigh-in back.
  const { pending } = useSyncStatus();
  const history = useResource('weight:30d', () => api.weight.history('30d'));
  const [input, setInput] = useState('');
  const [selected, setSelected] = useState<number | null>(null);
  const [busy, setBusy] = useState(false);

  const entryId = entry?.id;
  const weightKg = entry?.weightKg;
  useEffect(() => setInput(weightKg === undefined ? '' : formatAmount(weightKg)), [entryId, weightKg, dateKey]);

  const series = history.data?.series ?? [];
  const latest = series.at(-1);
  const weekAgo = latest && [...series].reverse().find((point) => point.dateKey <= addDays(latest.dateKey, -7));
  const change = latest && weekAgo ? latest.movingAvg7d - weekAgo.movingAvg7d : null;
  const point = selected === null ? latest : series[selected];

  const run = async (action: () => Promise<void>) => {
    setBusy(true);
    try {
      await action();
      haptics.success();
      await history.reload();
      onChanged();
      scheduleWidgetRefresh();
    } catch (error) {
      Alert.alert('Couldn’t save', errorMessage(error));
    } finally {
      setBusy(false);
    }
  };

  const save = () => {
    const weightKg = parsePositive(input);
    if (!weightKg || weightKg > 700) return Alert.alert('Check the weight', 'Enter your weight in kilograms.');
    outbox.enqueue({ kind: 'weight.save', dateKey, weightKg }).then(
      () => {
        haptics.success();
        toast(savedLabel('Weigh-in saved'));
        onSaved({ ...entry, id: entry?.id ?? `pending-weight-${dateKey}`, dateKey, weightKg });
      },
      (error) => Alert.alert('Couldn’t save', errorMessage(error)),
    );
  };

  return (
    <View style={{ paddingHorizontal: GUTTER, gap: 12 }}>
      <ErrorBanner message={history.error} onRetry={history.reload} />
      <View>
        <T variant="title">{point ? `${formatAmount(point.weightKg)} kg` : '—'}</T>
        <T variant="label">
          {point
            ? `${shortDate(point.dateKey)} · 7-day avg ${point.movingAvg7d.toFixed(1)} kg${
                selected === null && change !== null
                  ? ` · ${change > 0 ? '+' : change < 0 ? '−' : ''}${Math.abs(change).toFixed(1)} kg / week`
                  : ''
              }`
            : 'Log your first weigh-in below.'}
        </T>
      </View>
      {series.length > 1 ? (
        <LineChart
          height={160}
          values={series.map((p) => p.movingAvg7d)}
          dots={series.map((p) => p.weightKg)}
          labels={series.map((p) => shortDate(p.dateKey))}
          selected={selected}
          onSelect={setSelected}
          accessibilityLabel={`Body weight over 30 days with 7-day average, latest ${latest?.weightKg} kilograms`}
        />
      ) : null}
      <Row style={{ gap: 10, alignItems: 'flex-end' }}>
        <View style={{ flex: 1 }}>
          <Field
            label={`Weigh-in for ${longDate(dateKey)} (kg)`}
            keyboardType="decimal-pad"
            value={input}
            onChangeText={setInput}
            placeholder="72.5"
          />
        </View>
        <Button label={entry ? 'Update' : 'Save'} onPress={save} loading={busy} />
      </Row>
      {entry ? (
        <Button
          small
          variant="ghost"
          label="Remove this weigh-in"
          disabled={busy || pending > 0}
          onPress={() => run(async () => void (await api.weight.remove(entry.id)))}
        />
      ) : null}
    </View>
  );
}

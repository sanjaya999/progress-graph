/** Confirms, runs and sums up the upload of an offline backup into the signed-in account. */
import { formatDateKey } from '@progress-graph/core';
import { useState } from 'react';
import { View } from 'react-native';

import { Button, ProgressBar, Sheet, T } from '../../components/ui';
import { errorMessage } from '../../lib/api';
import { useAuth } from '../../lib/auth';
import { dateLabel, todayKey } from '../../lib/format';
import { haptics } from '../../lib/haptics';
import type { OfflineSnapshot } from '../../lib/local';
import type { ImportProgress, ImportResult } from '../../lib/onlineImport';
import { useTheme } from '../../lib/theme';
import { SPACE } from '../../lib/tokens';
import { uploadBackup } from './uploadBackup';

type Phase =
  | { kind: 'confirm' }
  | { kind: 'running'; progress: ImportProgress }
  | { kind: 'finished'; result: ImportResult }
  | { kind: 'failed'; message: string };

const plural = (count: number, one: string, many: string) => `${count} ${count === 1 ? one : many}`;

/** "3 goals · 120 check-ins · 8 workouts", leaving out what the backup has none of. */
export function backupContents(snapshot: OfflineSnapshot): string {
  const { data } = snapshot;
  const parts = [
    data.goals.length && plural(data.goals.length, 'goal', 'goals'),
    data.checkIns.length && plural(data.checkIns.length, 'check-in', 'check-ins'),
    data.tasks.length && plural(data.tasks.length, 'task', 'tasks'),
    data.workouts.length && plural(data.workouts.length, 'workout', 'workouts'),
    data.calorieLogs.length && plural(data.calorieLogs.length, 'food log', 'food logs'),
    data.weightLogs.length && plural(data.weightLogs.length, 'weigh-in', 'weigh-ins'),
  ].filter((part): part is string => Boolean(part));
  return parts.length ? parts.join(' · ') : 'No logged records';
}

/** Rendered while there is a backup to upload; slides itself out, then calls `onClose`. */
export function UploadSheet({
  snapshot,
  onClose,
  onFinished,
  declineLabel = 'Cancel',
}: {
  snapshot: OfflineSnapshot;
  onClose: () => void;
  /** Called after each run that reached the end, with or without failed items. */
  onFinished?: (result: ImportResult) => void;
  declineLabel?: string;
}) {
  const { account } = useAuth();
  const { colors } = useTheme();
  const [phase, setPhase] = useState<Phase>({ kind: 'confirm' });
  const [open, setOpen] = useState(true);
  const exported = dateLabel(formatDateKey(new Date(snapshot.exportedAt)), todayKey());

  const run = async () => {
    if (!account) return;
    haptics.tap();
    setPhase({ kind: 'running', progress: { done: 0, total: 0 } });
    try {
      const result = await uploadBackup(snapshot, account.id, (progress) => setPhase({ kind: 'running', progress }));
      if (result.failures.length === 0) haptics.success();
      else haptics.error();
      setPhase({ kind: 'finished', result });
      onFinished?.(result);
    } catch (error) {
      haptics.error();
      setPhase({ kind: 'failed', message: errorMessage(error) });
    }
  };

  const running = phase.kind === 'running';
  const retry = <Button label="Try again" onPress={run} />;
  const close = <Button variant="secondary" label="Done" onPress={() => setOpen(false)} />;

  const footer =
    phase.kind === 'confirm' ? (
      <>
        <Button label="Upload" onPress={run} disabled={!account} />
        <Button variant="ghost" label={declineLabel} onPress={() => setOpen(false)} />
      </>
    ) : phase.kind === 'running' ? null : phase.kind === 'finished' && phase.result.failures.length === 0 ? (
      close
    ) : (
      <>
        {retry}
        {close}
      </>
    );

  return (
    <Sheet
      visible={open}
      title="Upload offline data"
      onClose={onClose}
      // The run continues either way; keeping the sheet up keeps its progress in view.
      onBack={running ? () => {} : undefined}
      footer={footer}
    >
      {phase.kind === 'confirm' ? (
        <>
          <View style={{ gap: SPACE.xs }}>
            <T variant="strong">{`${snapshot.profile.name}’s data from ${exported}`}</T>
            <T variant="label">{backupContents(snapshot)}</T>
          </View>
          <T muted>
            Everything is added to this account. Nothing already in it is removed, but your preferences and nutrition
            targets change to the backup’s.
          </T>
        </>
      ) : null}

      {phase.kind === 'running' ? (
        <View style={{ gap: SPACE.md }}>
          <ProgressBar percent={phase.progress.total ? (phase.progress.done / phase.progress.total) * 100 : 0} />
          <T variant="strong">
            {phase.progress.total ? `${phase.progress.done} of ${phase.progress.total}` : 'Starting…'}
          </T>
          <T variant="label">Keep the app open until it finishes.</T>
        </View>
      ) : null}

      {phase.kind === 'finished' ? (
        <View style={{ gap: SPACE.md }}>
          <T variant="strong">
            {phase.result.failures.length === 0
              ? 'Everything is in your account.'
              : `${plural(phase.result.failures.length, 'item', 'items')} didn’t upload.`}
          </T>
          <T variant="label">
            {`${plural(phase.result.imported, 'item', 'items')} uploaded${
              phase.result.alreadyDone ? ` · ${phase.result.alreadyDone} already there from an earlier try` : ''
            }`}
          </T>
          {phase.result.failures.length > 0 ? (
            <>
              <T variant="label">Try again to retry them. Finished items are skipped, so nothing is copied twice.</T>
              {phase.result.failures.slice(0, 20).map((failure, index) => (
                <View key={`${failure.item}-${index}`} style={{ gap: 2 }}>
                  <T>{failure.item}</T>
                  <T variant="caption" color={colors.miss}>
                    {failure.message}
                  </T>
                </View>
              ))}
              {phase.result.failures.length > 20 ? (
                <T variant="caption">{`And ${phase.result.failures.length - 20} more`}</T>
              ) : null}
            </>
          ) : null}
        </View>
      ) : null}

      {phase.kind === 'failed' ? (
        <View style={{ gap: SPACE.sm }}>
          <T variant="strong">The upload stopped.</T>
          <T variant="label" color={colors.miss}>
            {phase.message}
          </T>
        </View>
      ) : null}
    </Sheet>
  );
}

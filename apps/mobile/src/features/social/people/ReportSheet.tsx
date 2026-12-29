import { REPORT_REASONS } from '@progress-graph/core';
import type { ReportReason } from '@progress-graph/core';
import { useState } from 'react';
import { View } from 'react-native';

import { Button, Field, Pill, Sheet, T } from '../../../components/ui';
import { SPACE } from '../../../lib/tokens';
import { firstName } from '../Face';
import { useAction } from '../kit';

const LABELS: Record<ReportReason, string> = {
  spam: 'Spam',
  harassment: 'Harassment',
  inappropriate: 'Inappropriate',
  impersonation: 'Impersonation',
  other: 'Something else',
};

export function ReportSheet({
  name,
  hint,
  visible,
  onSend,
  onClose,
}: {
  name: string;
  /** What happens next, beside that they will not be told. */
  hint: string;
  visible: boolean;
  onSend: (reason: ReportReason, note: string) => Promise<void>;
  onClose: () => void;
}) {
  const [reason, setReason] = useState<ReportReason | null>(null);
  const [note, setNote] = useState('');
  const { busy, run } = useAction();
  const send = (picked: ReportReason) =>
    void run('report', () => onSend(picked, note), 'Report sent').then((worked) => worked && onClose());
  return (
    <Sheet
      visible={visible}
      title={`Report ${firstName(name)}`}
      onClose={onClose}
      footer={<Button label="Send report" disabled={!reason} loading={busy === 'report'} onPress={() => reason && send(reason)} />}
    >
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: SPACE.sm }}>
        {REPORT_REASONS.map((option) => (
          <Pill key={option} label={LABELS[option]} selected={option === reason} onPress={() => setReason(option)} />
        ))}
      </View>
      <Field placeholder="What happened? (optional)" multiline maxLength={1_000} value={note} onChangeText={setNote} />
      <T variant="caption">They won’t be told. {hint}</T>
    </Sheet>
  );
}

import { REPORT_REASONS } from '@progress-graph/core';
import type { ReportReason, SocialPerson } from '@progress-graph/core';
import { useState } from 'react';
import { View } from 'react-native';

import { Button, Field, Pill, Sheet, T } from '../../../components/ui';
import { social } from '../../../lib/social';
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

export function ReportSheet({ person, visible, onClose }: { person: SocialPerson; visible: boolean; onClose: () => void }) {
  const [reason, setReason] = useState<ReportReason | null>(null);
  const [note, setNote] = useState('');
  const { busy, run } = useAction();
  const send = (picked: ReportReason) =>
    void run('report', () => social.report(person.id, picked, note), 'Report sent').then((worked) => worked && onClose());
  return (
    <Sheet
      visible={visible}
      title={`Report ${firstName(person.name)}`}
      onClose={onClose}
      footer={<Button label="Send report" disabled={!reason} loading={busy === 'report'} onPress={() => reason && send(reason)} />}
    >
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: SPACE.sm }}>
        {REPORT_REASONS.map((option) => (
          <Pill key={option} label={LABELS[option]} selected={option === reason} onPress={() => setReason(option)} />
        ))}
      </View>
      <Field placeholder="What happened? (optional)" multiline maxLength={1_000} value={note} onChangeText={setNote} />
      <T variant="caption">They won’t be told. We can’t read your messages, so describe what matters.</T>
    </Sheet>
  );
}

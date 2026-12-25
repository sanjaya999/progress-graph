/** My own side: how friends see me, what they may know, my devices and my recovery code. */
import { SOCIAL_LIMITS } from '@progress-graph/core';
import type { SocialPerson, SocialProfile } from '@progress-graph/core';
import { KeyRound, Share2 } from 'lucide-react-native';
import { useCallback, useEffect, useState } from 'react';
import { Alert, View } from 'react-native';

import { Button, Divider, Field, ListRow, Loading, Row, Section, Sheet, T, Toggle } from '../../../components/ui';
import { errorMessage } from '../../../lib/api';
import { haptics } from '../../../lib/haptics';
import { social, usePendingLinks } from '../../../lib/social';
import type { Attachment } from '../../../lib/social';
import { useTheme } from '../../../lib/theme';
import { GUTTER, SPACE } from '../../../lib/tokens';
import { useAction } from '../kit';
import { clockTime } from '../when';
import { shareUsername } from './invite';
import { PersonRow } from './PersonRow';
import { PhotoField } from './PhotoField';
import { RecoveryCode } from './RecoveryCode';
import { CheckCode } from './Setup';
import { UsernameField } from './UsernameField';
import { canUse, useUsername } from './useUsername';

export function MyProfile({ me }: { me: SocialProfile }) {
  const { busy, run } = useAction();
  const [code, setCode] = useState<string | null>(null);
  const newCode = () =>
    Alert.alert('New recovery code?', 'The old code stops working.', [
      { text: 'Cancel', style: 'cancel' },
      { text: 'New code', onPress: () => void run('code', async () => setCode(await social.newRecoveryCode())) },
    ]);
  return (
    <View>
      <Devices />
      <About me={me} />
      <Divider />
      <PrivacyRows me={me} />
      <Divider />
      <ListRow icon={Share2} title="Share my username" onPress={() => void shareUsername(me.username).catch(() => {})} />
      <Divider inset={GUTTER} />
      <ListRow icon={KeyRound} title="New recovery code" detail={busy === 'code' ? 'Making one' : undefined} onPress={newCode} />
      <Divider />
      <Blocked />
      <Sheet visible={code !== null} title="New code" onClose={() => setCode(null)}>
        {code ? <RecoveryCode code={code} onSaved={() => setCode(null)} /> : null}
      </Sheet>
    </View>
  );
}

function About({ me }: { me: SocialProfile }) {
  const [name, setName] = useState(me.name);
  const [bio, setBio] = useState(me.bio ?? '');
  const [username, setUsername] = useState(me.username);
  const [picture, setPicture] = useState<Attachment | null>(null);
  const status = useUsername(username, me.username);
  const { busy, run } = useAction();
  const dirty = name.trim() !== me.name || bio.trim() !== (me.bio ?? '') || username !== me.username;
  const save = () => run('save', () => social.updateProfile({ name: name.trim(), bio: bio.trim() || null, username }), 'Saved');
  const changePhoto = (next: Attachment) => {
    setPicture(next);
    void run('photo', () => social.setAvatar(next)).then((worked) => {
      if (!worked) setPicture(null);
    });
  };
  return (
    <View style={{ padding: GUTTER, gap: SPACE.lg }}>
      <PhotoField name={me.name} uri={picture?.uri ?? me.avatarUrl} busy={busy === 'photo'} onPick={changePhoto} />
      <Field label="Name" value={name} onChangeText={setName} maxLength={SOCIAL_LIMITS.displayName} />
      <UsernameField value={username} onChange={setUsername} status={status} />
      <Field label="Bio" value={bio} onChangeText={setBio} maxLength={SOCIAL_LIMITS.bio} placeholder="Optional" />
      {/* Always laid out, so typing never moves the rows below. */}
      <Button label="Save" disabled={!dirty || !name.trim() || !canUse(status)} loading={busy === 'save'} onPress={() => void save()} />
    </View>
  );
}

/** The two privacy switches. They flip at once and go back if the server refuses. */
export function PrivacyRows({ me }: { me: SocialProfile }) {
  const { run } = useAction();
  const [wanted, setWanted] = useState<Partial<Pick<SocialProfile, 'readReceipts' | 'showOnline'>>>({});
  const set = (change: typeof wanted) => {
    setWanted((current) => ({ ...current, ...change }));
    void run('privacy', () => social.updateProfile(change)).then(() => setWanted({}));
  };
  const { readReceipts, showOnline } = { ...me, ...wanted };
  return (
    <>
      <ListRow
        title="Read receipts"
        detail="Off hides others’ too"
        right={<Toggle label="Read receipts" value={readReceipts} onChange={(on) => set({ readReceipts: on })} />}
      />
      <Divider inset={GUTTER} />
      <ListRow
        title="Online and typing"
        detail="Off hides others’ too"
        right={<Toggle label="Online and typing" value={showOnline} onChange={(on) => set({ showOnline: on })} />}
      />
    </>
  );
}

function Devices() {
  const links = usePendingLinks();
  const { surfaces } = useTheme();
  const { busy, run } = useAction();
  if (!links.length) return null;
  return (
    <View style={{ backgroundColor: surfaces.sunken }}>
      {links.map((link) => (
        <View key={link.id} style={{ padding: GUTTER, gap: SPACE.md }}>
          <View>
            <T variant="strong">New device</T>
            <T variant="label">{`Asked at ${clockTime(link.createdAt)}. Approve only if it shows the same numbers.`}</T>
          </View>
          <CheckCode code={link.checkCode} />
          <Row style={{ gap: SPACE.sm }}>
            <Button variant="secondary" label="Refuse" style={{ flex: 1 }} disabled={busy !== null} onPress={() => void run('refuse', () => social.refuseLink(link.id))} />
            <Button
              label="Approve"
              style={{ flex: 1 }}
              loading={busy === link.id}
              onPress={() => void run(link.id, () => social.approveLink(link.id).then(haptics.success), 'Approved')}
            />
          </Row>
        </View>
      ))}
    </View>
  );
}

function Blocked() {
  const [people, setPeople] = useState<SocialPerson[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const { busy, run } = useAction();
  const load = useCallback(() => {
    setError(null);
    social.blocked().then(setPeople, (reason: unknown) => setError(errorMessage(reason)));
  }, []);
  useEffect(load, [load]);
  return (
    <Section title="Blocked" action={error ? <Button small variant="ghost" label="Retry" onPress={load} /> : null}>
      {error ? (
        <T variant="label" style={{ paddingHorizontal: GUTTER }}>
          {error}
        </T>
      ) : !people ? (
        <Loading />
      ) : people.length === 0 ? (
        <T variant="label" style={{ paddingHorizontal: GUTTER }}>
          Nobody
        </T>
      ) : (
        people.map((person) => (
          <PersonRow
            key={person.id}
            person={person}
            right={
              <Button
                small
                variant="secondary"
                label="Unblock"
                loading={busy === person.id}
                onPress={() =>
                  void run(person.id, () => social.unblock(person.id)).then((worked) => {
                    if (worked) setPeople((current) => current?.filter((other) => other.id !== person.id) ?? null);
                  })
                }
              />
            }
          />
        ))
      )}
    </Section>
  );
}

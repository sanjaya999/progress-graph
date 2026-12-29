/** One person: message, compare, check the security code, and the ways to step back from them. */
import type { SocialPerson } from '@progress-graph/core';
import { Ban, Flag, ShieldAlert, ShieldCheck, UserMinus } from 'lucide-react-native';
import { useMemo, useState } from 'react';
import { Alert, View } from 'react-native';

import { closeModal } from '../../../components/ModalScreen';
import { Button, Divider, EmptyState, ListRow, Loading, Row, T, Toggle } from '../../../components/ui';
import { haptics } from '../../../lib/haptics';
import { social, useChats, usePeople } from '../../../lib/social';
import type { Chat } from '../../../lib/social';
import { useTheme } from '../../../lib/theme';
import { GUTTER, SPACE } from '../../../lib/tokens';
import { Face, firstName } from '../Face';
import { openChat, openCompare, openedPerson, useAction } from '../kit';
import { ReportSheet } from './ReportSheet';
import { SecuritySheet } from './SecuritySheet';

export const COMPARE_SHARES = 'Shares your line and percent. Never your goals.';

/** Under Compare's switch: what it shares, or where the others stand once mine is on. */
export function compareDetail({ kind, me, others }: Chat): string {
  if (!me.compare) return COMPARE_SHARES;
  const on = others.filter((member) => member.compare).length;
  if (kind === 'group') return on ? `On for ${on + 1} of ${others.length + 1}` : 'Nobody else yet';
  return others[0] && !on ? `Waiting for ${firstName(others[0].person.name)}` : 'On for both';
}

export function PersonProfile({ id }: { id: string }) {
  const { surfaces, colors } = useTheme();
  const { friends, incoming, outgoing, loading } = usePeople();
  const { chats } = useChats();
  const { busy, run } = useAction();
  const [sheet, setSheet] = useState<'report' | 'security' | null>(null);

  const chat = useMemo(() => chats.find((other) => other.kind === 'dm' && other.others[0]?.person.id === id) ?? null, [chats, id]);
  const member = useMemo(() => chats.flatMap((other) => other.others).find((other) => other.person.id === id) ?? null, [chats, id]);
  const same = (person: SocialPerson) => person.id === id;
  const isFriend = friends.some(same);
  const asks = incoming.some(same);
  const asked = outgoing.some(same);
  const person = friends.find(same) ?? incoming.find(same) ?? outgoing.find(same) ?? member?.person ?? openedPerson(id);

  if (!person) return loading ? <Loading /> : <EmptyState text="This person isn’t here any more" />;
  const name = firstName(person.name);
  const changed = member?.keyChanged ?? false;

  const setCompare = (on: boolean) =>
    run('compare', async () => {
      await social.setCompare(chat?.id ?? (await social.openDirect(id)), on);
    });
  const confirm = (title: string, message: string, label: string, task: () => Promise<unknown>) =>
    Alert.alert(title, message, [
      { text: 'Cancel', style: 'cancel' },
      { text: label, style: 'destructive', onPress: () => void run('confirm', task).then((worked) => worked && closeModal()) },
    ]);

  return (
    <View>
      <View style={{ alignItems: 'center', gap: SPACE.xs, paddingHorizontal: GUTTER, paddingTop: SPACE.xxl, paddingBottom: SPACE.xl }}>
        <Face person={person} size={104} online={member?.online} on={surfaces.sheet} />
        <T variant="heading" style={{ marginTop: SPACE.sm, textAlign: 'center' }}>
          {person.name}
        </T>
        <T variant="label">{person.username ? `@${person.username}` : ''}</T>
        {person.bio ? <T style={{ textAlign: 'center', marginTop: SPACE.xs }}>{person.bio}</T> : null}
        <Row style={{ gap: SPACE.sm, marginTop: SPACE.lg, alignSelf: 'stretch' }}>
          {isFriend ? (
            <>
              <Button
                label="Message"
                style={{ flex: 1 }}
                loading={busy === 'open'}
                onPress={() => void run('open', async () => openChat(chat?.id ?? (await social.openDirect(id))))}
              />
              <Button variant="secondary" label="Compare" style={{ flex: 1 }} onPress={() => openCompare(chat?.id)} />
            </>
          ) : asks ? (
            <>
              <Button variant="secondary" label="Ignore" style={{ flex: 1 }} loading={busy === 'ignore'} onPress={() => void run('ignore', () => social.removeFriend(id))} />
              <Button label="Accept" style={{ flex: 1 }} loading={busy === 'accept'} onPress={() => void run('accept', () => social.acceptFriend(id).then(haptics.success))} />
            </>
          ) : asked ? (
            <Button variant="secondary" label="Cancel request" style={{ flex: 1 }} loading={busy === 'cancel'} onPress={() => void run('cancel', () => social.removeFriend(id))} />
          ) : (
            <Button label="Add friend" style={{ flex: 1 }} loading={busy === 'add'} onPress={() => void run('add', () => social.requestFriend(id).then(haptics.success))} />
          )}
        </Row>
      </View>
      <Divider />
      {isFriend ? (
        <>
          <ListRow
            title={`Compare with ${name}`}
            detail={chat ? compareDetail(chat) : COMPARE_SHARES}
            right={<Toggle label={`Compare with ${name}`} value={chat?.me.compare ?? false} onChange={(on) => void setCompare(on)} />}
          />
          <Divider inset={GUTTER} />
        </>
      ) : null}
      {person.publicKey ? (
        <>
          <ListRow
            icon={changed ? ShieldAlert : ShieldCheck}
            title="Security code"
            detail={changed ? 'Changed. Compare it again.' : undefined}
            onPress={() => setSheet('security')}
          />
          <Divider inset={GUTTER} />
        </>
      ) : null}
      {isFriend ? (
        <>
          <ListRow
            icon={UserMinus}
            title="Remove friend"
            onPress={() => confirm(`Remove ${name}?`, 'You can’t message each other until one of you adds the other again.', 'Remove', () => social.removeFriend(id))}
          />
          <Divider inset={GUTTER} />
        </>
      ) : null}
      <ListRow
        icon={Ban}
        title="Block"
        color={colors.miss}
        onPress={() => confirm(`Block ${name}?`, 'They can’t find, message or call you. You both stay in shared groups.', 'Block', () => social.block(id))}
      />
      <Divider inset={GUTTER} />
      <ListRow icon={Flag} title="Report" color={colors.miss} onPress={() => setSheet('report')} />
      <ReportSheet
        name={person.name}
        hint="We can’t read your messages, so describe what matters."
        visible={sheet === 'report'}
        onSend={(reason, note) => social.report(person.id, reason, note)}
        onClose={() => setSheet(null)}
      />
      <SecuritySheet person={person} changed={changed} visible={sheet === 'security'} onClose={() => setSheet(null)} />
    </View>
  );
}

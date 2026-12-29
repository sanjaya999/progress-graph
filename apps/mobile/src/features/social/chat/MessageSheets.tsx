/** What a long press opens: reactions, reply, copy, edit, details and delete, one sheet at a time. */
import * as Clipboard from 'expo-clipboard';
import { Copy, Flag, Info, Pencil, Reply, RotateCw, Trash2 } from 'lucide-react-native';
import { useEffect, useRef, useState } from 'react';
import { Alert, Text, View } from 'react-native';
import type { ColorValue } from 'react-native';

import { Divider, ListRow, Row, Sheet, T } from '../../../components/ui';
import { errorMessage } from '../../../lib/api';
import { haptics, toast } from '../../../lib/haptics';
import { social } from '../../../lib/social';
import type { Chat, ChatMessage } from '../../../lib/social';
import { useTheme } from '../../../lib/theme';
import { GUTTER, SPACE } from '../../../lib/tokens';
import { EmojiPicker, QuickReactions } from '../emoji';
import { FacePile, firstName } from '../Face';
import { PersonRow } from '../people/PersonRow';
import { ReportSheet } from '../people/ReportSheet';
import { clockTime, dayLabel } from '../when';
import type { People } from './MessageRow';

/** As long as the server allows. */
const EDIT_MS = 24 * 60 * 60_000;

type Stage = 'options' | 'picker' | 'details' | 'report';

const fail = (error: unknown) => {
  haptics.error();
  toast(errorMessage(error), { alert: true });
};

export function MessageSheets({
  message,
  chat,
  people,
  onDone,
  onReply,
  onEdit,
}: {
  /** The pressed message as it is now, or null. */
  message: ChatMessage | null;
  chat: Chat;
  people: People;
  onDone: () => void;
  onReply: (message: ChatMessage) => void;
  onEdit: (message: ChatMessage) => void;
}) {
  const { colors, surfaces } = useTheme();
  const [stage, setStage] = useState<Stage | null>(null);
  /** Runs once the sheet has slid away, so two never overlap and the keyboard can open. */
  const next = useRef<(() => void) | null>(null);
  const id = message?.id;
  useEffect(() => {
    if (id) setStage('options');
  }, [id]);
  // Keeps drawing the last one while the sheet slides out.
  const held = useRef(message);
  if (message) held.current = message;
  const shown = held.current;
  if (!shown) return null;

  const leave = (then?: () => void) => {
    next.current = then ?? null;
    setStage(null);
  };
  const closed = () => {
    const then = next.current;
    next.current = null;
    setStage(null);
    if (then) then();
    else onDone();
  };
  const andDone = (then: () => void) => () => {
    onDone();
    then();
  };

  const canReact = shown.seq !== null && !shown.deleted && !shown.locked;
  const canEdit = canReact && shown.mine && shown.text !== '' && Date.now() - Date.parse(shown.createdAt) < EDIT_MS;
  // An admin may delete anyone's message in a group.
  const canDelete = !shown.deleted && shown.state !== 'sending' && (shown.mine || (chat.kind === 'group' && chat.me.role === 'admin'));
  const react = (emoji: string) => leave(andDone(() => void social.toggleReaction(shown.id, emoji).catch(fail)));
  const remove = () => {
    if (shown.seq === null) {
      social.discard(shown.id);
      return;
    }
    Alert.alert('Delete for everyone?', undefined, [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Delete', style: 'destructive', onPress: () => void social.remove(shown.id).catch(fail) },
    ]);
  };
  /** A GIF sent as a link is copied as that link. */
  const words = shown.text || shown.media[0]?.link;
  const name = shown.mine ? 'You' : firstName(shown.sender.name);

  return (
    <>
      <Sheet visible={stage === 'options'} title={`${name} · ${clockTime(shown.createdAt)}`} onClose={closed}>
        {canReact ? (
          <View style={{ alignItems: 'center' }}>
            <QuickReactions
              selected={shown.reactions.filter((reaction) => reaction.mine).map((reaction) => reaction.emoji)}
              onPick={react}
              onMore={() => leave(() => setStage('picker'))}
            />
          </View>
        ) : null}
        <View style={{ marginHorizontal: -GUTTER, marginBottom: -SPACE.md }}>
          {shown.state === 'failed' ? <ListRow icon={RotateCw} title="Send again" onPress={() => leave(andDone(() => social.retry(shown.id)))} /> : null}
          {canReact ? <ListRow icon={Reply} title="Reply" onPress={() => leave(andDone(() => onReply(shown)))} /> : null}
          {words && !shown.deleted && !shown.locked ? (
            <ListRow
              icon={Copy}
              title="Copy"
              onPress={() =>
                leave(
                  andDone(() => {
                    void Clipboard.setStringAsync(words).then(() => toast('Copied'));
                  }),
                )
              }
            />
          ) : null}
          {canEdit ? <ListRow icon={Pencil} title="Edit" onPress={() => leave(andDone(() => onEdit(shown)))} /> : null}
          {shown.seq !== null ? <ListRow icon={Info} title="Details" onPress={() => leave(() => setStage('details'))} /> : null}
          {!shown.mine && !shown.deleted ? <ListRow icon={Flag} title="Report" color={colors.miss} onPress={() => leave(() => setStage('report'))} /> : null}
          {canDelete ? <ListRow icon={Trash2} title="Delete" color={colors.miss} onPress={() => leave(andDone(remove))} /> : null}
        </View>
      </Sheet>
      <Sheet visible={stage === 'picker'} title="React" onClose={closed} full scroll={false}>
        <EmojiPicker onPick={react} />
      </Sheet>
      <Sheet visible={stage === 'details'} title="Details" onClose={closed}>
        <Details message={shown} chat={chat} people={people} on={surfaces.sheet} />
      </Sheet>
      <ReportSheet person={shown.sender} visible={stage === 'report'} onClose={closed} />
    </>
  );
}

function Details({ message, chat, people, on }: { message: ChatMessage; chat: Chat; people: People; on: ColorValue }) {
  const { colors } = useTheme();
  const seq = message.seq ?? Infinity;
  const seen = message.mine ? chat.others.filter((member) => member.seenSeq >= seq) : [];
  const delivered = message.mine ? chat.others.filter((member) => member.seenSeq < seq && member.deliveredSeq >= seq) : [];
  const waiting = message.mine ? chat.others.filter((member) => member.seenSeq < seq && member.deliveredSeq < seq) : [];
  const groups = [
    { title: 'Seen', members: seen },
    { title: 'Delivered', members: delivered },
    { title: 'Not delivered yet', members: waiting },
  ].filter((group) => group.members.length);
  return (
    <View style={{ gap: SPACE.lg }}>
      <Row style={{ justifyContent: 'space-between' }}>
        <T variant="label">{message.mine ? 'Sent' : `From ${firstName(message.sender.name)}`}</T>
        <T>{`${dayLabel(message.createdAt)}, ${clockTime(message.createdAt)}`}</T>
      </Row>
      {message.reactions.length ? (
        <>
          <Divider />
          {message.reactions.map(({ emoji, userIds }) => {
            const who = userIds.flatMap((userId) => people.get(userId) ?? []);
            return (
              <Row key={emoji} style={{ gap: SPACE.md }}>
                <Text allowFontScaling={false} style={{ fontSize: 24, lineHeight: 31, color: colors.ink }}>
                  {emoji}
                </Text>
                <FacePile people={who} size={26} on={on} />
                <T variant="label" style={{ flex: 1 }}>
                  {who.map((person) => (person.id === chat.me.person.id ? 'You' : firstName(person.name))).join(', ')}
                </T>
              </Row>
            );
          })}
        </>
      ) : null}
      {groups.map(({ title, members }) => (
        <View key={title} style={{ marginHorizontal: -GUTTER }}>
          <T variant="label" style={{ paddingHorizontal: GUTTER }}>
            {title}
          </T>
          {members.map(({ person }) => (
            <PersonRow key={person.id} person={person} on={on} />
          ))}
        </View>
      ))}
    </View>
  );
}

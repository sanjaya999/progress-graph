/** One message and what stands above it: a new day, the "new" line. Redraws only when its row does. */
import type { SocialPerson } from '@progress-graph/core';
import { emojiOnly } from '@progress-graph/core';
import { CornerUpLeft, ShieldAlert } from 'lucide-react-native';
import { memo, useMemo, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import { Animated, Linking, PanResponder, Pressable, StyleSheet, Text, View } from 'react-native';

import { T } from '../../../components/ui';
import { haptics, toast } from '../../../lib/haptics';
import type { ChatMedia, ChatMessage, ChatReaction } from '../../../lib/social';
import { useTheme } from '../../../lib/theme';
import { GUTTER, HAIRLINE, RADIUS, SPACE } from '../../../lib/tokens';
import { Face, FacePile, firstName } from '../Face';
import { SNAP } from '../kit';
import { clockTime, dayLabel } from '../when';
import { bubbleCorners, useBubble } from './bubble';
import type { BubbleColors } from './bubble';
import { MediaGrid } from './MediaGrid';
import { linkParts } from './rows';
import type { ThreadRow } from './rows';
import { VoiceNote } from './VoiceNote';

export type People = ReadonlyMap<string, SocialPerson>;

/** The same object for the whole life of the chat, so rows stay memoized. */
export interface RowActions {
  options: (message: ChatMessage) => void;
  reply: (message: ChatMessage) => void;
  openMedia: (message: ChatMessage, media: ChatMedia[], index: number) => void;
  react: (message: ChatMessage, emoji: string) => void;
  jumpTo: (messageId: string) => void;
  retry: (message: ChatMessage) => void;
}

const FACE = 28;
const PULL_TO_REPLY = 56;
const PULL_MOST = 76;

export const MessageRow = memo(function MessageRow({
  row,
  people,
  isGroup,
  width,
  highlighted,
  actions,
}: {
  row: ThreadRow;
  people: People;
  isGroup: boolean;
  /** Of the whole list. */
  width: number;
  highlighted: boolean;
  actions: RowActions;
}) {
  const { message } = row;
  return (
    <View>
      {row.startsDay ? <DayLine label={dayLabel(message.createdAt)} /> : null}
      {row.unread > 0 ? <UnreadLine count={row.unread} /> : null}
      {message.system ? (
        <T variant="caption" style={styles.system}>
          {`${message.text} · ${clockTime(message.createdAt)}`}
        </T>
      ) : (
        <Swipe onReply={message.deleted || message.locked || message.seq === null ? null : () => actions.reply(message)}>
          <Message row={row} people={people} isGroup={isGroup} width={width} highlighted={highlighted} actions={actions} />
        </Swipe>
      )}
    </View>
  );
});

function DayLine({ label }: { label: string }) {
  return (
    <T variant="caption" accessibilityRole="header" style={styles.day}>
      {label}
    </T>
  );
}

function UnreadLine({ count }: { count: number }) {
  const { colors, surfaces } = useTheme();
  return (
    <View style={styles.unread}>
      <View style={[styles.rule, { backgroundColor: surfaces.primary }]} />
      <T variant="caption" color={colors.ink} style={{ fontWeight: '700' }}>
        {`${count} new`}
      </T>
      <View style={[styles.rule, { backgroundColor: surfaces.primary }]} />
    </View>
  );
}

/** Pulls right to reply. Only a clearly sideways move takes the touch from the list. */
function Swipe({ onReply, children }: { onReply: (() => void) | null; children: ReactNode }) {
  const [x] = useState(() => new Animated.Value(0));
  const replyRef = useRef(onReply);
  replyRef.current = onReply;
  const [responder] = useState(() => {
    let isPast = false;
    const back = () => Animated.spring(x, { ...SNAP, toValue: 0 }).start();
    return PanResponder.create({
      onMoveShouldSetPanResponder: (_, { dx, dy }) => replyRef.current !== null && dx > 10 && dx > 2 * Math.abs(dy),
      onPanResponderTerminationRequest: () => false,
      onPanResponderGrant: () => {
        isPast = false;
      },
      onPanResponderMove: (_, { dx }) => {
        // Past the point that counts it follows the finger more slowly.
        const pulled = dx < PULL_TO_REPLY ? dx : PULL_TO_REPLY + (dx - PULL_TO_REPLY) / 4;
        x.setValue(Math.min(PULL_MOST, Math.max(0, pulled)));
        if (dx >= PULL_TO_REPLY !== isPast) {
          isPast = !isPast;
          if (isPast) haptics.tap();
        }
      },
      onPanResponderRelease: () => {
        back();
        if (isPast) replyRef.current?.();
      },
      onPanResponderTerminate: back,
    });
  });
  return (
    <View {...responder.panHandlers}>
      <ReplyMark x={x} />
      <Animated.View style={{ transform: [{ translateX: x }] }}>{children}</Animated.View>
    </View>
  );
}

/** Apart from the row, so a redraw of the message never shows it for a frame. */
const ReplyMark = memo(function ReplyMark({ x }: { x: Animated.Value }) {
  const { colors, surfaces } = useTheme();
  const [shown] = useState(() => ({
    opacity: x.interpolate({ inputRange: [0, 12, PULL_TO_REPLY], outputRange: [0, 0.2, 1], extrapolate: 'clamp' }),
    scale: x.interpolate({ inputRange: [0, PULL_TO_REPLY], outputRange: [0.6, 1], extrapolate: 'clamp' }),
  }));
  return (
    <Animated.View
      importantForAccessibility="no-hide-descendants"
      accessibilityElementsHidden
      style={[styles.replyMark, { backgroundColor: surfaces.sunken, opacity: shown.opacity, transform: [{ scale: shown.scale }] }]}
    >
      <CornerUpLeft size={18} color={colors.ink} />
    </Animated.View>
  );
});

const STATE_WORDS = { sending: 'Sending…', sent: 'Sent', delivered: 'Delivered', seen: 'Seen', failed: 'Not sent' } as const;

function Message({ row, people, isGroup, width, highlighted, actions }: { row: ThreadRow; people: People; isGroup: boolean; width: number; highlighted: boolean; actions: RowActions }) {
  const { surfaces, colors } = useTheme();
  const { message, first, last } = row;
  const { mine } = message;
  const bubble = useBubble(mine);
  const most = Math.min(Math.round(width * 0.78), 440);
  const pictureWidth = Math.min(Math.round(width * 0.68), 320);
  const pictures = useMemo(() => message.media.filter((media) => media.kind !== 'voice'), [message.media]);
  const voices = useMemo(() => message.media.filter((media) => media.kind === 'voice'), [message.media]);
  const isPlain = !message.deleted && !message.locked;
  const big = useMemo(() => (isPlain && !message.media.length && !message.replyTo ? emojiOnly(message.text) : 0), [isPlain, message.media, message.replyTo, message.text]);
  const longPress = () => {
    haptics.select();
    actions.options(message);
  };
  const time = clockTime(message.createdAt);
  const label = [
    mine ? 'You' : firstName(message.sender.name),
    message.deleted ? 'deleted message' : message.locked ? 'can’t be read on this phone' : message.text,
    message.edited && isPlain ? 'edited' : '',
    message.unverified ? doubt(message) : '',
    time,
    row.state ? STATE_WORDS[row.state] : '',
  ]
    .filter(Boolean)
    .join(', ');

  return (
    <View style={{ marginTop: first ? SPACE.sm : 2, paddingLeft: mine ? GUTTER * 2 : SPACE.md, paddingRight: mine ? SPACE.md : 0 }}>
      {highlighted ? <View style={[StyleSheet.absoluteFill, { backgroundColor: surfaces.sunken, opacity: 0.7 }]} /> : null}
      <View style={{ flexDirection: 'row', alignItems: 'flex-end', justifyContent: mine ? 'flex-end' : 'flex-start', gap: SPACE.sm }}>
        {mine ? null : <View style={{ width: FACE, height: last ? FACE : 0 }}>{last ? <Face person={message.sender} size={FACE} /> : null}</View>}
        <View style={{ maxWidth: most, alignItems: mine ? 'flex-end' : 'flex-start' }}>
          {isGroup && !mine && first ? (
            <T variant="caption" numberOfLines={1} style={styles.sender}>
              {message.sender.name}
            </T>
          ) : null}
          <Pressable
            // Pictures, voice notes and links inside are read out on their own.
            accessible={message.media.length === 0}
            accessibilityLabel={label}
            accessibilityHint="Hold for options"
            accessibilityActions={ROW_ACTIONS}
            onAccessibilityAction={({ nativeEvent }) => {
              if (nativeEvent.actionName === 'reply') actions.reply(message);
              else actions.options(message);
            }}
            onLongPress={longPress}
            delayLongPress={280}
          >
            {big ? (
              <Text allowFontScaling={false} style={{ fontSize: bigSize(big), lineHeight: bigSize(big) * 1.25, color: colors.ink }}>
                {message.text}
              </Text>
            ) : !isPlain ? (
              <View style={[styles.text, bubbleCorners(mine, first, last), { borderWidth: HAIRLINE, borderColor: colors.strong }]}>
                <T color={colors.ink2} style={{ fontStyle: 'italic' }}>
                  {message.deleted ? 'Deleted' : 'Can’t be read on this phone'}
                </T>
              </View>
            ) : (
              <View style={[bubbleCorners(mine, first, last), { backgroundColor: bubble.fill, overflow: 'hidden' }]}>
                {message.replyTo ? (
                  <Quote
                    name={message.replyTo.claimed ? `Quoted by ${firstName(message.sender.name)}` : firstName(people.get(message.replyTo.senderId)?.name ?? 'Someone')}
                    text={message.replyTo.text || mediaWord(message.replyTo.media)}
                    colors={bubble}
                    onPress={() => message.replyTo && actions.jumpTo(message.replyTo.id)}
                    onLongPress={longPress}
                  />
                ) : null}
                {pictures.length ? (
                  <MediaGrid media={pictures} width={pictureWidth} onOpen={(index) => actions.openMedia(message, pictures, index)} onLongPress={longPress} />
                ) : null}
                {voices.map((voice, index) => (
                  <View key={index} style={styles.text}>
                    <VoiceNote media={voice} colors={bubble} onLongPress={longPress} />
                  </View>
                ))}
                {message.text ? (
                  // A caption is as wide as its pictures.
                  <View style={[styles.text, pictures.length > 0 && { maxWidth: pictureWidth }]}>
                    <Words text={message.text} edited={message.edited} colors={bubble} onLongPress={longPress} />
                  </View>
                ) : null}
              </View>
            )}
          </Pressable>
          {message.reactions.length ? (
            <Reactions reactions={message.reactions} people={people} onToggle={(emoji) => actions.react(message, emoji)} onLongPress={longPress} />
          ) : null}
          {message.unverified ? (
            <View style={styles.foot}>
              <ShieldAlert size={13} color={colors.ink} />
              <T variant="caption" color={colors.ink} style={{ fontWeight: '600', flexShrink: 1 }}>
                {doubt(message)}
              </T>
            </View>
          ) : null}
          <Foot row={row} time={time} onRetry={() => actions.retry(message)} />
        </View>
      </View>
    </View>
  );
}

const ROW_ACTIONS = [
  { name: 'reply', label: 'Reply' },
  { name: 'longpress', label: 'Options' },
];

const doubt = ({ mine, sender }: ChatMessage) => `May not be from ${mine ? 'you' : firstName(sender.name)}`;

const bigSize = (count: number) => (count === 1 ? 56 : count <= 3 ? 44 : 30);

export const mediaWord = (kind: ChatMedia['kind'] | undefined) => (kind === 'voice' ? 'Voice message' : kind === 'gif' ? 'GIF' : kind === 'photo' ? 'Photo' : 'Message');

const openLink = (url: string) => Linking.openURL(url).catch(() => toast('No app can open this link', { alert: true }));

function Words({ text, edited, colors, onLongPress }: { text: string; edited: boolean; colors: BubbleColors; onLongPress: () => void }) {
  const parts = useMemo(() => linkParts(text), [text]);
  return (
    <T color={colors.ink} style={styles.words}>
      {parts.map(({ text: piece, url }, index) =>
        url ? (
          <Text key={index} accessibilityRole="link" onPress={() => void openLink(url)} onLongPress={onLongPress} style={{ textDecorationLine: 'underline' }}>
            {piece}
          </Text>
        ) : (
          piece
        ),
      )}
      {edited ? <Text style={{ fontSize: 12, color: colors.ink2 }}>{'  Edited'}</Text> : null}
    </T>
  );
}

function Quote({ name, text, colors, onPress, onLongPress }: { name: string; text: string; colors: BubbleColors; onPress: () => void; onLongPress: () => void }) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`Reply to ${name}: ${text}`}
      onPress={onPress}
      onLongPress={onLongPress}
      style={({ pressed }) => [styles.quote, { borderLeftColor: colors.ink, opacity: pressed ? 0.6 : 1 }]}
    >
      <T variant="caption" color={colors.ink} numberOfLines={1} style={{ fontWeight: '700' }}>
        {name}
      </T>
      <T variant="caption" color={colors.ink2} numberOfLines={2}>
        {text}
      </T>
    </Pressable>
  );
}

function Reactions({ reactions, people, onToggle, onLongPress }: { reactions: ChatReaction[]; people: People; onToggle: (emoji: string) => void; onLongPress: () => void }) {
  const { colors, surfaces } = useTheme();
  return (
    <View style={styles.reactions}>
      {reactions.map(({ emoji, userIds, mine }) => (
        <Pressable
          key={emoji}
          accessibilityRole="button"
          accessibilityState={{ selected: mine }}
          accessibilityLabel={`${emoji}, ${userIds.map((id) => firstName(people.get(id)?.name ?? 'Someone')).join(', ')}`}
          hitSlop={6}
          onPress={() => {
            haptics.tap();
            onToggle(emoji);
          }}
          onLongPress={onLongPress}
          style={({ pressed }) => [
            styles.reaction,
            { backgroundColor: mine ? surfaces.raised : surfaces.sunken, borderColor: mine ? colors.ink : surfaces.canvas, transform: [{ scale: pressed ? 0.92 : 1 }] },
          ]}
        >
          <Text allowFontScaling={false} style={{ fontSize: 14, lineHeight: 19, color: colors.ink }}>
            {emoji}
          </Text>
          {userIds.length > 1 ? (
            <T variant="caption" color={colors.ink} maxFontSizeMultiplier={1.3} style={{ fontSize: 12, lineHeight: 17, fontWeight: '700' }}>
              {userIds.length}
            </T>
          ) : null}
        </Pressable>
      ))}
    </View>
  );
}

/** The time under a run of bubbles, how far my message got, and the faces of who has read it. */
function Foot({ row: { message, showTime, state, readers }, time, onRetry }: { row: ThreadRow; time: string; onRetry: () => void }) {
  const { colors } = useTheme();
  if (state === 'failed') {
    return (
      <Pressable accessibilityRole="button" hitSlop={8} onPress={onRetry} style={styles.foot}>
        <T variant="caption" color={colors.miss} numberOfLines={3} style={{ fontWeight: '600', flexShrink: 1, textAlign: 'right' }}>
          {`${message.error ?? 'Not sent'} · Tap to retry`}
        </T>
      </Pressable>
    );
  }
  const word = state && !readers.length ? STATE_WORDS[state] : '';
  const line = [showTime ? time : '', word].filter(Boolean).join(' · ');
  if (!line && !readers.length) return null;
  return (
    <View
      style={styles.foot}
      accessible={readers.length > 0}
      accessibilityLabel={readers.length ? `Seen by ${readers.map((person) => firstName(person.name)).join(', ')}` : undefined}
    >
      {line ? (
        <T variant="caption" style={styles.time}>
          {line}
        </T>
      ) : null}
      {readers.length ? <FacePile people={readers} size={16} /> : null}
    </View>
  );
}

const styles = StyleSheet.create({
  day: { textAlign: 'center', paddingTop: SPACE.xl, paddingBottom: SPACE.sm, fontWeight: '600' },
  system: { textAlign: 'center', paddingVertical: SPACE.sm, paddingHorizontal: GUTTER * 2 },
  unread: { flexDirection: 'row', alignItems: 'center', gap: SPACE.md, paddingHorizontal: GUTTER, paddingTop: SPACE.lg, paddingBottom: SPACE.sm },
  rule: { flex: 1, height: HAIRLINE },
  replyMark: { position: 'absolute', left: SPACE.md, top: '50%', marginTop: -17, width: 34, height: 34, borderRadius: RADIUS.pill, alignItems: 'center', justifyContent: 'center' },
  sender: { marginLeft: SPACE.md, marginBottom: 3, fontWeight: '600' },
  text: { paddingHorizontal: 14, paddingVertical: 9 },
  words: { fontSize: 16, lineHeight: 22 },
  quote: { borderLeftWidth: 3, marginTop: 10, marginHorizontal: 12, marginBottom: 1, paddingLeft: SPACE.sm },
  reactions: { flexDirection: 'row', flexWrap: 'wrap', gap: 3, marginTop: -5, marginHorizontal: SPACE.sm },
  reaction: { flexDirection: 'row', alignItems: 'center', gap: 3, height: 27, paddingHorizontal: 8, borderRadius: RADIUS.pill, borderWidth: 1.5 },
  foot: { flexDirection: 'row', alignItems: 'center', gap: 6, marginTop: 3, marginHorizontal: SPACE.xs },
  time: { fontSize: 11.5, lineHeight: 15 },
});

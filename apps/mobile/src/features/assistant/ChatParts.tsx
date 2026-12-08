/** Pieces of the Assistant screen: messages, action captions, confirmation cards and the composer. */
import { chatBlocks } from '@progress-graph/core';
import { ASSISTANT_MAX_IMAGES } from '@progress-graph/core';
import type { AssistantAction, AssistantDecision, AssistantImage, AssistantMessage, ChatSpan } from '@progress-graph/core';
import { ArrowUp, Camera, Check, CircleAlert, ImagePlus, Images, Square, X } from 'lucide-react-native';
import { memo, useEffect, useMemo, useRef, useState } from 'react';
import { Animated, Image, Platform, Pressable, Text, TextInput, View } from 'react-native';
import type { ImageURISource, TextStyle } from 'react-native';

import { Button, ListRow, Row, Sheet, T } from '../../components/ui';
import { photoSource } from '../../lib/api';
import { haptics } from '../../lib/haptics';
import { useTheme } from '../../lib/theme';
import { GUTTER, HAIRLINE, RADIUS, SPACE } from '../../lib/tokens';
import type { ChatPhoto, PhotoSource } from './photos';

export const SUGGESTIONS = [
  { title: 'How am I doing', detail: 'this week?', prompt: 'How am I doing this week?' },
  { title: 'Mark today’s goals', detail: 'as done', prompt: 'Mark today’s goals done' },
  { title: 'Log water', detail: '500 ml', prompt: 'Log 500 ml of water' },
  { title: 'Plan my workouts', detail: 'for the week', prompt: 'Plan my workout week' },
] as const;

/**
 * Reply text. `simple` line breaking fills each line before wrapping; Android's
 * default balances line lengths, which leaves short, ragged lines.
 */
const READING: TextStyle = { fontSize: 16, lineHeight: 25 };
const BREAKS = { textBreakStrategy: 'simple', android_hyphenationFrequency: 'none' } as const;
const MONO = Platform.select({ ios: 'Menlo', default: 'monospace' });

const CAPTION: Record<AssistantAction['status'], string> = {
  pending: 'Waiting for you',
  applying: 'Applying',
  applied: '',
  rejected: 'Cancelled',
  failed: 'Didn’t work',
  expired: 'Expired',
};

function ActionCaption({ action }: { action: AssistantAction }) {
  const { colors } = useTheme();
  if (action.status === 'pending') return null;
  const failed = action.status === 'failed' || action.status === 'expired';
  const Icon = failed ? CircleAlert : action.status === 'rejected' ? X : Check;
  const color = action.effect === 'write' && action.status === 'applied' ? colors.done : colors.ink3;
  const label = CAPTION[action.status];
  return (
    <Row style={{ gap: SPACE.xs + 2, alignItems: 'flex-start' }}>
      <View style={{ paddingTop: 2 }}>
        <Icon size={13} color={color} strokeWidth={2.4} />
      </View>
      <T variant="caption" style={{ flex: 1 }}>
        {action.summary}
        {label ? ` · ${label}` : ''}
      </T>
    </Row>
  );
}

export function ActivityCaptions({ captions }: { captions: string[] }) {
  const { colors } = useTheme();
  return captions.map((caption, index) => (
    <Row key={`${caption}:${index}`} style={{ gap: SPACE.xs + 2 }}>
      <Check size={13} color={colors.ink3} strokeWidth={2.4} />
      <T variant="caption">{caption}</T>
    </Row>
  ));
}

function Spans({ spans }: { spans: ChatSpan[] }) {
  const { colors, surfaces } = useTheme();
  return spans.map((span, index) => (
    <Text
      key={index}
      style={[
        span.bold && { fontWeight: '700' },
        span.italic && { fontStyle: 'italic' },
        span.code && { fontFamily: MONO, fontSize: 14, backgroundColor: surfaces.sunken, color: colors.ink },
      ]}
    >
      {span.text}
    </Text>
  ));
}

/** A reply rendered from its Markdown: paragraphs, headings, lists and code. */
export const ReplyText = memo(function ReplyText({ text, streaming = false }: { text: string; streaming?: boolean }) {
  const { colors, surfaces } = useTheme();
  const blocks = useMemo(() => chatBlocks(text, { streaming }), [text, streaming]);
  const body: TextStyle = { ...READING, color: colors.ink };
  return (
    <View style={{ gap: SPACE.md }}>
      {blocks.map((block, index) => {
        if (block.type === 'code') {
          return (
            <View key={index} style={{ backgroundColor: surfaces.sunken, borderRadius: RADIUS.md, padding: SPACE.md }}>
              <Text selectable style={{ fontFamily: MONO, fontSize: 13, lineHeight: 19, color: colors.ink }}>
                {block.text}
              </Text>
            </View>
          );
        }
        if (block.type === 'heading') {
          return (
            <Text key={index} selectable {...BREAKS} style={{ ...body, fontSize: 17, fontWeight: '700', marginTop: index ? SPACE.xs : 0 }}>
              <Spans spans={block.spans} />
            </Text>
          );
        }
        if (block.type === 'bullet' || block.type === 'ordered') {
          // A hanging indent: wrapped lines line up under the text, not the marker.
          return (
            <View key={index} style={{ flexDirection: 'row', paddingLeft: block.depth * SPACE.lg, marginTop: -SPACE.xs }}>
              <Text style={{ ...body, width: block.type === 'ordered' ? 26 : 18, color: colors.ink2 }}>
                {block.type === 'ordered' ? block.marker : '•'}
              </Text>
              <Text selectable {...BREAKS} style={{ ...body, flex: 1 }}>
                <Spans spans={block.spans} />
              </Text>
            </View>
          );
        }
        return (
          <Text key={index} selectable {...BREAKS} style={body}>
            <Spans spans={block.spans} />
          </Text>
        );
      })}
    </View>
  );
});

/** A sent photo, from the phone while sending and from the server once stored. */
function SentPhoto({ image, index }: { image: AssistantImage; index: number }) {
  const { surfaces } = useTheme();
  const [source, setSource] = useState<ImageURISource | null>(null);
  useEffect(() => {
    let active = true;
    photoSource(image.url).then((next) => active && setSource(next), () => {});
    return () => {
      active = false;
    };
  }, [image.url]);
  return (
    <View style={{ width: 148, height: 148, borderRadius: RADIUS.lg, overflow: 'hidden', backgroundColor: surfaces.sunken }}>
      {source ? (
        <Image source={source} accessibilityLabel={`Photo ${index + 1}`} resizeMode="cover" style={{ width: '100%', height: '100%' }} />
      ) : null}
    </View>
  );
}

/** Memoized so a streaming reply re-renders only itself, not the whole history. */
export const MessageItem = memo(function MessageItem({ message }: { message: AssistantMessage }) {
  const { colors, surfaces } = useTheme();
  if (message.role === 'user') {
    return (
      <View style={{ alignItems: 'flex-end', paddingLeft: 56, gap: SPACE.xs, opacity: message.seq < 0 ? 0.75 : 1 }}>
        {message.images?.length ? (
          <Row style={{ gap: SPACE.xs }}>
            {message.images.map((image, index) => <SentPhoto key={image.url} image={image} index={index} />)}
          </Row>
        ) : null}
        {message.text ? (
          <View
            style={{
              backgroundColor: surfaces.sunken,
              borderRadius: RADIUS.sheet,
              paddingHorizontal: SPACE.lg,
              paddingVertical: SPACE.sm + 2,
            }}
          >
            <Text selectable {...BREAKS} style={{ ...READING, color: colors.ink }}>
              {message.text}
            </Text>
          </View>
        ) : null}
      </View>
    );
  }
  const captions = message.actions.filter((action) => action.status !== 'pending');
  if (!message.text.trim() && captions.length === 0) return null;
  return (
    <View style={{ gap: SPACE.sm }}>
      {captions.length ? (
        <View style={{ gap: SPACE.xs }}>
          {captions.map((action) => <ActionCaption key={action.toolCallId} action={action} />)}
        </View>
      ) : null}
      {message.text.trim() ? <ReplyText text={message.text} /> : null}
    </View>
  );
});

/** A softly pulsing dot while the model thinks. Springs, not timing, so it steps at the display's refresh rate. */
function ThinkingDot() {
  const { colors } = useTheme();
  const pulse = useRef(new Animated.Value(0.35)).current;
  useEffect(() => {
    const spring = (toValue: number) => Animated.spring(pulse, { toValue, useNativeDriver: true, speed: 2, bounciness: 0 });
    const loop = Animated.loop(Animated.sequence([spring(1), spring(0.35)]));
    loop.start();
    return () => loop.stop();
  }, [pulse]);
  return (
    <Animated.View
      style={{
        width: 12,
        height: 12,
        borderRadius: RADIUS.pill,
        backgroundColor: colors.ink,
        opacity: pulse,
        transform: [{ scale: pulse }],
      }}
    />
  );
}

/** Reply text as it streams in, with a thinking dot until the first words arrive. */
export function StreamingReply({ draft, captions }: { draft: string; captions: string[] }) {
  return (
    <View style={{ gap: SPACE.sm }}>
      <ActivityCaptions captions={captions} />
      {draft.trim() ? (
        <ReplyText text={draft} streaming />
      ) : (
        <View style={{ height: 25, justifyContent: 'center' }}>
          <ThinkingDot />
        </View>
      )}
    </View>
  );
}

/**
 * The changes the assistant proposed, exactly as the server describes them.
 * Each one is selected by default; Confirm applies the selected ones and cancels the rest.
 */
export function ConfirmationCard({
  actions,
  busy,
  onResolve,
}: {
  actions: AssistantAction[];
  busy: boolean;
  onResolve: (decisions: AssistantDecision[]) => void;
}) {
  const { colors, surfaces } = useTheme();
  const [declined, setDeclined] = useState<ReadonlySet<string>>(new Set());
  const chosen = actions.filter((action) => !declined.has(action.toolCallId)).length;
  const decide = (confirm: boolean) =>
    onResolve(actions.map(({ toolCallId }) => ({
      toolCallId,
      decision: confirm && !declined.has(toolCallId) ? 'confirm' : 'reject',
    })));

  return (
    <View
      style={{
        borderWidth: HAIRLINE,
        borderColor: colors.hairline,
        borderRadius: RADIUS.lg,
        backgroundColor: surfaces.raised,
        padding: SPACE.lg,
        gap: SPACE.md,
      }}
    >
      <T variant="label">{actions.length === 1 ? 'Confirm this change' : `Confirm ${actions.length} changes`}</T>
      {actions.map((action) => {
        const on = !declined.has(action.toolCallId);
        return (
          <Pressable
            key={action.toolCallId}
            accessibilityRole="checkbox"
            accessibilityState={{ checked: on, disabled: actions.length === 1 }}
            disabled={actions.length === 1 || busy}
            onPress={() => {
              haptics.select();
              setDeclined((current) => {
                const next = new Set(current);
                if (on) next.add(action.toolCallId);
                else next.delete(action.toolCallId);
                return next;
              });
            }}
            style={{ flexDirection: 'row', gap: SPACE.md, alignItems: 'flex-start' }}
          >
            {actions.length > 1 ? (
              <View
                style={{
                  width: 22,
                  height: 22,
                  marginTop: 1,
                  borderRadius: RADIUS.pill,
                  alignItems: 'center',
                  justifyContent: 'center',
                  backgroundColor: on ? surfaces.primary : 'transparent',
                  borderWidth: on ? 0 : HAIRLINE + 1,
                  borderColor: colors.strong,
                }}
              >
                {on ? <Check size={14} color={colors.onPrimary} strokeWidth={3} /> : null}
              </View>
            ) : null}
            <T variant="strong" style={{ flex: 1, opacity: on ? 1 : 0.45 }}>
              {action.summary}
            </T>
          </Pressable>
        );
      })}
      <Row style={{ gap: SPACE.sm, paddingTop: SPACE.xs }}>
        <Button variant="secondary" label="Cancel" disabled={busy} onPress={() => decide(false)} style={{ flex: 1 }} />
        <Button
          label={chosen === actions.length ? 'Confirm' : `Confirm ${chosen}`}
          loading={busy}
          disabled={chosen === 0}
          onPress={() => {
            haptics.tap();
            decide(true);
          }}
          style={{ flex: 1 }}
        />
      </Row>
    </View>
  );
}

/** Starter prompts as two-line tiles above the composer. */
export function Suggestions({ onPick }: { onPick: (text: string) => void }) {
  const { surfaces } = useTheme();
  return (
    <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: SPACE.sm }}>
      {SUGGESTIONS.map((item) => (
        <Pressable
          key={item.prompt}
          accessibilityRole="button"
          accessibilityLabel={item.prompt}
          onPress={() => onPick(item.prompt)}
          style={({ pressed }) => ({
            flexBasis: '48%',
            flexGrow: 1,
            borderRadius: RADIUS.lg,
            backgroundColor: surfaces.sunken,
            paddingHorizontal: SPACE.md + 2,
            paddingVertical: SPACE.md,
            transform: [{ scale: pressed ? 0.98 : 1 }],
          })}
        >
          <T variant="strong" numberOfLines={1}>
            {item.title}
          </T>
          <T variant="label" numberOfLines={1}>
            {item.detail}
          </T>
        </Pressable>
      ))}
    </View>
  );
}

/** Asks where a photo comes from. The picker opens once the sheet has slid away. */
export function PhotoSourceSheet({
  visible,
  onClose,
  onPick,
}: {
  visible: boolean;
  onClose: () => void;
  onPick: (source: PhotoSource) => void;
}) {
  const chosen = useRef<PhotoSource | null>(null);
  const choose = (source: PhotoSource) => {
    haptics.select();
    chosen.current = source;
    onClose();
  };
  return (
    <Sheet
      visible={visible}
      title="Add a photo"
      onClose={() => {
        onClose();
        const source = chosen.current;
        chosen.current = null;
        if (source) onPick(source);
      }}
    >
      <View style={{ marginHorizontal: -GUTTER, marginTop: -SPACE.sm }}>
        <ListRow icon={Images} title="Photo library" detail="A meal or a nutrition label" onPress={() => choose('library')} />
        <ListRow icon={Camera} title="Camera" detail="Take a photo now" onPress={() => choose('camera')} />
      </View>
    </Sheet>
  );
}

/** A photo waiting to be sent. It springs in when added. */
function PendingPhoto({ photo, index, onRemove }: { photo: ChatPhoto; index: number; onRemove: () => void }) {
  const { colors, surfaces } = useTheme();
  const scale = useRef(new Animated.Value(0.6)).current;
  useEffect(() => {
    Animated.spring(scale, { toValue: 1, useNativeDriver: true, speed: 20, bounciness: 0 }).start();
  }, [scale]);
  return (
    <Animated.View style={{ width: 64, height: 64, transform: [{ scale }] }}>
      <Image
        source={{ uri: photo.uri }}
        accessibilityLabel={`Photo ${index + 1}`}
        resizeMode="cover"
        style={{ width: 64, height: 64, borderRadius: RADIUS.md, backgroundColor: surfaces.raised }}
      />
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={`Remove photo ${index + 1}`}
        onPress={onRemove}
        hitSlop={8}
        style={({ pressed }) => ({
          position: 'absolute',
          top: -SPACE.xs - 2,
          right: -SPACE.xs - 2,
          width: 22,
          height: 22,
          borderRadius: RADIUS.pill,
          alignItems: 'center',
          justifyContent: 'center',
          backgroundColor: surfaces.primary,
          borderWidth: HAIRLINE + 1,
          borderColor: surfaces.sunken,
          transform: [{ scale: pressed ? 0.9 : 1 }],
        })}
      >
        <X size={12} color={colors.onPrimary} strokeWidth={3} />
      </Pressable>
    </Animated.View>
  );
}

/**
 * The message box. You can type while a reply streams; the button then stops
 * the reply, and sends once it is done. Photos wait in a strip above the text.
 */
export function Composer({
  value,
  onChange,
  onSend,
  onStop,
  photos = [],
  onAddPhoto,
  onRemovePhoto = () => {},
  streaming,
  locked,
  placeholder,
  maxLength = 4000,
}: {
  value: string;
  onChange: (text: string) => void;
  onSend: () => void;
  onStop: () => void;
  photos?: ChatPhoto[];
  /** Without it the composer takes text only. */
  onAddPhoto?: () => void;
  onRemovePhoto?: (index: number) => void;
  /** A reply is streaming: the button stops it. */
  streaming: boolean;
  /** Waiting on a confirmation card: nothing can be sent. */
  locked: boolean;
  placeholder: string;
  maxLength?: number;
}) {
  const { colors, surfaces, mode } = useTheme();
  const canSend = !streaming && !locked && (value.trim().length > 0 || photos.length > 0);
  const active = streaming || canSend;
  const canAttach = !locked && photos.length < ASSISTANT_MAX_IMAGES;
  return (
    <View
      style={{
        marginHorizontal: GUTTER - SPACE.xs,
        paddingHorizontal: SPACE.xs + 2,
        paddingVertical: SPACE.xs + 2,
        borderRadius: RADIUS.sheet,
        backgroundColor: surfaces.sunken,
      }}
    >
      {photos.length ? (
        <Row style={{ gap: SPACE.md, paddingHorizontal: SPACE.sm, paddingTop: SPACE.md, paddingBottom: SPACE.xs }}>
          {photos.map((photo, index) => (
            <PendingPhoto key={photo.uri} photo={photo} index={index} onRemove={() => onRemovePhoto(index)} />
          ))}
        </Row>
      ) : null}
      <View style={{ flexDirection: 'row', alignItems: 'flex-end', minHeight: 40, paddingLeft: onAddPhoto ? 0 : SPACE.md }}>
        {onAddPhoto ? (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Add a photo"
            accessibilityState={{ disabled: !canAttach }}
            disabled={!canAttach}
            onPress={onAddPhoto}
            hitSlop={8}
            style={({ pressed }) => ({
              width: 40,
              height: 40,
              marginRight: SPACE.xs,
              borderRadius: RADIUS.pill,
              alignItems: 'center',
              justifyContent: 'center',
              opacity: canAttach ? 1 : 0.4,
              transform: [{ scale: pressed ? 0.92 : 1 }],
            })}
          >
            <ImagePlus size={21} color={colors.ink2} strokeWidth={2} />
          </Pressable>
        ) : null}
        <TextInput
          accessibilityLabel="Message"
          value={value}
          onChangeText={onChange}
          editable={!locked}
          placeholder={placeholder}
          placeholderTextColor={colors.ink3}
          selectionColor={mode === 'dark' ? 'rgba(255,255,255,0.28)' : 'rgba(17,17,17,0.18)'}
          cursorColor={colors.ink}
          keyboardAppearance={mode}
          multiline
          maxLength={maxLength}
          textAlignVertical="center"
          style={{ flex: 1, color: colors.ink, fontSize: 16, lineHeight: 22, maxHeight: 150, paddingTop: 9, paddingBottom: 9 }}
        />
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={streaming ? 'Stop reply' : 'Send'}
          accessibilityState={{ disabled: !active }}
          disabled={!active}
          onPress={streaming ? onStop : onSend}
          hitSlop={8}
          style={({ pressed }) => ({
            width: 40,
            height: 40,
            marginLeft: SPACE.sm,
            borderRadius: RADIUS.pill,
            alignItems: 'center',
            justifyContent: 'center',
            backgroundColor: active ? surfaces.primary : colors.hairline,
            transform: [{ scale: pressed ? 0.92 : 1 }],
          })}
        >
          {streaming ? (
            <Square size={14} color={colors.onPrimary} fill={colors.onPrimary} strokeWidth={0} />
          ) : (
            <ArrowUp size={20} color={active ? colors.onPrimary : colors.ink3} strokeWidth={2.6} />
          )}
        </Pressable>
      </View>
    </View>
  );
}

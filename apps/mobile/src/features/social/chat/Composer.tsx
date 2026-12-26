/**
 * Where a message is written. Everything a keystroke changes lives here, so the list above never
 * redraws while typing. It also owns the space under it: the keyboard, the emoji panel or the inset.
 */
import { gifLink, insertEmoji, replaceShortcodes, SOCIAL_LIMITS } from '@progress-graph/core';
import type { ReplyRef } from '@progress-graph/core';
import { Image } from 'expo-image';
import { Camera, Check, Image as Gallery, Keyboard as KeyboardIcon, Mic, SendHorizontal, Smile, X } from 'lucide-react-native';
import { memo, useCallback, useEffect, useRef, useState } from 'react';
import { Animated, BackHandler, Keyboard, PanResponder, Pressable, ScrollView, StyleSheet, TextInput, View, findNodeHandle } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { KeyboardMedia } from '../../../../modules/keyboard-media';
import type { KeyboardPictureEvent } from '../../../../modules/keyboard-media';
import { IconButton, Segmented, T } from '../../../components/ui';
import { LoadingIndicator } from '../../../components/LoadingIndicator';
import { errorMessage } from '../../../lib/api';
import { haptics, toast } from '../../../lib/haptics';
import { draftOf, setDraft, social } from '../../../lib/social';
import type { Attachment, ChatMessage } from '../../../lib/social';
import { useTheme } from '../../../lib/theme';
import { GUTTER, HAIRLINE, RADIUS, SPACE } from '../../../lib/tokens';
import { EmojiPicker, EmojiSuggestions, useSkinTone } from '../emoji';
import { firstName } from '../Face';
import { SNAP } from '../kit';
import { pickFromGallery, takePhoto, toAttachment } from '../people/picture';
import { GifSearch, useGifSearch } from './GifSearch';
import { mediaWord } from './MessageRow';
import { RecordingBar } from './RecordingBar';
import { startRecording, stopRecording } from './recorder';
import { useKeyboard } from './useKeyboard';

export type Context = { type: 'reply' | 'edit'; message: ChatMessage };

const BUTTON = 46;
const PANEL = 320;
/** What is left of the panel over the keyboard. */
const SEARCHING = 240;
/** A press shorter than this keeps recording without the finger. */
const TAP_MS = 300;
const SLIDE_TO_CANCEL = 110;
const PLACE = 72;

const fail = (error: unknown) => {
  haptics.error();
  toast(errorMessage(error), { alert: true });
};

const drop = (files: readonly Attachment[]) => social.dropFiles(files.map((file) => file.uri));

const replyRefOf = (message: ChatMessage): ReplyRef => ({
  id: message.id,
  senderId: message.sender.id,
  text: message.text.slice(0, 120),
  ...(message.text ? {} : { media: message.media[0]?.kind }),
});

export const Composer = memo(function Composer({
  chatId,
  height,
  context,
  onContext,
  onSent,
}: {
  chatId: string;
  /** Of the whole screen, to know how much the keyboard covers. */
  height: number;
  context: Context | null;
  onContext: (context: Context | null) => void;
  onSent: () => void;
}) {
  const { colors, surfaces, mode } = useTheme();
  const insets = useSafeAreaInsets();
  const tone = useSkinTone();
  const input = useRef<TextInput>(null);
  const [text, setText] = useState(() => draftOf(chatId));
  const [caret, setCaret] = useState(text.length);
  const caretRef = useRef(caret);
  caretRef.current = caret;
  /** Set for one frame after an emoji went in, to put the caret behind it. */
  const [placed, setPlaced] = useState<number | null>(null);
  const [files, setFiles] = useState<Attachment[]>([]);
  const [panel, setPanel] = useState<'emoji' | 'gif' | null>(null);
  /** Typing in the panel's own search, which then sits on the keyboard. */
  const [isSearching, setSearching] = useState(false);
  const [isSaving, setSaving] = useState(false);
  const voice = useVoiceNote(chatId, context, onContext, onSent);

  const keyboard = useKeyboard(height);
  const lastCover = useRef(PANEL);
  if (keyboard.cover > 150) lastCover.current = keyboard.cover;
  const hasGifs = useGifSearch(panel !== null);

  const editing = context?.type === 'edit' ? context.message : null;
  const latest = useRef({ text, files, context });
  latest.current = { text, files, context };

  const write = useCallback(
    (next: string) => {
      latest.current.text = next;
      setText(next);
      if (latest.current.context?.type === 'edit') return;
      setDraft(chatId, next);
      social.typing(chatId, next !== '');
    },
    [chatId],
  );

  /** What was being written before an edit began, back when it ends. */
  const editingId = editing?.id;
  const editingText = editing?.text ?? '';
  useEffect(() => {
    if (!editingId) return;
    const before = latest.current.text;
    setText(editingText);
    setCaret(editingText.length);
    return () => setText(before);
  }, [editingId, editingText]);

  const contextId = context?.message.id;
  useEffect(() => {
    if (contextId) input.current?.focus();
  }, [contextId]);

  // Text is kept as a draft; pictures not sent are not.
  const isGone = useRef(false);
  useEffect(() => {
    isGone.current = false;
    return () => {
      isGone.current = true;
      social.typing(chatId, false);
      drop(latest.current.files);
    };
  }, [chatId]);

  // The panel stays under the keyboard until it is up, so nothing moves between the two.
  useEffect(() => {
    const shown = Keyboard.addListener('keyboardDidShow', () => {
      if (input.current?.isFocused()) setPanel(null);
      else setSearching(true);
    });
    const hidden = Keyboard.addListener('keyboardDidHide', () => setSearching(false));
    return () => {
      shown.remove();
      hidden.remove();
    };
  }, []);
  useEffect(() => {
    if (!panel) return;
    const back = BackHandler.addEventListener('hardwareBackPress', () => {
      setPanel(null);
      return true;
    });
    return () => back.remove();
  }, [panel]);

  const togglePanel = () => {
    if (panel) {
      input.current?.focus();
      return;
    }
    setPanel('emoji');
    Keyboard.dismiss();
  };

  const addEmoji = useCallback(
    (emoji: string) => {
      const next = insertEmoji(latest.current.text, caretRef.current, emoji);
      write(next.text);
      setCaret(next.caret);
      setPlaced(next.caret);
    },
    [write],
  );
  const attach = (pick: (limit: number) => Promise<Attachment[]>) => () => {
    const room = SOCIAL_LIMITS.mediaPerMessage - latest.current.files.length;
    if (room < 1) {
      toast(`${SOCIAL_LIMITS.mediaPerMessage} at most`, { alert: true });
      return;
    }
    pick(room).then((picked) => {
      if (isGone.current) drop(picked);
      else if (picked.length) setFiles((held) => [...held, ...picked].slice(0, SOCIAL_LIMITS.mediaPerMessage));
    }, fail);
  };

  /** A link where there is one, which the reader's phone loads itself; else the file. */
  const sendGif = useCallback(
    (gif: string | Attachment) => {
      const replyTo = latest.current.context?.type === 'reply' ? replyRefOf(latest.current.context.message) : undefined;
      onContext(null);
      onSent();
      const content = typeof gif === 'string' ? { text: gif } : { text: '', attachments: [gif] };
      social.send(chatId, { ...content, replyTo }).catch((error: unknown) => {
        drop(content.attachments ?? []);
        fail(error);
      });
    },
    [chatId, onContext, onSent],
  );

  /** From the keyboard or the clipboard: a GIF goes at once, as from the panel; a picture waits for a caption. */
  const receive = ({ tag, picture, link }: KeyboardPictureEvent) => {
    if (tag !== findNodeHandle(input.current)) return;
    const file = picture && toAttachment({ ...picture, mimeType: picture.mime });
    const address = link ? gifLink(link) : null;
    if (file && (editing || address)) drop([file]);
    if (editing) return;
    if (address) return sendGif(address);
    if (!file) return fail(new Error('This picture can’t be used.'));
    if (file.kind === 'gif') return sendGif(file);
    attach(() => Promise.resolve([file]))();
  };
  const received = useRef(receive);
  received.current = receive;
  useEffect(() => KeyboardMedia.subscribe((event) => received.current(event)), []);

  const send = () => {
    const body = replaceShortcodes(text.trim(), tone);
    if (editing) {
      if (!body || isSaving) return;
      if (body === editing.text) {
        onContext(null);
        return;
      }
      setSaving(true);
      social
        .edit(editing.id, body)
        .then(() => onContext(null), fail)
        .finally(() => setSaving(false));
      return;
    }
    if (!body && !files.length) return;
    haptics.tap();
    const written = { text, files, context };
    write('');
    latest.current.files = [];
    setFiles([]);
    onContext(null);
    onSent();
    social.typing(chatId, false);
    const replyTo = context ? replyRefOf(context.message) : undefined;
    social.send(chatId, { text: body, attachments: files.length ? files : undefined, replyTo }).catch((error: unknown) => {
      fail(error);
      // Refused before it was queued, such as a GIF that is too large: give it back to change.
      if (isGone.current || latest.current.text || latest.current.files.length) return drop(written.files);
      write(written.text);
      setFiles(written.files);
      onContext(written.context);
    });
  };

  const removeFile = (index: number) => {
    drop(files.slice(index, index + 1));
    setFiles(files.filter((_, at) => at !== index));
  };

  const hasContent = text.trim() !== '' || files.length > 0;
  const below = !panel
    ? Math.max(keyboard.cover, keyboard.isOpen ? 0 : insets.bottom)
    : isSearching
      ? keyboard.cover + SEARCHING
      : Math.max(PANEL - 60, lastCover.current);
  const isRecording = voice.phase !== 'idle';

  return (
    <View style={{ backgroundColor: surfaces.canvas }}>
      {isRecording ? null : <EmojiSuggestions text={text} caret={caret} onPick={addEmoji} />}
      {context && !isRecording ? <ContextBar context={context} onClose={() => onContext(null)} /> : null}
      {files.length && !isRecording ? <Files files={files} onRemove={removeFile} /> : null}
      <View style={styles.row}>
        <View style={{ flex: 1 }}>
          <View
            importantForAccessibility={isRecording ? 'no-hide-descendants' : 'auto'}
            accessibilityElementsHidden={isRecording}
            style={[styles.field, { backgroundColor: surfaces.sunken }]}
          >
            <IconButton icon={panel ? KeyboardIcon : Smile} label={panel ? 'Keyboard' : 'Emoji'} plain size={BUTTON} color={colors.ink2} onPress={togglePanel} />
            <TextInput
              ref={input}
              value={text}
              onChangeText={(next) => {
                setPlaced(null);
                write(next);
              }}
              selection={placed === null ? undefined : { start: placed, end: placed }}
              onSelectionChange={({ nativeEvent }) => {
                setCaret(nativeEvent.selection.end);
                setPlaced(null);
              }}
              onFocus={() => KeyboardMedia.accept(findNodeHandle(input.current))}
              multiline
              maxLength={SOCIAL_LIMITS.messageText}
              placeholder={files.length ? 'Add a caption' : 'Message'}
              accessibilityLabel="Message"
              placeholderTextColor={colors.ink3}
              selectionColor={mode === 'dark' ? 'rgba(255,255,255,0.28)' : 'rgba(17,17,17,0.18)'}
              cursorColor={colors.ink}
              keyboardAppearance={mode}
              style={[styles.input, { color: colors.ink }]}
            />
            {editing ? null : <IconButton icon={Gallery} label="Add photos" plain size={BUTTON - 6} color={colors.ink2} onPress={attach(pickFromGallery)} />}
            {editing || text ? null : <IconButton icon={Camera} label="Take a photo" plain size={BUTTON - 6} color={colors.ink2} onPress={attach(takePhoto)} />}
          </View>
          {/* Over the text field, which keeps the keyboard up meanwhile. */}
          {isRecording ? (
            <View style={StyleSheet.absoluteFill}>
              <RecordingBar hold={voice.phase === 'holding'} slide={voice.slide} onDelete={() => voice.finish(false)} />
            </View>
          ) : null}
        </View>
        {hasContent || editing || voice.phase === 'locked' ? (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={editing ? 'Save' : 'Send'}
            accessibilityState={{ busy: isSaving, disabled: isSaving }}
            hitSlop={4}
            onPress={() => (voice.phase === 'locked' ? voice.finish(true) : send())}
            style={({ pressed }) => [styles.send, { backgroundColor: surfaces.primary, transform: [{ scale: pressed ? 0.92 : 1 }] }]}
          >
            {isSaving ? (
              <LoadingIndicator size={24} color={colors.onPrimary} />
            ) : editing ? (
              <Check size={21} color={colors.onPrimary} strokeWidth={2.6} />
            ) : (
              <SendHorizontal size={21} color={colors.onPrimary} />
            )}
          </Pressable>
        ) : (
          <View
            {...voice.handlers}
            accessible
            accessibilityRole="button"
            accessibilityLabel="Record a voice note"
            accessibilityActions={[{ name: 'activate' }]}
            onAccessibilityAction={voice.startFree}
            style={[styles.send, { backgroundColor: isRecording ? surfaces.primary : surfaces.sunken }]}
          >
            <Mic size={21} color={isRecording ? colors.onPrimary : colors.ink} />
          </View>
        )}
      </View>
      <View style={{ height: below }}>
        {panel && !isRecording ? (
          <View style={{ flex: 1, paddingBottom: isSearching ? keyboard.cover : insets.bottom, borderTopWidth: HAIRLINE, borderTopColor: colors.hairline }}>
            {hasGifs ? (
              <View style={{ paddingHorizontal: GUTTER, paddingTop: SPACE.sm }}>
                <Segmented options={PANELS} value={panel} onChange={setPanel} />
              </View>
            ) : null}
            {panel === 'gif' ? <GifSearch onPick={sendGif} /> : <EmojiPicker onPick={addEmoji} />}
          </View>
        ) : null}
      </View>
    </View>
  );
});

const PANELS = [
  { value: 'emoji', label: 'Emoji' },
  { value: 'gif', label: 'GIFs' },
] as const;

/** Hold the microphone to record and let go to send, slide left to cancel, or tap to record without holding. */
function useVoiceNote(chatId: string, context: Context | null, onContext: (context: Context | null) => void, onSent: () => void) {
  const [phase, setPhase] = useState<'idle' | 'holding' | 'locked'>('idle');
  const [slide] = useState(() => new Animated.Value(0));
  const phaseRef = useRef(phase);
  const go = useCallback((next: typeof phase) => {
    phaseRef.current = next;
    setPhase(next);
  }, []);
  const latest = useRef({ chatId, context, onContext, onSent });
  latest.current = { chatId, context, onContext, onSent };

  const finish = useCallback(
    (keep: boolean) => {
      if (phaseRef.current === 'idle') return;
      go('idle');
      slide.setValue(0);
      if (!keep) haptics.select();
      stopRecording(keep).then((note) => {
        if (!note) return;
        const now = latest.current;
        const replyTo = now.context?.type === 'reply' ? replyRefOf(now.context.message) : undefined;
        now.onContext(null);
        now.onSent();
        return social.send(now.chatId, { text: '', attachments: [note], replyTo }).catch((error: unknown) => {
          drop([note]);
          throw error;
        });
      }).catch(fail);
    },
    [go, slide],
  );

  const start = useCallback(
    (how: 'holding' | 'locked') => {
      if (phaseRef.current !== 'idle') return;
      haptics.tap();
      go(how);
      startRecording(() => finish(true)).then(
        (started) => {
          if (!started) go('idle');
        },
        (error: unknown) => {
          go('idle');
          fail(error);
        },
      );
    },
    [finish, go],
  );

  const [responder] = useState(() => {
    let startedAt = 0;
    return PanResponder.create({
      onStartShouldSetPanResponder: () => true,
      onPanResponderTerminationRequest: () => false,
      onPanResponderGrant: () => {
        startedAt = Date.now();
        slide.setValue(0);
        start('holding');
      },
      onPanResponderMove: (_, { dx }) => {
        if (phaseRef.current !== 'holding') return;
        slide.setValue(Math.min(0, dx) / 2);
        if (dx < -SLIDE_TO_CANCEL) finish(false);
      },
      onPanResponderRelease: () => {
        if (phaseRef.current !== 'holding') return;
        Animated.spring(slide, { ...SNAP, toValue: 0 }).start();
        if (Date.now() - startedAt < TAP_MS) go('locked');
        else finish(true);
      },
      // Something else took the touch, such as a system gesture: keep what was said.
      onPanResponderTerminate: () => {
        if (phaseRef.current === 'holding') go('locked');
      },
    });
  });

  // Leaving the chat throws an unfinished recording away.
  useEffect(() => () => void stopRecording(false).catch(() => {}), []);

  return { phase, slide, finish, startFree: () => start('locked'), handlers: responder.panHandlers };
}

function ContextBar({ context: { type, message }, onClose }: { context: Context; onClose: () => void }) {
  const { colors } = useTheme();
  const title = type === 'edit' ? 'Edit message' : message.mine ? 'Reply to yourself' : `Reply to ${firstName(message.sender.name)}`;
  return (
    <View style={[styles.context, { borderTopColor: colors.hairline }]}>
      <View style={{ width: 3, alignSelf: 'stretch', borderRadius: RADIUS.pill, backgroundColor: colors.ink }} />
      <View style={{ flex: 1 }}>
        <T variant="caption" color={colors.ink} style={{ fontWeight: '700' }}>
          {title}
        </T>
        <T variant="caption" numberOfLines={1}>
          {message.text || mediaWord(message.media[0]?.kind)}
        </T>
      </View>
      <IconButton icon={X} label="Cancel" plain size={36} color={colors.ink2} onPress={onClose} />
    </View>
  );
}

function Files({ files, onRemove }: { files: Attachment[]; onRemove: (index: number) => void }) {
  const { surfaces } = useTheme();
  return (
    <ScrollView horizontal showsHorizontalScrollIndicator={false} keyboardShouldPersistTaps="always" style={{ flexGrow: 0 }} contentContainerStyle={styles.files}>
      {files.map((file, index) => (
        <View key={`${file.uri}:${index}`}>
          <Image source={{ uri: file.uri }} contentFit="cover" autoplay={false} cachePolicy="memory" style={[styles.file, { backgroundColor: surfaces.sunken }]} />
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={`Remove ${file.kind === 'gif' ? 'GIF' : 'photo'} ${index + 1}`}
            hitSlop={8}
            onPress={() => onRemove(index)}
            style={[styles.remove, { backgroundColor: surfaces.primary, borderColor: surfaces.canvas }]}
          >
            <RemoveIcon />
          </Pressable>
        </View>
      ))}
    </ScrollView>
  );
}

function RemoveIcon() {
  const { colors } = useTheme();
  return <X size={12} color={colors.onPrimary} strokeWidth={3} />;
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'flex-end', gap: SPACE.sm, paddingHorizontal: SPACE.md, paddingVertical: SPACE.sm },
  field: { flexDirection: 'row', alignItems: 'flex-end', minHeight: BUTTON, borderRadius: RADIUS.sheet - 5 },
  input: { flex: 1, minHeight: BUTTON, maxHeight: 140, fontSize: 16, lineHeight: 21, paddingTop: 12, paddingBottom: 12, paddingHorizontal: 0, textAlignVertical: 'center' },
  send: { width: BUTTON, height: BUTTON, borderRadius: RADIUS.pill, alignItems: 'center', justifyContent: 'center' },
  context: { flexDirection: 'row', alignItems: 'center', gap: SPACE.md, borderTopWidth: HAIRLINE, paddingLeft: GUTTER, paddingRight: SPACE.md, paddingTop: SPACE.sm },
  files: { gap: SPACE.sm, paddingHorizontal: SPACE.md, paddingTop: SPACE.md },
  file: { width: PLACE, height: PLACE, borderRadius: RADIUS.md },
  remove: { position: 'absolute', top: -6, right: -6, width: 22, height: 22, borderRadius: RADIUS.pill, borderWidth: 2, alignItems: 'center', justifyContent: 'center' },
});

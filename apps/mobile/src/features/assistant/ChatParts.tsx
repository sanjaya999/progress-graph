/** Pieces of the Assistant screen: messages, action captions, confirmation cards and the composer. */
import type { AssistantAction, AssistantDecision, AssistantMessage } from '@progress-graph/core';
import { ArrowUp, Check, CircleAlert, X } from 'lucide-react-native';
import { useState } from 'react';
import { ActivityIndicator, Pressable, TextInput, View } from 'react-native';

import { Button, Pill, Row, T } from '../../components/ui';
import { plainText } from '../../lib/assistantChat';
import { haptics } from '../../lib/haptics';
import { useTheme } from '../../lib/theme';
import { CONTROL, GUTTER, HAIRLINE, RADIUS, SPACE } from '../../lib/tokens';

export const SUGGESTIONS = [
  'How am I doing this week?',
  'Mark today’s goals done',
  'Log 500 ml of water',
  'Plan my workout week',
] as const;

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

export function MessageItem({ message }: { message: AssistantMessage }) {
  const { surfaces } = useTheme();
  if (message.role === 'user') {
    return (
      <View style={{ alignItems: 'flex-end', paddingLeft: 48 }}>
        <View style={{ backgroundColor: surfaces.sunken, borderRadius: RADIUS.lg, paddingHorizontal: SPACE.lg, paddingVertical: SPACE.md }}>
          <T selectable>{message.text}</T>
        </View>
      </View>
    );
  }
  const captions = message.actions.filter((action) => action.status !== 'pending');
  const text = plainText(message.text);
  if (!text && captions.length === 0) return null;
  return (
    <View style={{ gap: SPACE.sm, paddingRight: SPACE.xxl }}>
      {captions.length ? (
        <View style={{ gap: SPACE.xs }}>
          {captions.map((action) => <ActionCaption key={action.toolCallId} action={action} />)}
        </View>
      ) : null}
      {text ? <T selectable style={{ fontSize: 16, lineHeight: 23 }}>{text}</T> : null}
    </View>
  );
}

/** Reply text as it streams in, with a spinner until the first words arrive. */
export function StreamingReply({ draft, captions }: { draft: string; captions: string[] }) {
  const { colors } = useTheme();
  const text = plainText(draft);
  return (
    <View style={{ gap: SPACE.sm, paddingRight: SPACE.xxl }}>
      <ActivityCaptions captions={captions} />
      {text ? (
        <T style={{ fontSize: 16, lineHeight: 23 }}>{text}</T>
      ) : (
        <ActivityIndicator size="small" color={colors.ink2} style={{ alignSelf: 'flex-start' }} />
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

export function Suggestions({ onPick }: { onPick: (text: string) => void }) {
  return (
    <Row style={{ flexWrap: 'wrap', gap: SPACE.sm, justifyContent: 'center' }}>
      {SUGGESTIONS.map((text) => (
        <Pill key={text} label={text} selected={false} onPress={() => onPick(text)} />
      ))}
    </Row>
  );
}

export function Composer({
  value,
  onChange,
  onSend,
  disabled,
  placeholder,
}: {
  value: string;
  onChange: (text: string) => void;
  onSend: () => void;
  disabled: boolean;
  placeholder: string;
}) {
  const { colors, surfaces, mode } = useTheme();
  const canSend = !disabled && value.trim().length > 0;
  return (
    <Row
      style={{
        gap: SPACE.sm,
        alignItems: 'flex-end',
        marginHorizontal: GUTTER,
        paddingLeft: SPACE.lg,
        paddingRight: SPACE.xs,
        paddingVertical: SPACE.xs,
        borderRadius: RADIUS.lg,
        backgroundColor: surfaces.sunken,
      }}
    >
      <TextInput
        accessibilityLabel="Message"
        value={value}
        onChangeText={onChange}
        editable={!disabled}
        placeholder={placeholder}
        placeholderTextColor={colors.ink3}
        selectionColor={mode === 'dark' ? 'rgba(255,255,255,0.28)' : 'rgba(17,17,17,0.18)'}
        cursorColor={colors.ink}
        keyboardAppearance={mode}
        multiline
        maxLength={4000}
        style={{ flex: 1, color: colors.ink, fontSize: 16, maxHeight: 140, paddingVertical: SPACE.sm + 2 }}
      />
      <Pressable
        accessibilityRole="button"
        accessibilityLabel="Send"
        accessibilityState={{ disabled: !canSend }}
        disabled={!canSend}
        onPress={onSend}
        hitSlop={6}
        style={({ pressed }) => ({
          width: CONTROL.iconButton,
          height: CONTROL.iconButton,
          borderRadius: RADIUS.pill,
          alignItems: 'center',
          justifyContent: 'center',
          backgroundColor: surfaces.primary,
          opacity: canSend ? (pressed ? 0.7 : 1) : 0.3,
          transform: [{ scale: pressed ? 0.94 : 1 }],
        })}
      >
        <ArrowUp size={20} color={colors.onPrimary} strokeWidth={2.4} />
      </Pressable>
    </Row>
  );
}

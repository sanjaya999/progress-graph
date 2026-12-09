import { AlertCircle } from 'lucide-react-native';
import { useState } from 'react';
import type { ReactNode, Ref } from 'react';
import { TextInput, View } from 'react-native';
import type { TextInputProps, TextStyle } from 'react-native';

import { Row, T } from '../components/ui';
import { useTheme } from '../lib/theme';
import { CONTROL, HAIRLINE, RADIUS, SPACE } from '../lib/tokens';

/** The sign-in screens' labeled field: a hint on the right, the error under it. */
export function AuthInput({
  label,
  hint,
  error,
  accessory,
  inputRef,
  inputStyle,
  ...props
}: TextInputProps & {
  label: string;
  hint?: string;
  error?: string;
  accessory?: ReactNode;
  inputRef?: Ref<TextInput>;
  /** Added to the input's own style, such as the code field's larger, spaced digits. */
  inputStyle?: TextStyle;
}) {
  const { colors, mode } = useTheme();
  const [focused, setFocused] = useState(false);
  const borderColor = error ? colors.miss : focused ? colors.ink : colors.strong;
  return (
    <View style={{ gap: SPACE.sm }}>
      <Row style={{ justifyContent: 'space-between' }}>
        <T variant="label" color={colors.ink}>
          {label}
        </T>
        {hint && !error ? <T variant="caption">{hint}</T> : null}
      </Row>
      <View style={{ justifyContent: 'center' }}>
        <TextInput
          ref={inputRef}
          accessibilityLabel={label}
          accessibilityHint={error}
          placeholderTextColor={colors.ink3}
          selectionColor={mode === 'dark' ? 'rgba(255,255,255,0.28)' : 'rgba(17,17,17,0.18)'}
          cursorColor={colors.ink}
          keyboardAppearance={mode}
          {...props}
          onFocus={(event) => {
            setFocused(true);
            props.onFocus?.(event);
          }}
          onBlur={(event) => {
            setFocused(false);
            props.onBlur?.(event);
          }}
          style={{
            height: CONTROL.input,
            borderWidth: HAIRLINE,
            borderRadius: RADIUS.md,
            borderColor,
            paddingLeft: SPACE.lg,
            paddingRight: accessory ? CONTROL.input : SPACE.lg,
            fontSize: 16,
            color: colors.ink,
            ...inputStyle,
          }}
        />
        {accessory ? <View style={{ position: 'absolute', right: SPACE.xs }}>{accessory}</View> : null}
      </View>
      {error ? (
        <T variant="label" color={colors.miss} accessibilityRole="alert" accessibilityLiveRegion="polite">
          {error}
        </T>
      ) : null}
    </View>
  );
}

/** A problem with the whole form, under the fields. */
export function FormError({ message }: { message: string }) {
  const { colors } = useTheme();
  return (
    <Row
      style={{
        gap: SPACE.sm,
        marginTop: SPACE.lg,
        padding: SPACE.md,
        borderRadius: RADIUS.md,
        backgroundColor: colors.missSoft,
        alignItems: 'flex-start',
      }}
    >
      <AlertCircle size={16} color={colors.miss} style={{ marginTop: 1 }} />
      <T variant="label" color={colors.miss} style={{ flex: 1 }} accessibilityRole="alert" accessibilityLiveRegion="polite">
        {message}
      </T>
    </Row>
  );
}

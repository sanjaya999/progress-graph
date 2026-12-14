import { router, useLocalSearchParams } from 'expo-router';
import { AlertCircle, Eye, EyeOff } from 'lucide-react-native';
import { useRef, useState } from 'react';
import type { ReactNode, Ref } from 'react';
import { KeyboardAvoidingView, Pressable, ScrollView, Text, TextInput, View } from 'react-native';
import type { TextInputProps } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import Svg, { Circle, Path, Rect } from 'react-native-svg';

import { LoadingIndicator } from '../components/LoadingIndicator';
import { Button, Row, T } from '../components/ui';
import { useAuth } from '../lib/auth';
import { MIN_PASSWORD_LENGTH, checkCredentials, describeAuthFailure } from '../lib/authErrors';
import type { AuthField, AuthMode, AuthProblem } from '../lib/authErrors';
import { haptics } from '../lib/haptics';
import { useTheme } from '../lib/theme';
import { CONTROL, HAIRLINE, RADIUS, SPACE } from '../lib/tokens';
import { OfflineStartSheet } from './offline/OfflineStartSheet';
import { ServerUrlForm } from './ServerUrlForm';

const COPY: Record<AuthMode, { title: string; subtitle: string; submit: string; switchPrompt: string; switchAction: string }> = {
  login: {
    title: 'Welcome back',
    subtitle: 'Sign in to pick up where you left off.',
    submit: 'Sign in',
    switchPrompt: 'New here?',
    switchAction: 'Create an account',
  },
  register: {
    title: 'Let’s get you started',
    subtitle: 'Check in on your goals each day and watch the small wins add up.',
    submit: 'Create account',
    switchPrompt: 'Already have an account?',
    switchAction: 'Sign in',
  },
};

function BrandMark() {
  const { colors } = useTheme();
  return (
    <Svg width={36} height={36} viewBox="0 0 56 56">
      <Rect width={56} height={56} rx={15} fill={colors.primary} />
      <Path
        d="M13 39 L23 29 L31 34 L42 19"
        stroke={colors.onPrimary}
        strokeWidth={4.5}
        strokeLinecap="round"
        strokeLinejoin="round"
        fill="none"
      />
      <Circle cx={42} cy={19} r={4.5} fill={colors.onPrimary} />
    </Svg>
  );
}

/** Google's four-color "G", drawn from its official sign-in button artwork. */
function GoogleG({ size = 20 }: { size?: number }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 48 48">
      <Path
        fill="#EA4335"
        d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z"
      />
      <Path
        fill="#4285F4"
        d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z"
      />
      <Path
        fill="#FBBC05"
        d="M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19z"
      />
      <Path
        fill="#34A853"
        d="M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z"
      />
    </Svg>
  );
}

/** Google's sign-in branding fixes these colors; they don't follow the app palette. */
const GOOGLE_BUTTON = {
  light: { fill: '#FFFFFF', stroke: '#747775', ink: '#1F1F1F' },
  dark: { fill: '#131314', stroke: '#8E918F', ink: '#E3E3E3' },
} as const;

function GoogleButton({ onPress, loading, disabled }: { onPress: () => void; loading: boolean; disabled: boolean }) {
  const { mode, isMaterialYou } = useTheme();
  const look = GOOGLE_BUTTON[mode];
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel="Continue with Google"
      accessibilityState={{ disabled: disabled || loading, busy: loading }}
      disabled={disabled || loading}
      onPress={onPress}
      style={({ pressed }) => ({
        height: CONTROL.buttonTall,
        borderRadius: isMaterialYou ? RADIUS.pill : RADIUS.md,
        borderWidth: HAIRLINE,
        borderColor: look.stroke,
        backgroundColor: look.fill,
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'center',
        gap: SPACE.md,
        opacity: disabled ? 0.4 : pressed ? 0.75 : 1,
        transform: [{ scale: pressed ? 0.98 : 1 }],
      })}
    >
      {loading ? (
        <LoadingIndicator size={32} color={look.ink} />
      ) : (
        <>
          <GoogleG />
          <Text style={{ color: look.ink, fontSize: 15, fontWeight: '500' }}>Continue with Google</Text>
        </>
      )}
    </Pressable>
  );
}

function OrDivider() {
  const { colors } = useTheme();
  const line = { flex: 1, height: HAIRLINE, backgroundColor: colors.hairline };
  return (
    <Row style={{ gap: SPACE.md, marginVertical: SPACE.xxl }}>
      <View style={line} />
      <T variant="caption">or</T>
      <View style={line} />
    </Row>
  );
}

function AuthInput({
  label,
  hint,
  error,
  accessory,
  inputRef,
  ...props
}: TextInputProps & {
  label: string;
  hint?: string;
  error?: string;
  accessory?: ReactNode;
  inputRef?: Ref<TextInput>;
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

export function AuthForm({ mode }: { mode: AuthMode }) {
  const { login, register, loginWithGoogle } = useAuth();
  const { colors, surfaces } = useTheme();
  const insets = useSafeAreaInsets();
  const params = useLocalSearchParams<{ email?: string }>();
  const [name, setName] = useState('');
  const [email, setEmail] = useState(typeof params.email === 'string' ? params.email : '');
  const [password, setPassword] = useState('');
  const [passwordVisible, setPasswordVisible] = useState(false);
  const [busy, setBusy] = useState<'email' | 'google' | null>(null);
  const [problem, setProblem] = useState<AuthProblem | null>(null);
  const [showServer, setShowServer] = useState(false);
  const [offlineOpen, setOfflineOpen] = useState(false);
  // State updates land a frame late, so a quick double tap would otherwise send twice.
  const inFlight = useRef(false);
  const emailRef = useRef<TextInput>(null);
  const passwordRef = useRef<TextInput>(null);
  const registering = mode === 'register';
  const copy = COPY[mode];

  const focusField = (field: AuthField | null) => {
    if (field === 'email') emailRef.current?.focus();
    if (field === 'password') passwordRef.current?.focus();
  };

  const fail = (next: AuthProblem) => {
    haptics.error();
    setProblem(next);
    focusField(next.field);
  };

  const run = async (kind: 'email' | 'google', action: () => Promise<unknown>) => {
    if (inFlight.current) return;
    inFlight.current = true;
    setBusy(kind);
    setProblem(null);
    try {
      await action();
    } catch (failure) {
      fail(describeAuthFailure(mode, failure));
    } finally {
      inFlight.current = false;
      setBusy(null);
    }
  };

  const submit = () => {
    const invalid = checkCredentials(mode, email, password);
    if (invalid) return fail(invalid);
    run('email', () => (registering ? register(email, password, name) : login(email, password)));
  };

  const edit = (setter: (value: string) => void) => (value: string) => {
    setter(value);
    if (problem) setProblem(null);
  };

  const fieldError = (field: AuthField) => (problem?.field === field ? problem.message : undefined);
  const formError = problem && problem.field === null ? problem.message : null;

  return (
    <View
      style={{
        flex: 1,
        backgroundColor: surfaces.canvas,
        paddingTop: insets.top,
        paddingBottom: insets.bottom,
        paddingLeft: insets.left,
        paddingRight: insets.right,
      }}
    >
      <KeyboardAvoidingView behavior="padding" style={{ flex: 1 }}>
        <ScrollView
          keyboardShouldPersistTaps="handled"
          keyboardDismissMode="interactive"
          contentContainerStyle={{ flexGrow: 1, paddingHorizontal: SPACE.xxl, paddingTop: SPACE.xxl }}
        >
          {/* Anchored to the top, so the form stays put when the keyboard opens. */}
          <View style={{ flexGrow: 1, width: '100%', maxWidth: 440, alignSelf: 'center' }}>
            <Row style={{ gap: SPACE.sm + 2 }}>
              <BrandMark />
              <T variant="strong">Progress Graph</T>
            </Row>

            <View style={{ marginTop: SPACE.xxl * 2, gap: SPACE.sm }}>
              <T variant="title" accessibilityRole="header">
                {copy.title}
              </T>
              <T muted>{copy.subtitle}</T>
            </View>

            <View style={{ marginTop: SPACE.xxl + SPACE.sm }}>
              <GoogleButton
                onPress={() => run('google', loginWithGoogle)}
                loading={busy === 'google'}
                disabled={busy === 'email'}
              />
            </View>

            <OrDivider />

            <View style={{ gap: SPACE.lg }}>
              {registering ? (
                <AuthInput
                  label="Name"
                  hint="Optional"
                  value={name}
                  onChangeText={edit(setName)}
                  autoCapitalize="words"
                  autoComplete="name"
                  textContentType="name"
                  maxLength={120}
                  returnKeyType="next"
                  submitBehavior="submit"
                  onSubmitEditing={() => emailRef.current?.focus()}
                />
              ) : null}
              <AuthInput
                inputRef={emailRef}
                label="Email"
                placeholder="you@example.com"
                value={email}
                onChangeText={edit(setEmail)}
                error={fieldError('email')}
                autoCapitalize="none"
                autoCorrect={false}
                autoComplete="email"
                textContentType="username"
                keyboardType="email-address"
                returnKeyType="next"
                submitBehavior="submit"
                onSubmitEditing={() => passwordRef.current?.focus()}
              />
              <AuthInput
                inputRef={passwordRef}
                label="Password"
                hint={registering ? `At least ${MIN_PASSWORD_LENGTH} characters` : undefined}
                value={password}
                onChangeText={edit(setPassword)}
                error={fieldError('password')}
                secureTextEntry={!passwordVisible}
                autoCapitalize="none"
                autoCorrect={false}
                autoComplete={registering ? 'new-password' : 'current-password'}
                textContentType={registering ? 'newPassword' : 'password'}
                maxLength={128}
                returnKeyType="go"
                onSubmitEditing={submit}
                accessory={
                  <Pressable
                    accessibilityRole="button"
                    accessibilityLabel={passwordVisible ? 'Hide password' : 'Show password'}
                    onPress={() => setPasswordVisible((value) => !value)}
                    style={{ width: 44, height: 44, alignItems: 'center', justifyContent: 'center' }}
                  >
                    {passwordVisible ? (
                      <EyeOff size={20} color={colors.ink2} />
                    ) : (
                      <Eye size={20} color={colors.ink2} />
                    )}
                  </Pressable>
                }
              />
            </View>

            {formError ? (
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
                <T
                  variant="label"
                  color={colors.miss}
                  style={{ flex: 1 }}
                  accessibilityRole="alert"
                  accessibilityLiveRegion="polite"
                >
                  {formError}
                </T>
              </Row>
            ) : null}

            <Button
              label={copy.submit}
              onPress={submit}
              loading={busy === 'email'}
              disabled={busy === 'google'}
              style={{ height: CONTROL.buttonTall, marginTop: SPACE.xxl }}
            />
            <Button
              variant="ghost"
              label="Continue offline"
              onPress={() => {
                haptics.tap();
                setOfflineOpen(true);
              }}
              disabled={busy !== null}
              style={{ height: CONTROL.buttonTall, marginTop: SPACE.sm }}
            />

            <View style={{ flexGrow: 1, minHeight: SPACE.xxl * 2 }} />

            <Pressable
              accessibilityRole="link"
              accessibilityLabel={`${copy.switchPrompt} ${copy.switchAction}`}
              disabled={busy !== null}
              onPress={() =>
                router.replace({
                  pathname: registering ? '/login' : '/register',
                  params: email.trim() ? { email: email.trim() } : {},
                })
              }
              style={({ pressed }) => ({ minHeight: 44, justifyContent: 'center', opacity: pressed ? 0.6 : 1 })}
            >
              <T style={{ textAlign: 'center' }} muted>
                {copy.switchPrompt}{' '}
                <T variant="strong" style={{ textDecorationLine: 'underline' }}>
                  {copy.switchAction}
                </T>
              </T>
            </Pressable>

            <Pressable
              accessibilityRole="button"
              accessibilityState={{ expanded: showServer }}
              onPress={() => setShowServer((value) => !value)}
              style={({ pressed }) => ({
                minHeight: 44,
                justifyContent: 'center',
                alignSelf: 'center',
                paddingHorizontal: SPACE.md,
                opacity: pressed ? 0.6 : 1,
              })}
            >
              <T variant="caption">{showServer ? 'Hide server settings' : 'Server settings'}</T>
            </Pressable>
            {showServer ? (
              <View style={{ paddingBottom: SPACE.lg }}>
                <ServerUrlForm />
              </View>
            ) : null}
          </View>
        </ScrollView>
      </KeyboardAvoidingView>
      <OfflineStartSheet visible={offlineOpen} onClose={() => setOfflineOpen(false)} />
    </View>
  );
}

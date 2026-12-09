import { useEffect, useRef, useState } from 'react';
import { Pressable, View } from 'react-native';

import { Button, T } from '../components/ui';
import { useAuth } from '../lib/auth';
import { CODE_LENGTH, cleanCode, describeCodeFailure } from '../lib/authErrors';
import { haptics } from '../lib/haptics';
import { CONTROL, SPACE } from '../lib/tokens';
import { AuthInput } from './AuthFields';

/**
 * The 6-digit code step, after a sign-up or a sign-in the server refused with
 * EMAIL_NOT_VERIFIED. `cooldown` is the seconds until a code may be sent again:
 * the server's 60 right after a sign-up, 0 when no code was just sent.
 */
export function VerifyEmailStep({
  email,
  cooldown: initialCooldown,
  onBack,
}: {
  email: string;
  cooldown: number;
  onBack: () => void;
}) {
  const { verifyEmail, resendVerification } = useAuth();
  const [code, setCode] = useState('');
  const [problem, setProblem] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [busy, setBusy] = useState<'verify' | 'resend' | null>(null);
  const [sent, setSent] = useState(initialCooldown > 0);
  const [cooldown, setCooldown] = useState(initialCooldown);
  // State updates land a frame late, so a quick double tap would otherwise send twice.
  const inFlight = useRef(false);

  useEffect(() => {
    if (cooldown <= 0) return;
    const timer = setTimeout(() => setCooldown((seconds) => seconds - 1), 1000);
    return () => clearTimeout(timer);
  }, [cooldown]);

  const run = async (kind: 'verify' | 'resend', action: () => Promise<void>) => {
    if (inFlight.current) return;
    inFlight.current = true;
    setBusy(kind);
    setProblem(null);
    setNotice(null);
    try {
      await action();
    } catch (failure) {
      haptics.error();
      const wait = (failure as { retryAfterSeconds?: unknown }).retryAfterSeconds;
      if (typeof wait === 'number') setCooldown(wait);
      setProblem(describeCodeFailure(failure));
    } finally {
      inFlight.current = false;
      setBusy(null);
    }
  };

  // Signing in swaps this screen for the app, so success needs nothing more here.
  const verify = (value: string) => {
    if (value.length === CODE_LENGTH) run('verify', () => verifyEmail(email, value));
  };

  const resend = () =>
    run('resend', async () => {
      const seconds = await resendVerification(email);
      haptics.success();
      setSent(true);
      setCode('');
      setCooldown(seconds);
      setNotice('New code sent');
    });

  const onChangeText = (raw: string) => {
    const next = cleanCode(raw);
    if (problem) setProblem(null);
    // Typing or pasting the last digit submits, as the keyboard's one-time-code suggestion does.
    if (next.length === CODE_LENGTH && code.length !== CODE_LENGTH) verify(next);
    setCode(next);
  };

  const resendLabel = cooldown > 0 ? `Resend code in ${cooldown}s` : sent ? 'Resend code' : 'Send code';

  return (
    <>
      <View style={{ marginTop: SPACE.xxl * 2, gap: SPACE.sm }}>
        <T variant="title" accessibilityRole="header">
          Check your email
        </T>
        <T muted>
          {sent ? 'Enter the 6-digit code we sent to ' : 'Your email isn’t verified yet. Send a code to '}
          <T variant="strong">{email}</T>
          {sent ? '.' : ', then enter it here.'}
        </T>
      </View>

      <View style={{ marginTop: SPACE.xxl + SPACE.sm }}>
        <AuthInput
          label="Verification code"
          hint={notice ?? undefined}
          placeholder="000000"
          value={code}
          onChangeText={onChangeText}
          error={problem ?? undefined}
          keyboardType="number-pad"
          inputMode="numeric"
          textContentType="oneTimeCode"
          autoComplete="one-time-code"
          autoFocus
          returnKeyType="go"
          onSubmitEditing={() => verify(code)}
          inputStyle={{
            height: CONTROL.buttonTall + SPACE.sm,
            fontSize: 24,
            fontWeight: '600',
            letterSpacing: 8,
            textAlign: 'center',
            fontVariant: ['tabular-nums'],
          }}
        />
      </View>

      <Button
        label="Verify"
        onPress={() => verify(code)}
        loading={busy === 'verify'}
        disabled={code.length !== CODE_LENGTH || busy === 'resend'}
        style={{ height: CONTROL.buttonTall, marginTop: SPACE.xxl }}
      />
      <Button
        variant="ghost"
        label={resendLabel}
        onPress={resend}
        loading={busy === 'resend'}
        disabled={cooldown > 0 || busy === 'verify'}
        style={{ height: CONTROL.buttonTall, marginTop: SPACE.sm }}
      />

      <View style={{ flexGrow: 1, minHeight: SPACE.xxl * 2 }} />

      <Pressable
        accessibilityRole="link"
        accessibilityLabel="Wrong email? Go back"
        disabled={busy !== null}
        onPress={onBack}
        style={({ pressed }) => ({ minHeight: 44, justifyContent: 'center', opacity: pressed ? 0.6 : 1 })}
      >
        <T style={{ textAlign: 'center' }} muted>
          Wrong email?{' '}
          <T variant="strong" style={{ textDecorationLine: 'underline' }}>
            Go back
          </T>
        </T>
      </Pressable>
    </>
  );
}

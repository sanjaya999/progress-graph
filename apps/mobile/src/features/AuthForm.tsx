import { Link } from 'expo-router';
import { ChevronDown, ChevronUp } from 'lucide-react-native';
import { useState } from 'react';
import { KeyboardAvoidingView, Pressable, ScrollView, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import Svg, { Circle, Path, Rect } from 'react-native-svg';

import { Button, Divider, ErrorBanner, Field, Row, T } from '../components/ui';
import { errorMessage } from '../lib/api';
import { useAuth } from '../lib/auth';
import { haptics } from '../lib/haptics';
import { useTheme } from '../lib/theme';
import { ServerUrlForm } from './ServerUrlForm';

function BrandMark() {
  const { colors } = useTheme();
  return (
    <Svg width={56} height={56} viewBox="0 0 56 56">
      <Rect width={56} height={56} rx={15} fill={colors.primary} />
      <Path
        d="M13 39 L23 29 L31 34 L42 19"
        stroke={colors.onPrimary}
        strokeWidth={4}
        strokeLinecap="round"
        strokeLinejoin="round"
        fill="none"
      />
      <Circle cx={42} cy={19} r={4} fill={colors.onPrimary} />
    </Svg>
  );
}

export function AuthForm({ mode }: { mode: 'login' | 'register' }) {
  const { login, register, loginWithGoogle } = useAuth();
  const { colors, surfaces } = useTheme();
  const insets = useSafeAreaInsets();
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState<'email' | 'google' | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [showServer, setShowServer] = useState(false);
  const registering = mode === 'register';

  const run = async (kind: 'email' | 'google', action: () => Promise<unknown>) => {
    setBusy(kind);
    setError(null);
    try {
      await action();
    } catch (failure) {
      haptics.error();
      setError(errorMessage(failure));
    } finally {
      setBusy(null);
    }
  };

  const submit = () => {
    if (!/^\S+@\S+\.\S+$/.test(email.trim())) return setError('Enter a valid email address.');
    if (registering && password.length < 8) return setError('Use a password of at least 8 characters.');
    if (!password) return setError('Enter your password.');
    run('email', () => (registering ? register(email, password, name) : login(email, password)));
  };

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
          contentContainerStyle={{ flexGrow: 1, justifyContent: 'center', padding: 24, gap: 16 }}
        >
          <View style={{ gap: 8, marginBottom: 8 }}>
            <BrandMark />
            <T variant="title" style={{ marginTop: 12 }}>
              {registering ? 'Create your account' : 'Progress Graph'}
            </T>
            <T muted>Small wins, weighted honestly.</T>
          </View>

          {registering ? (
            <Field label="Name (optional)" value={name} onChangeText={setName} autoComplete="name" maxLength={120} />
          ) : null}
          <Field
            label="Email"
            value={email}
            onChangeText={setEmail}
            autoCapitalize="none"
            autoCorrect={false}
            autoComplete="email"
            keyboardType="email-address"
          />
          <Field
            label="Password"
            value={password}
            onChangeText={setPassword}
            secureTextEntry
            autoCapitalize="none"
            autoComplete={registering ? 'new-password' : 'current-password'}
            maxLength={128}
            onSubmitEditing={submit}
          />
          {error ? (
            <View style={{ marginHorizontal: -20 }}>
              <ErrorBanner message={error} />
            </View>
          ) : null}
          <Button
            label={registering ? 'Create account' : 'Sign in'}
            onPress={submit}
            loading={busy === 'email'}
            disabled={busy === 'google'}
          />
          <Button
            variant="secondary"
            label="Continue with Google"
            onPress={() => run('google', loginWithGoogle)}
            loading={busy === 'google'}
            disabled={busy === 'email'}
          />

          <Link href={registering ? '/login' : '/register'} replace style={{ alignSelf: 'center', paddingVertical: 8 }}>
            <T variant="strong" style={{ textDecorationLine: 'underline' }}>
              {registering ? 'I already have an account' : 'Create an account'}
            </T>
          </Link>

          <Divider />
          <Pressable
            accessibilityRole="button"
            accessibilityState={{ expanded: showServer }}
            onPress={() => setShowServer((value) => !value)}
          >
            <Row style={{ justifyContent: 'center', gap: 6, paddingVertical: 4 }}>
              <T variant="label">Server URL</T>
              {showServer ? (
                <ChevronUp size={16} color={colors.ink2} />
              ) : (
                <ChevronDown size={16} color={colors.ink2} />
              )}
            </Row>
          </Pressable>
          {showServer ? <ServerUrlForm /> : null}
        </ScrollView>
      </KeyboardAvoidingView>
    </View>
  );
}

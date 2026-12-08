/**
 * Landing route for <scheme>://auth/callback. The token is read by
 * AuthProvider; this screen only waits for it and moves on.
 */
import { Redirect } from 'expo-router';
import { useEffect, useState } from 'react';
import { View } from 'react-native';

import { Loading } from '../../src/components/ui';
import { inSession, useAuth } from '../../src/lib/auth';

export default function AuthCallback() {
  const { status } = useAuth();
  const [timedOut, setTimedOut] = useState(false);
  useEffect(() => {
    const timer = setTimeout(() => setTimedOut(true), 8_000);
    return () => clearTimeout(timer);
  }, []);

  if (inSession(status)) return <Redirect href="/" />;
  if (timedOut) return <Redirect href="/login" />;
  return (
    <View style={{ flex: 1, justifyContent: 'center' }}>
      <Loading />
    </View>
  );
}

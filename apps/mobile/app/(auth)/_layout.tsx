import { Redirect, Stack } from 'expo-router';

import { inSession, useAuth } from '../../src/lib/auth';

export default function AuthLayout() {
  const { status } = useAuth();
  if (inSession(status)) return <Redirect href="/" />;
  return <Stack screenOptions={{ headerShown: false, animation: 'fade' }} />;
}

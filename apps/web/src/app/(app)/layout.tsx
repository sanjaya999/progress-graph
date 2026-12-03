import type { ReactNode } from 'react';
import { PreferencesProvider } from '@/components/providers/preferences-provider';
import { AppShell } from '@/components/shell/app-shell';

export default function AppLayout({ children }: Readonly<{ children: ReactNode }>) {
  return (
    <PreferencesProvider>
      <AppShell>{children}</AppShell>
    </PreferencesProvider>
  );
}

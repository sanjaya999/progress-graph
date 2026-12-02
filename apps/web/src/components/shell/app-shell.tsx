'use client';

import { Bell, ChartNoAxesCombined, House, ListChecks, Moon, Sun, Utensils } from 'lucide-react';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { useEffect } from 'react';
import type { ReactNode } from 'react';
import { useAuth } from '@/components/providers/auth-provider';
import { RemindersProvider, useReminders } from '@/components/providers/reminders-provider';
import { useTheme } from '@/components/providers/theme-provider';
import { NotificationsDrawer } from '@/components/reminders/notifications-drawer';
import { IconButton } from '@/components/ui/button';
import { Skeleton } from '@/components/ui/controls';
import { cn } from '@/lib/cn';
import { initials } from '@/lib/format';
import { LogoMark, Wordmark } from './wordmark';

const TABS = [
  { href: '/', label: 'Overview', icon: House },
  { href: '/plans', label: 'Plans', icon: ListChecks },
  { href: '/nutrition', label: 'Nutrition', icon: Utensils },
  { href: '/analytics', label: 'Analytics', icon: ChartNoAxesCombined },
] as const;

function isActive(pathname: string, href: string) {
  return href === '/' ? pathname === '/' : pathname === href || pathname.startsWith(`${href}/`);
}

export function AppShell({ children }: { children: ReactNode }) {
  const { status } = useAuth();
  const router = useRouter();
  const pathname = usePathname();

  useEffect(() => {
    if (status === 'unauthenticated') {
      router.replace(pathname === '/' ? '/login' : `/login?next=${encodeURIComponent(pathname)}`);
    }
  }, [status, router, pathname]);

  if (status !== 'authenticated') {
    return (
      <div className="flex min-h-dvh items-center justify-center" aria-busy="true" aria-live="polite">
        <div className="flex flex-col items-center gap-4">
          <LogoMark className="size-10 animate-pulse" />
          <span className="sr-only">Loading your space</span>
        </div>
      </div>
    );
  }

  return (
    <RemindersProvider>
      <div className="min-h-dvh">
        <TopBar />
        <main className="mx-auto w-full max-w-[1120px] px-4 pb-[calc(96px+env(safe-area-inset-bottom))] pt-4 sm:px-6 md:pb-20 md:pt-8 lg:px-10">
          {children}
        </main>
        <BottomNav />
        <NotificationsDrawer />
      </div>
    </RemindersProvider>
  );
}

function TopBar() {
  const pathname = usePathname();
  const { user } = useAuth();
  const { resolved, toggle } = useTheme();
  const { due, openDrawer } = useReminders();

  return (
    <header className="sticky top-0 z-40 border-b border-line bg-canvas/90 backdrop-blur-md supports-[backdrop-filter]:bg-canvas/80">
      <div className="mx-auto flex h-16 w-full max-w-[1120px] items-center justify-between gap-4 px-4 sm:px-6 lg:px-10">
        <Wordmark className="shrink-0" />

        <nav aria-label="Primary" className="absolute left-1/2 hidden -translate-x-1/2 items-center gap-1 md:flex">
          {TABS.map(({ href, label }) => {
            const active = isActive(pathname, href);
            return (
              <Link
                key={href}
                href={href}
                aria-current={active ? 'page' : undefined}
                className={cn(
                  'relative flex h-16 items-center px-4 text-[15px] font-semibold transition-colors',
                  active ? 'text-ink' : 'text-ink-2 hover:text-ink',
                )}
              >
                {label}
                <span
                  aria-hidden
                  className={cn(
                    'absolute inset-x-4 bottom-0 h-0.5 rounded-full bg-nav transition-opacity',
                    active ? 'opacity-100' : 'opacity-0',
                  )}
                />
              </Link>
            );
          })}
        </nav>

        <div className="flex items-center gap-1">
          <IconButton label={due.length ? `Notifications, ${due.length} due` : 'Notifications'} onClick={openDrawer}>
            <Bell className="size-5" aria-hidden />
            {due.length > 0 ? (
              <span className="num absolute right-1 top-1 flex h-[18px] min-w-[18px] items-center justify-center rounded-full bg-accent px-1 text-[11px] font-bold text-white ring-2 ring-canvas">
                {due.length > 9 ? '9+' : due.length}
              </span>
            ) : null}
          </IconButton>
          <IconButton label={resolved === 'dark' ? 'Switch to light mode' : 'Switch to dark mode'} onClick={toggle}>
            {resolved === 'dark' ? <Sun className="size-5" aria-hidden /> : <Moon className="size-5" aria-hidden />}
          </IconButton>
          <Link
            href="/profile"
            aria-label="Profile"
            title="Profile"
            aria-current={isActive(pathname, '/profile') ? 'page' : undefined}
            className={cn(
              'ml-1 flex size-9 items-center justify-center rounded-full text-sm font-bold transition-[transform,box-shadow] active:scale-[0.94]',
              isActive(pathname, '/profile') ? 'bg-primary text-primary-ink' : 'bg-ink text-canvas hover:opacity-85',
            )}
          >
            {user ? initials(user.name, user.email) : <Skeleton className="size-9 rounded-full" />}
          </Link>
        </div>
      </div>
    </header>
  );
}

function BottomNav() {
  const pathname = usePathname();
  return (
    <nav
      aria-label="Primary"
      className="fixed inset-x-0 bottom-0 z-40 border-t border-line bg-canvas pb-[env(safe-area-inset-bottom)] md:hidden"
    >
      <ul className="grid h-16 grid-cols-4">
        {TABS.map(({ href, label, icon: Icon }) => {
          const active = isActive(pathname, href);
          return (
            <li key={href}>
              <Link
                href={href}
                aria-current={active ? 'page' : undefined}
                className={cn(
                  'flex h-full flex-col items-center justify-center gap-1 text-[11px] font-semibold transition-colors active:scale-[0.96]',
                  active ? 'text-nav' : 'text-ink-2',
                )}
              >
                <Icon className="size-[22px]" strokeWidth={active ? 2.4 : 1.8} aria-hidden />
                {label}
              </Link>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}

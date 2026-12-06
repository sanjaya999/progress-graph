'use client';

import { Bell, ChartNoAxesCombined, Dumbbell, House, ListChecks, MessageCircle, Moon, Sun, Utensils } from 'lucide-react';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { useEffect } from 'react';
import type { ComponentProps, ReactNode } from 'react';
import { useAuth } from '@/components/providers/auth-provider';
import { usePreferences } from '@/components/providers/preferences-provider';
import { RemindersProvider, useReminders } from '@/components/providers/reminders-provider';
import { useTheme } from '@/components/providers/theme-provider';
import { NotificationsDrawer } from '@/components/reminders/notifications-drawer';
import { IconButton } from '@/components/ui/button';
import { Skeleton } from '@/components/ui/controls';
import { queries } from '@/lib/api-queries';
import { cn } from '@/lib/cn';
import { initials, localTodayKey } from '@/lib/format';
import { prefetchApi } from '@/lib/use-api';
import { LogoMark, Wordmark } from './wordmark';

const ALL_TABS = [
  { href: '/', label: 'Overview', icon: House },
  { href: '/plans', label: 'Plans', icon: ListChecks },
  { href: '/gym', label: 'Gym', icon: Dumbbell, module: 'gymEnabled' },
  { href: '/nutrition', label: 'Nutrition', icon: Utensils, module: 'nutritionEnabled' },
  { href: '/analytics', label: 'Analytics', icon: ChartNoAxesCombined },
] as const;

type TabHref = typeof ALL_TABS[number]['href'];

function TabLink({ href, ...props }: Omit<ComponentProps<typeof Link>, 'href'> & { href: TabHref }) {
  const router = useRouter();
  const { preferences } = usePreferences();

  function warmTab() {
    router.prefetch(href);
    const today = localTodayKey();
    switch (href) {
      case '/':
        void prefetchApi(...queries.goals(today));
        void prefetchApi(...queries.note(today));
        if (preferences.gymEnabled) {
          void prefetchApi(...queries.gym(today));
          void prefetchApi(...queries.workouts());
        }
        if (preferences.nutritionEnabled) {
          void prefetchApi(...queries.nutrition(today));
          void prefetchApi(...queries.weight);
        }
        // Overview and Analytics share their initial charts and collections.
        void prefetchApi(...queries.analytics(today));
        void prefetchApi(...queries.collections(today));
        break;
      case '/plans':
        void prefetchApi(...queries.goals(today, true));
        void prefetchApi(...queries.collections(today));
        break;
      case '/gym':
        void prefetchApi(...queries.gym(today));
        void prefetchApi(...queries.workouts());
        break;
      case '/nutrition':
        void prefetchApi(...queries.nutrition(today));
        void prefetchApi(...queries.weight);
        break;
      case '/analytics':
        void prefetchApi(...queries.analytics(today));
        void prefetchApi(...queries.collections(today));
        break;
    }
  }

  return <Link {...props} href={href} onPointerEnter={warmTab} onTouchStart={warmTab} onNavigate={warmTab} />;
}

/** Navigation tabs for the modules the user has switched on. */
function useTabs() {
  const { preferences } = usePreferences();
  return ALL_TABS.filter((tab) => !('module' in tab) || preferences[tab.module]);
}

/** Shared by the top bar and the page canvas so their edges line up at every width. */
const CONTAINER = 'mx-auto w-full max-w-[1440px] px-4 sm:px-6 lg:px-10 xl:px-12';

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
        <main className={cn(CONTAINER, 'pb-[calc(6rem+env(safe-area-inset-bottom))] pt-4 md:pb-[calc(5rem+env(safe-area-inset-bottom))] md:pt-8')}>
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
  const tabs = useTabs();

  return (
    <header className="sticky top-0 z-40 border-b border-line bg-canvas/90 pt-[env(safe-area-inset-top)] backdrop-blur-md supports-[backdrop-filter]:bg-canvas/80">
      <div className={cn(CONTAINER, 'flex h-16 items-center justify-between gap-4')}>
        <Wordmark className="shrink-0 md:hidden lg:inline-flex" />
        {/* Five tabs need the room on tablets: logo only between md and lg. */}
        <Link href="/" aria-label="Progress Graph home" className="hidden shrink-0 rounded-lg md:inline-flex lg:hidden">
          <LogoMark />
        </Link>

        <nav aria-label="Primary" className="absolute left-1/2 hidden -translate-x-1/2 items-center gap-1 md:flex">
          {tabs.map(({ href, label }) => {
            const active = isActive(pathname, href);
            return (
              <TabLink
                key={href}
                href={href}
                aria-current={active ? 'page' : undefined}
                className={cn(
                  'relative flex h-16 items-center px-3 text-[15px] font-semibold lg:px-4 transition-colors',
                  active ? 'text-ink' : 'text-ink-2 hover:text-ink',
                )}
              >
                {label}
                <span
                  aria-hidden
                  className={cn(
                    'absolute inset-x-3 bottom-0 h-0.5 lg:inset-x-4 rounded-full bg-nav transition-opacity',
                    active ? 'opacity-100' : 'opacity-0',
                  )}
                />
              </TabLink>
            );
          })}
        </nav>

        <div className="flex items-center gap-1">
          <Link
            href="/assistant"
            aria-label="Assistant"
            title="Assistant"
            aria-current={isActive(pathname, '/assistant') ? 'page' : undefined}
            className={cn(
              'inline-flex size-10 shrink-0 items-center justify-center rounded-full text-ink transition-[background-color,transform] duration-150 hover:bg-subtle active:scale-[0.94]',
              isActive(pathname, '/assistant') && 'bg-subtle',
            )}
          >
            <MessageCircle className="size-5" aria-hidden />
          </Link>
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
  const tabs = useTabs();
  return (
    <nav
      aria-label="Primary"
      className="fixed inset-x-0 bottom-0 z-40 border-t border-line bg-canvas pb-[env(safe-area-inset-bottom)] md:hidden"
    >
      <ul className="grid h-16" style={{ gridTemplateColumns: `repeat(${tabs.length}, minmax(0, 1fr))` }}>
        {tabs.map(({ href, label, icon: Icon }) => {
          const active = isActive(pathname, href);
          return (
            <li key={href}>
              <TabLink
                href={href}
                aria-current={active ? 'page' : undefined}
                className={cn(
                  'flex h-full flex-col items-center justify-center gap-1 text-[11px] font-semibold transition-[color,scale] duration-150 motion-safe:active:scale-[0.97]',
                  active ? 'text-nav' : 'text-ink-2',
                )}
              >
                <Icon className="size-[22px]" strokeWidth={active ? 2.4 : 1.8} aria-hidden />
                {label}
              </TabLink>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}

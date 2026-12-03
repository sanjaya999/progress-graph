'use client';

import { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import type { ReactNode } from 'react';
import { api } from '@/lib/api-client';
import type { ReminderRecord } from '@/lib/api-client';
import { isReminderDue, localTodayKey } from '@/lib/format';
import { useApi } from '@/lib/use-api';

type Permission = NotificationPermission | 'unsupported';

interface RemindersContextValue {
  reminders: ReminderRecord[];
  isLoading: boolean;
  due: ReminderRecord[];
  now: Date;
  permission: Permission;
  drawerOpen: boolean;
  openDrawer: () => void;
  closeDrawer: () => void;
  requestPermission: () => Promise<Permission>;
  dismiss: (reminder: ReminderRecord) => Promise<void>;
  reload: () => Promise<unknown>;
  mutate: (updater: (current: { reminders: ReminderRecord[] } | undefined) => { reminders: ReminderRecord[] } | undefined) => () => void;
}

const RemindersContext = createContext<RemindersContextValue | null>(null);
const NOTIFIED_KEY = 'pg-notified';

function readNotified(today: string): string[] {
  try {
    const stored = JSON.parse(localStorage.getItem(NOTIFIED_KEY) ?? '{}') as { date?: string; ids?: string[] };
    return stored.date === today && Array.isArray(stored.ids) ? stored.ids : [];
  } catch {
    return [];
  }
}

function writeNotified(today: string, ids: string[]) {
  try {
    localStorage.setItem(NOTIFIED_KEY, JSON.stringify({ date: today, ids }));
  } catch {
    // Non-critical: worst case a notification repeats after reload.
  }
}

export function RemindersProvider({ children }: { children: ReactNode }) {
  const { data, isLoading, reload, mutate } = useApi('reminders', api.reminders.list);
  const reminders = useMemo(() => data?.reminders ?? [], [data]);
  const [now, setNow] = useState(() => new Date());
  const [permission, setPermission] = useState<Permission>('default');
  const [drawerOpen, setDrawerOpen] = useState(false);

  useEffect(() => {
    setPermission(typeof Notification === 'undefined' ? 'unsupported' : Notification.permission);
    // Minute ticker aligned to the top of each minute.
    let interval: number | undefined;
    const align = window.setTimeout(() => {
      setNow(new Date());
      interval = window.setInterval(() => setNow(new Date()), 60_000);
    }, 60_000 - (Date.now() % 60_000) + 50);
    const onVisible = () => {
      if (document.visibilityState === 'visible') setNow(new Date());
    };
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      window.clearTimeout(align);
      if (interval) window.clearInterval(interval);
      document.removeEventListener('visibilitychange', onVisible);
    };
  }, []);

  const due = useMemo(() => reminders.filter((reminder) => isReminderDue(reminder, now)), [reminders, now]);

  // Fire a browser notification once per reminder per day when it becomes due.
  useEffect(() => {
    if (permission !== 'granted' || due.length === 0) return;
    const today = localTodayKey(now);
    const notified = readNotified(today);
    const fresh = due.filter((reminder) => !notified.includes(reminder.id));
    if (fresh.length === 0) return;
    for (const reminder of fresh) {
      try {
        const notification = new Notification(reminder.title, {
          body: reminder.message ?? 'Tap to open Progress Graph',
          tag: `pg-reminder-${reminder.id}-${today}`,
        });
        notification.onclick = () => {
          window.focus();
          setDrawerOpen(true);
          notification.close();
        };
      } catch {
        // Some platforms (e.g. Android Chrome) only allow notifications from a service worker.
      }
    }
    writeNotified(today, [...notified, ...fresh.map((reminder) => reminder.id)]);
  }, [due, now, permission]);

  const requestPermission = useCallback(async (): Promise<Permission> => {
    if (typeof Notification === 'undefined') {
      setPermission('unsupported');
      return 'unsupported';
    }
    const result = await Notification.requestPermission();
    setPermission(result);
    return result;
  }, []);

  const dismiss = useCallback(async (reminder: ReminderRecord) => {
    const today = localTodayKey();
    const rollback = mutate((current) => current && {
      reminders: current.reminders.map((item) => (item.id === reminder.id ? { ...item, lastDismissedDate: today } : item)),
    });
    try {
      await api.reminders.update(reminder.id, { lastDismissedDate: today });
    } catch (error) {
      rollback();
      throw error;
    }
  }, [mutate]);

  const value = useMemo<RemindersContextValue>(() => ({
    reminders,
    isLoading,
    due,
    now,
    permission,
    drawerOpen,
    openDrawer: () => setDrawerOpen(true),
    closeDrawer: () => setDrawerOpen(false),
    requestPermission,
    dismiss,
    reload,
    mutate,
  }), [reminders, isLoading, due, now, permission, drawerOpen, requestPermission, dismiss, reload, mutate]);

  return <RemindersContext.Provider value={value}>{children}</RemindersContext.Provider>;
}

export function useReminders() {
  const context = useContext(RemindersContext);
  if (!context) throw new Error('useReminders must be used inside RemindersProvider');
  return context;
}

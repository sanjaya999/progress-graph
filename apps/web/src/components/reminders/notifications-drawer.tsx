'use client';

import { BellOff, BellRing, Check } from 'lucide-react';
import Link from 'next/link';
import { useReminders } from '@/components/providers/reminders-provider';
import { useToast } from '@/components/providers/toast-provider';
import { Button, buttonClass } from '@/components/ui/button';
import { EmptyState } from '@/components/ui/controls';
import { Sheet } from '@/components/ui/sheet';
import { errorMessage } from '@/lib/api-client';
import type { ReminderRecord } from '@/lib/api-client';
import { formatTimeOfDay, isScheduledOn, localTodayKey, minutesOf } from '@/lib/format';
import { ChannelIcon } from './channel';

export function NotificationsDrawer() {
  const { reminders, due, now, drawerOpen, closeDrawer, dismiss, permission, requestPermission } = useReminders();
  const toast = useToast();
  const today = localTodayKey(now);
  const nowMinutes = now.getHours() * 60 + now.getMinutes();
  const todays = reminders.filter((reminder) => reminder.enabled && isScheduledOn(reminder, now));
  const upcoming = todays.filter((reminder) => minutesOf(reminder.timeOfDay) > nowMinutes);
  const handled = todays.filter((reminder) => reminder.lastDismissedDate === today);

  async function onDismiss(reminder: ReminderRecord) {
    try {
      await dismiss(reminder);
    } catch (error) {
      toast(errorMessage(error), { tone: 'error' });
    }
  }

  return (
    <Sheet
      open={drawerOpen}
      onClose={closeDrawer}
      title="Notifications"
      description={due.length ? `${due.length} reminder${due.length === 1 ? '' : 's'} due today` : 'You are all caught up'}
      size="sm"
      footer={
        <Link href="/profile#reminders" onClick={closeDrawer} className={buttonClass('secondary', 'md', 'w-full')}>
          Manage reminders
        </Link>
      }
    >
      {permission === 'default' ? (
        <div className="mb-5 flex items-start gap-3 rounded-2xl bg-subtle p-4">
          <BellRing className="mt-0.5 size-5 shrink-0" aria-hidden />
          <div className="flex-1">
            <p className="text-sm font-semibold">Get a ping when it’s time</p>
            <p className="mt-0.5 text-[13px] text-ink-2">Allow browser notifications while Progress Graph is open.</p>
            <Button size="sm" className="mt-3" onClick={() => void requestPermission()}>Enable notifications</Button>
          </div>
        </div>
      ) : null}

      {due.length === 0 && upcoming.length === 0 && handled.length === 0 ? (
        <EmptyState
          icon={<BellOff className="size-5" aria-hidden />}
          title="No reminders today"
          body="Schedule nudges for check-ins, meals, water or your morning weigh-in."
        />
      ) : null}

      {due.length > 0 ? (
        <section aria-label="Due now">
          <h3 className="mb-1 text-xs font-semibold uppercase tracking-[0.08em] text-ink-2">Due now</h3>
          <ul className="divide-y divide-line">
            {due.map((reminder) => (
              <li key={reminder.id} className="flex items-center gap-3 py-3.5">
                <span className="relative flex size-10 shrink-0 items-center justify-center rounded-full bg-subtle">
                  <ChannelIcon channel={reminder.channel} />
                  <span className="absolute right-0 top-0 size-2.5 rounded-full bg-accent ring-2 ring-surface" aria-hidden />
                </span>
                <div className="min-w-0 flex-1">
                  <p className="truncate text-[15px] font-semibold">{reminder.title}</p>
                  <p className="num truncate text-[13px] text-ink-2">
                    {formatTimeOfDay(reminder.timeOfDay)}{reminder.message ? ` · ${reminder.message}` : ''}
                  </p>
                </div>
                <Button size="sm" variant="subtle" onClick={() => void onDismiss(reminder)}>Dismiss</Button>
              </li>
            ))}
          </ul>
        </section>
      ) : null}

      {upcoming.length > 0 ? (
        <section aria-label="Later today" className="mt-6 first:mt-0">
          <h3 className="mb-1 text-xs font-semibold uppercase tracking-[0.08em] text-ink-2">Later today</h3>
          <ul className="divide-y divide-line">
            {upcoming.map((reminder) => (
              <li key={reminder.id} className="flex items-center gap-3 py-3.5">
                <span className="flex size-10 shrink-0 items-center justify-center rounded-full bg-subtle text-ink-2">
                  <ChannelIcon channel={reminder.channel} />
                </span>
                <p className="min-w-0 flex-1 truncate text-[15px] font-medium">{reminder.title}</p>
                <span className="num text-[13px] font-semibold text-ink-2">{formatTimeOfDay(reminder.timeOfDay)}</span>
              </li>
            ))}
          </ul>
        </section>
      ) : null}

      {handled.length > 0 ? (
        <section aria-label="Dismissed" className="mt-6 first:mt-0">
          <h3 className="mb-1 text-xs font-semibold uppercase tracking-[0.08em] text-ink-2">Dismissed</h3>
          <ul className="divide-y divide-line">
            {handled.map((reminder) => (
              <li key={reminder.id} className="flex items-center gap-3 py-3 text-ink-2">
                <Check className="size-4 text-done" aria-hidden />
                <p className="min-w-0 flex-1 truncate text-sm">{reminder.title}</p>
                <span className="num text-[13px]">{formatTimeOfDay(reminder.timeOfDay)}</span>
              </li>
            ))}
          </ul>
        </section>
      ) : null}
    </Sheet>
  );
}

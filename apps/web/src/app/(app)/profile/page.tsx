'use client';

import type { WeightUnit } from '@progress-graph/core';
import { ArrowUpRight, Bell, BellRing, ChevronRight, Download, Dumbbell, LogOut, Monitor, Moon, Plus, Scale, Smartphone, Sun, Trash2, Utensils } from 'lucide-react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useEffect, useState } from 'react';
import type { ReactNode } from 'react';
import { useGoals } from '@/components/goals/use-goals';
import { useAuth } from '@/components/providers/auth-provider';
import { usePreferences } from '@/components/providers/preferences-provider';
import { useReminders } from '@/components/providers/reminders-provider';
import { useTheme } from '@/components/providers/theme-provider';
import type { ThemePreference } from '@/components/providers/theme-provider';
import { useToast } from '@/components/providers/toast-provider';
import { AssistantSettingsSection } from '@/components/assistant/assistant-settings';
import { ChannelIcon, CHANNEL_LABEL } from '@/components/reminders/channel';
import { ReminderEditor } from '@/components/reminders/reminder-editor';
import { Button, IconButton } from '@/components/ui/button';
import { ConfirmDialog } from '@/components/ui/confirm';
import { Badge, EmptyState, SectionHeader, Segmented, Skeleton, Switch } from '@/components/ui/controls';
import { api, errorMessage } from '@/lib/api-client';
import type { ReminderRecord } from '@/lib/api-client';
import { formatDays, formatTimeOfDay, initials, isReminderDue } from '@/lib/format';
import { useToday } from '@/lib/use-today';

function Stat({ label, value, hint }: { label: string; value: ReactNode; hint?: string }) {
  return (
    <div className="min-w-0 py-5 pl-6 first:pl-0">
      <p className="text-[13px] font-medium text-ink-2">{label}</p>
      <div className="num mt-1.5 text-[30px] font-bold leading-none tracking-[-0.03em]">{value}</div>
      {hint ? <p className="num mt-1.5 truncate text-[13px] text-ink-2">{hint}</p> : null}
    </div>
  );
}

export default function ProfilePage() {
  const router = useRouter();
  const toast = useToast();
  const today = useToday();
  const { user, logout } = useAuth();
  const { preference, setPreference } = useTheme();
  const { preferences, updatePreferences, isLoading: preferencesLoading } = usePreferences();
  const { reminders, isLoading, mutate, permission, requestPermission, openDrawer, due, now } = useReminders();
  const { goals, isLoading: goalsLoading } = useGoals(today, true);
  const [editing, setEditing] = useState<ReminderRecord | null>(null);
  const [editorOpen, setEditorOpen] = useState(false);
  const [deleting, setDeleting] = useState<ReminderRecord | null>(null);
  const [signingOut, setSigningOut] = useState(false);

  useEffect(() => {
    // Content renders after the auth check, so the browser's own hash scroll misses it.
    const target = window.location.hash.slice(1);
    if (target === 'reminders' || target === 'assistant') {
      document.getElementById(target)?.scrollIntoView({ block: 'start' });
    }
  }, []);

  const activeGoals = goals.filter((goal) => !goal.archivedAt);
  const enabledReminders = reminders.filter((reminder) => reminder.enabled);
  const memberSince = user?.createdAt
    ? new Date(user.createdAt).toLocaleDateString('en-US', { month: 'long', year: 'numeric' })
    : null;

  async function toggle(reminder: ReminderRecord, enabled: boolean) {
    const rollback = mutate((current) => current && {
      reminders: current.reminders.map((item) => (item.id === reminder.id ? { ...item, enabled } : item)),
    });
    try {
      await api.reminders.update(reminder.id, { enabled });
    } catch (error) {
      rollback();
      toast(errorMessage(error), { tone: 'error' });
    }
  }

  async function remove(reminder: ReminderRecord) {
    try {
      await api.reminders.remove(reminder.id);
      mutate((current) => current && { reminders: current.reminders.filter((item) => item.id !== reminder.id) });
      toast('Reminder deleted');
    } catch (error) {
      toast(errorMessage(error), { tone: 'error' });
      throw error;
    }
  }

  async function enableNotifications() {
    const result = await requestPermission();
    if (result === 'granted') toast('Browser notifications enabled', { tone: 'success' });
    else if (result === 'denied') toast('Notifications are blocked. Allow them in your browser’s site settings.', { tone: 'error' });
    else if (result === 'unsupported') toast('This browser does not support notifications.', { tone: 'error' });
  }

  async function signOut() {
    setSigningOut(true);
    try {
      await logout();
      router.replace('/login');
    } finally {
      setSigningOut(false);
    }
  }

  return (
    <div className="flex flex-col gap-10 lg:grid lg:grid-cols-[280px_minmax(0,1fr)] lg:items-start lg:gap-x-16 xl:grid-cols-[320px_minmax(0,1fr)] xl:gap-x-24">
      <header className="flex items-center justify-between lg:col-span-2">
        <h1 className="text-[32px] font-bold leading-tight tracking-[-0.03em] md:text-[36px]">Profile</h1>
        <IconButton label="Open notifications" size="lg" tone="subtle" onClick={openDrawer}>
          <Bell className="size-5" aria-hidden />
          {due.length ? <span className="absolute right-2 top-2 size-2.5 rounded-full bg-accent ring-2 ring-subtle" aria-hidden /> : null}
        </IconButton>
      </header>

      <aside className="flex flex-col gap-8 lg:sticky lg:top-24">
        <section aria-label="Account" className="flex flex-col items-center text-center lg:items-start lg:text-left">
          <div className="flex size-24 items-center justify-center rounded-full bg-primary text-[40px] font-bold text-primary-ink" aria-hidden>
            {user ? initials(user.name, user.email) : ''}
          </div>
          <p className="mt-5 max-w-full break-words text-[28px] font-bold leading-tight tracking-[-0.025em]">{user?.name}</p>
          <p className="mt-1 max-w-full truncate text-[15px] text-ink-2">{user?.email}</p>
          {memberSince ? <p className="mt-0.5 text-[13px] text-ink-2">Member since {memberSince}</p> : null}
        </section>

        <div className="grid grid-cols-2 divide-x divide-line border-y border-line">
          <Stat
            label="Total goals"
            value={goalsLoading ? <Skeleton className="h-[30px] w-12" /> : activeGoals.length}
            hint={goalsLoading ? undefined : `${goals.length - activeGoals.length} archived`}
          />
          <Stat
            label="Reminders"
            value={isLoading ? <Skeleton className="h-[30px] w-12" /> : enabledReminders.length}
            hint={isLoading ? undefined : `${reminders.length - enabledReminders.length} paused`}
          />
        </div>
      </aside>

      <div className="flex min-w-0 flex-col gap-10">
        <section id="reminders" aria-labelledby="reminders-heading" className="scroll-mt-24">
          <SectionHeader
            title={<span id="reminders-heading">Reminders</span>}
            subtitle="Nudges for check-ins, meals, water and weigh-ins."
            action={
              <Button size="sm" icon={<Plus className="size-4" aria-hidden />} onClick={() => { setEditing(null); setEditorOpen(true); }}>
                Add
              </Button>
            }
          />

          <div className="mt-4 flex items-center gap-4 border-y border-line py-4">
            <BellRing className="size-5 shrink-0" aria-hidden />
            <div className="min-w-0 flex-1">
              <p className="text-[15px] font-semibold">Browser notifications</p>
              <p className="text-[13px] text-ink-2">
                {permission === 'granted' ? 'On. Reminders pop up while Progress Graph is open.'
                  : permission === 'denied' ? 'Blocked in your browser’s site settings.'
                  : permission === 'unsupported' ? 'Not supported in this browser. The bell still works.'
                  : 'Off. Reminders still appear in the bell.'}
              </p>
            </div>
            {permission === 'granted' ? <Badge tone="done">On</Badge>
              : permission === 'default' ? <Button size="sm" variant="secondary" onClick={() => void enableNotifications()}>Enable</Button>
              : <Badge>{permission === 'denied' ? 'Blocked' : 'N/A'}</Badge>}
          </div>

          {isLoading ? (
            <div className="flex flex-col gap-3 pt-4">{[0, 1].map((index) => <Skeleton key={index} className="h-14" />)}</div>
          ) : reminders.length === 0 ? (
            <EmptyState
              icon={<Bell className="size-5" aria-hidden />}
              title="No reminders yet"
              body="A 9 PM check-in reminder is the single best habit for an honest graph."
              action={<Button onClick={() => { setEditing(null); setEditorOpen(true); }} icon={<Plus className="size-4" aria-hidden />}>Add a reminder</Button>}
            />
          ) : (
            <ul className="divide-y divide-line border-b border-line">
              {reminders.map((reminder) => {
                const isDue = isReminderDue(reminder, now);
                return (
                  <li key={reminder.id} className="flex items-center gap-3 py-3.5">
                    <button
                      type="button"
                      onClick={() => { setEditing(reminder); setEditorOpen(true); }}
                      className="-mx-2 flex min-w-0 flex-1 items-center gap-3 rounded-xl px-2 py-1 text-left transition-colors hover:bg-hover"
                    >
                      <span className="relative flex size-10 shrink-0 items-center justify-center rounded-full bg-subtle">
                        <ChannelIcon channel={reminder.channel} />
                        {isDue ? <span className="absolute right-0 top-0 size-2.5 rounded-full bg-accent ring-2 ring-canvas" aria-label="Due now" /> : null}
                      </span>
                      <span className="min-w-0 flex-1">
                        <span className={`block truncate text-[15px] font-semibold ${reminder.enabled ? '' : 'text-ink-2'}`}>{reminder.title}</span>
                        <span className="num block truncate text-[13px] text-ink-2">
                          {formatTimeOfDay(reminder.timeOfDay)} · {formatDays(reminder.daysOfWeek)} · {CHANNEL_LABEL[reminder.channel]}
                        </span>
                      </span>
                    </button>
                    <Switch checked={reminder.enabled} onChange={(enabled) => void toggle(reminder, enabled)} label={`${reminder.title} enabled`} />
                    <IconButton label={`Delete ${reminder.title}`} size="sm" onClick={() => setDeleting(reminder)} className="text-ink-2 hover:text-miss">
                      <Trash2 className="size-4" aria-hidden />
                    </IconButton>
                  </li>
                );
              })}
            </ul>
          )}
        </section>

        <section aria-labelledby="modules-heading">
          <SectionHeader
            title={<span id="modules-heading">Modules & units</span>}
            subtitle="Turn trackers off to hide them everywhere. Your data is kept."
          />
          <ul className="mt-4 divide-y divide-line border-y border-line">
            <li className="flex items-center gap-4 py-4">
              <span className="flex size-10 shrink-0 items-center justify-center rounded-full bg-subtle"><Dumbbell className="size-[18px]" aria-hidden /></span>
              <div className="min-w-0 flex-1">
                <p className="text-[15px] font-semibold">Gym tracker</p>
                <p className="text-[13px] text-ink-2">Workouts, set-by-set logging and strength graphs.</p>
              </div>
              <Switch
                checked={preferences.gymEnabled}
                disabled={preferencesLoading}
                onChange={(gymEnabled) => void updatePreferences({ gymEnabled })}
                label="Gym tracker"
              />
            </li>
            <li className="flex items-center gap-4 py-4">
              <span className="flex size-10 shrink-0 items-center justify-center rounded-full bg-subtle"><Utensils className="size-[18px]" aria-hidden /></span>
              <div className="min-w-0 flex-1">
                <p className="text-[15px] font-semibold">Nutrition tracker</p>
                <p className="text-[13px] text-ink-2">Food, water and body weight, plus their charts.</p>
              </div>
              <Switch
                checked={preferences.nutritionEnabled}
                disabled={preferencesLoading}
                onChange={(nutritionEnabled) => void updatePreferences({ nutritionEnabled })}
                label="Nutrition tracker"
              />
            </li>
            <li className="flex flex-wrap items-center gap-4 py-4">
              <span className="flex size-10 shrink-0 items-center justify-center rounded-full bg-subtle"><Scale className="size-[18px]" aria-hidden /></span>
              <div className="min-w-0 flex-1">
                <p className="text-[15px] font-semibold">Lifting weight unit</p>
                <p className="text-[13px] text-ink-2">Converts every set, PR and chart. Stored in kg.</p>
              </div>
              <Segmented<WeightUnit>
                label="Weight unit"
                value={preferences.weightUnit}
                onChange={(weightUnit) => void updatePreferences({ weightUnit })}
                options={[{ value: 'kg', label: 'kg' }, { value: 'lb', label: 'lb' }]}
              />
            </li>
          </ul>
        </section>

        <AssistantSettingsSection />

        <section aria-labelledby="appearance-heading">
          <SectionHeader title={<span id="appearance-heading">Appearance</span>} />
          <div className="mt-4 flex flex-wrap items-center justify-between gap-4 border-y border-line py-4">
            <div>
              <p className="text-[15px] font-semibold">Theme</p>
              <p className="text-[13px] text-ink-2">Saved on this device.</p>
            </div>
            <Segmented<ThemePreference>
              label="Theme"
              value={preference}
              onChange={setPreference}
              options={[
                { value: 'light', label: <span className="flex items-center gap-1.5"><Sun className="size-3.5" aria-hidden />Light</span> },
                { value: 'dark', label: <span className="flex items-center gap-1.5"><Moon className="size-3.5" aria-hidden />Dark</span> },
                { value: 'system', label: <span className="flex items-center gap-1.5"><Monitor className="size-3.5" aria-hidden />System</span> },
              ]}
            />
          </div>
        </section>

        <section aria-labelledby="mobile-heading">
          <SectionHeader title={<span id="mobile-heading">Mobile apps</span>} />
          <div className="mt-4 divide-y divide-line border-y border-line">
            <Link href="/ios" className="flex items-center gap-4 py-4 transition-colors hover:bg-hover">
              <span className="flex size-10 shrink-0 items-center justify-center rounded-full bg-subtle"><Smartphone className="size-[18px]" aria-hidden /></span>
              <span className="min-w-0 flex-1">
                <span className="block text-[15px] font-semibold">Install on iOS</span>
                <span className="block text-[13px] text-ink-2">Add to your iPhone Home Screen in 30 seconds.</span>
              </span>
              <ChevronRight className="size-5 text-ink-2" aria-hidden />
            </Link>
            <a
              href="https://github.com/sanjaya999/progress-graph/releases/latest"
              target="_blank"
              rel="noopener noreferrer"
              className="flex items-center gap-4 py-4 transition-colors hover:bg-hover"
            >
              <span className="flex size-10 shrink-0 items-center justify-center rounded-full bg-subtle"><Download className="size-[18px]" aria-hidden /></span>
              <span className="min-w-0 flex-1">
                <span className="block text-[15px] font-semibold">Download Android APK</span>
                <span className="block text-[13px] text-ink-2">Latest release, with Home Screen widgets.</span>
              </span>
              <ArrowUpRight className="size-5 text-ink-2" aria-hidden />
            </a>
          </div>
        </section>

        <section aria-label="Session">
          <button
            type="button"
            onClick={() => void signOut()}
            disabled={signingOut}
            className="flex w-full items-center gap-4 border-y border-line py-4 text-left transition-colors hover:bg-hover disabled:opacity-50"
          >
            <LogOut className="size-5" aria-hidden />
            <span className="flex-1 text-[15px] font-semibold">{signingOut ? 'Signing out…' : 'Sign out'}</span>
            <ChevronRight className="size-5 text-ink-2" aria-hidden />
          </button>
        </section>
      </div>

      <ReminderEditor open={editorOpen} onClose={() => setEditorOpen(false)} reminder={editing} goals={goals} />
      <ConfirmDialog
        open={Boolean(deleting)}
        onClose={() => setDeleting(null)}
        title="Delete reminder?"
        body={<>“{deleting?.title}” will stop notifying you.</>}
        onConfirm={() => (deleting ? remove(deleting) : undefined)}
      />
    </div>
  );
}

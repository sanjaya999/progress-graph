'use client';

import type { ReminderChannel } from '@progress-graph/core';
import { useEffect, useId, useState } from 'react';
import type { FormEvent } from 'react';
import { useToast } from '@/components/providers/toast-provider';
import { Button } from '@/components/ui/button';
import { Field, Input, PillGroup, Select } from '@/components/ui/controls';
import { Sheet } from '@/components/ui/sheet';
import { api, errorMessage } from '@/lib/api-client';
import type { GoalRecord, ReminderRecord } from '@/lib/api-client';
import { invalidate } from '@/lib/use-api';
import { CHANNEL_DEFAULTS, CHANNEL_LABEL } from './channel';
import { ScheduleFields } from './schedule-fields';

const CHANNELS: ReminderChannel[] = ['checkin', 'goal', 'nutrition', 'water', 'weight'];

export function ReminderEditor({
  open, onClose, reminder, goals,
}: {
  open: boolean;
  onClose: () => void;
  reminder?: ReminderRecord | null;
  goals: GoalRecord[];
}) {
  const toast = useToast();
  const formId = useId();
  const [channel, setChannel] = useState<ReminderChannel>('checkin');
  const [goalId, setGoalId] = useState('');
  const [title, setTitle] = useState('');
  const [message, setMessage] = useState('');
  const [time, setTime] = useState('21:00');
  const [days, setDays] = useState<number[]>([]);
  const [titleTouched, setTitleTouched] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!open) return;
    const initialChannel = reminder?.channel ?? 'checkin';
    setChannel(initialChannel);
    setGoalId(reminder?.goalId ?? '');
    setTitle(reminder?.title ?? CHANNEL_DEFAULTS[initialChannel].title);
    setMessage(reminder?.message ?? '');
    setTime(reminder?.timeOfDay ?? CHANNEL_DEFAULTS[initialChannel].time);
    setDays(reminder?.daysOfWeek ?? []);
    setTitleTouched(Boolean(reminder));
    setError(null);
  }, [open, reminder]);

  function changeChannel(next: ReminderChannel) {
    setChannel(next);
    if (!titleTouched) {
      setTitle(next === 'goal' && goalId ? goals.find((goal) => goal.id === goalId)?.title ?? CHANNEL_DEFAULTS.goal.title : CHANNEL_DEFAULTS[next].title);
      if (!reminder) setTime(CHANNEL_DEFAULTS[next].time);
    }
  }

  function changeGoal(id: string) {
    setGoalId(id);
    if (!titleTouched) setTitle(goals.find((goal) => goal.id === id)?.title ?? CHANNEL_DEFAULTS.goal.title);
  }

  async function onSubmit(event: FormEvent) {
    event.preventDefault();
    if (!title.trim()) return setError('Give the reminder a title');
    if (channel === 'goal' && !goalId) return setError('Choose which goal to remind you about');
    if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(time)) return setError('Choose a time');
    setError(null);
    setSaving(true);
    const input = {
      channel,
      goalId: channel === 'goal' ? goalId : null,
      title: title.trim(),
      message: message.trim() || null,
      timeOfDay: time,
      daysOfWeek: days,
    };
    try {
      if (reminder) await api.reminders.update(reminder.id, input);
      else await api.reminders.create({ ...input, enabled: true });
      await invalidate('reminders');
      toast(reminder ? 'Reminder updated' : 'Reminder scheduled', { tone: 'success' });
      onClose();
    } catch (cause) {
      toast(errorMessage(cause), { tone: 'error' });
    } finally {
      setSaving(false);
    }
  }

  return (
    <Sheet
      open={open}
      onClose={onClose}
      title={reminder ? 'Edit reminder' : 'New reminder'}
      footer={
        <div className="flex gap-3">
          <Button variant="secondary" className="flex-1" onClick={onClose}>Cancel</Button>
          <Button type="submit" form={formId} className="flex-1" loading={saving}>{reminder ? 'Save' : 'Schedule'}</Button>
        </div>
      }
    >
      <form id={formId} noValidate onSubmit={onSubmit} className="flex flex-col gap-6">
        <div className="flex flex-col gap-1.5">
          <span className="text-[13px] font-semibold">Remind me about</span>
          <PillGroup<ReminderChannel>
            label="Reminder type"
            size="sm"
            className="flex-wrap"
            value={channel}
            onChange={changeChannel}
            options={CHANNELS.map((value) => ({ value, label: CHANNEL_LABEL[value] }))}
          />
        </div>
        {channel === 'goal' ? (
          <Field label="Goal" htmlFor={`${formId}-goal`}>
            <Select id={`${formId}-goal`} value={goalId} onChange={(event) => changeGoal(event.target.value)}>
              <option value="">Choose a goal…</option>
              {goals.filter((goal) => !goal.archivedAt).map((goal) => (
                <option key={goal.id} value={goal.id}>{goal.title}</option>
              ))}
            </Select>
          </Field>
        ) : null}
        <Field label="Title" htmlFor={`${formId}-title`}>
          <Input
            id={`${formId}-title`}
            value={title}
            maxLength={120}
            onChange={(event) => {
              setTitle(event.target.value);
              setTitleTouched(true);
            }}
          />
        </Field>
        <Field label="Message" htmlFor={`${formId}-message`} hint="Optional. Shown in the notification.">
          <Input id={`${formId}-message`} value={message} maxLength={2000} placeholder="Two minutes is enough." onChange={(event) => setMessage(event.target.value)} />
        </Field>
        <ScheduleFields time={time} onTimeChange={setTime} days={days} onDaysChange={setDays} />
        {error ? <p role="alert" className="text-[13px] font-medium text-miss">{error}</p> : null}
      </form>
    </Sheet>
  );
}

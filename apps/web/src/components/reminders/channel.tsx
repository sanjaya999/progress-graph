import type { ReminderChannel } from '@progress-graph/core';
import { Droplet, ListChecks, Scale, Target, Utensils } from 'lucide-react';

export const CHANNEL_LABEL: Record<ReminderChannel, string> = {
  goal: 'Goal',
  checkin: 'Daily check-in',
  nutrition: 'Meal',
  water: 'Water',
  weight: 'Weigh-in',
};

export const CHANNEL_DEFAULTS: Record<ReminderChannel, { title: string; time: string }> = {
  goal: { title: 'Goal reminder', time: '09:00' },
  checkin: { title: 'Check in on today’s goals', time: '21:00' },
  nutrition: { title: 'Log your meal', time: '13:00' },
  water: { title: 'Drink a glass of water', time: '11:00' },
  weight: { title: 'Morning weigh-in', time: '07:30' },
};

export function ChannelIcon({ channel, className = 'size-[18px]' }: { channel: ReminderChannel; className?: string }) {
  const Icon = { goal: Target, checkin: ListChecks, nutrition: Utensils, water: Droplet, weight: Scale }[channel];
  return <Icon className={className} aria-hidden />;
}

/** Time-of-day and weekday inputs shared by goal and reminder editors. */
import { useState } from 'react';
import { Pressable, View } from 'react-native';

import { CalendarModal } from '../components/CalendarModal';
import { TimeWheelPicker } from '../components/TimeWheelPicker';
import { Button, Row, Segmented, T } from '../components/ui';
import { longDateLabel, todayKey } from '../lib/format';
import { haptics } from '../lib/haptics';
import { useTheme } from '../lib/theme';
import { CONTROL, RADIUS } from '../lib/tokens';

const DAY_INITIALS = ['S', 'M', 'T', 'W', 'T', 'F', 'S'];
const DAY_NAMES = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];

export function describeDays(days: number[]): string {
  const sorted = [...new Set(days)].sort();
  if (sorted.length === 0 || sorted.length === 7) return 'Every day';
  if (sorted.join() === '1,2,3,4,5') return 'Weekdays';
  if (sorted.join() === '0,6') return 'Weekends';
  return sorted.map((day) => DAY_NAMES[day].slice(0, 3)).join(', ');
}

/** "Every day", "Weekdays", or a one-off's "Once · Thu, Dec 24". */
export function describeSchedule(reminder: { daysOfWeek: number[]; dateKey?: string | null }): string {
  return reminder.dateKey ? `Once · ${longDateLabel(reminder.dateKey, todayKey())}` : describeDays(reminder.daysOfWeek);
}

const MODES = [
  { value: 'repeat', label: 'Repeat' },
  { value: 'once', label: 'Once' },
] as const;

export function ScheduleFields({
  time,
  onTimeChange,
  days,
  onDaysChange,
  once,
}: {
  time: string;
  onTimeChange: (time: string) => void;
  days: number[];
  onDaysChange: (days: number[]) => void;
  /** Offers Repeat / Once. A `dateKey` of null repeats on the weekdays. */
  once?: { dateKey: string | null; onDateKeyChange: (dateKey: string | null) => void };
}) {
  const { colors, surfaces } = useTheme();
  const [picking, setPicking] = useState(false);
  const today = todayKey();
  const onceDate = once?.dateKey ?? null;
  return (
    <View style={{ gap: 12 }}>
      {once ? (
        <Segmented
          options={MODES}
          value={onceDate ? 'once' : 'repeat'}
          onChange={(mode) => {
            haptics.select();
            once.onDateKeyChange(mode === 'once' ? today : null);
          }}
        />
      ) : null}
      <View style={{ gap: 8 }}>
        <T variant="label">Time</T>
        <TimeWheelPicker value={time} onChange={onTimeChange} />
      </View>
      {once && onceDate ? (
        <View style={{ gap: 8 }}>
          <T variant="label">Date</T>
          <Button variant="secondary" label={longDateLabel(onceDate, today)} onPress={() => setPicking(true)} />
          {picking ? (
            <CalendarModal
              selected={onceDate < today ? today : onceDate}
              today={today}
              future
              onSelect={(dateKey) => once.onDateKeyChange(dateKey)}
              onClose={() => setPicking(false)}
            />
          ) : null}
        </View>
      ) : (
        <View style={{ gap: 8 }}>
          <T variant="label">{`Repeats: ${describeDays(days)}`}</T>
          <Row style={{ justifyContent: 'space-between' }}>
            {DAY_INITIALS.map((initial, day) => {
              const selected = days.includes(day);
              return (
                <Pressable
                  key={day}
                  accessibilityRole="checkbox"
                  accessibilityLabel={DAY_NAMES[day]}
                  accessibilityState={{ checked: selected }}
                  hitSlop={4}
                  onPress={() => {
                    haptics.select();
                    onDaysChange(selected ? days.filter((d) => d !== day) : [...days, day].sort());
                  }}
                  style={{
                    width: CONTROL.iconButton,
                    height: CONTROL.iconButton,
                    borderRadius: RADIUS.pill,
                    alignItems: 'center',
                    justifyContent: 'center',
                    backgroundColor: selected ? surfaces.primary : surfaces.sunken,
                  }}
                >
                  <T variant="strong" color={selected ? colors.onPrimary : colors.ink}>
                    {initial}
                  </T>
                </Pressable>
              );
            })}
          </Row>
        </View>
      )}
    </View>
  );
}

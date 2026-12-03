/** Time-of-day and weekday inputs shared by goal and reminder editors. */
import { Pressable, View } from 'react-native';

import { TimeWheelPicker } from '../components/TimeWheelPicker';
import { Row, T } from '../components/ui';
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

export function ScheduleFields({
  time,
  onTimeChange,
  days,
  onDaysChange,
}: {
  time: string;
  onTimeChange: (time: string) => void;
  days: number[];
  onDaysChange: (days: number[]) => void;
}) {
  const { colors, surfaces } = useTheme();
  return (
    <View style={{ gap: 12 }}>
      <View style={{ gap: 8 }}>
        <T variant="label">Time</T>
        <TimeWheelPicker value={time} onChange={onTimeChange} />
      </View>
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
    </View>
  );
}

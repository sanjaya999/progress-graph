/** Time-of-day and weekday inputs shared by goal and reminder editors. */
import { Pressable, View } from 'react-native';

import { Field, PillRow, Row, T } from '../components/ui';
import { haptics } from '../lib/haptics';
import { useTheme } from '../lib/theme';

const DAY_INITIALS = ['S', 'M', 'T', 'W', 'T', 'F', 'S'];
const DAY_NAMES = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];

const PRESETS = ['07:00', '12:00', '18:00', '21:00'].map((value) => ({ value, label: value }));

/** Turns typed digits into HH:MM. */
function formatTime(input: string): string {
  const typed = /^(\d{1,2}):(\d{0,2})$/.exec(input);
  if (typed) return typed[2].length === 2 ? `${typed[1].padStart(2, '0')}:${typed[2]}` : input;
  const digits = input.replace(/\D/g, '').slice(0, 4);
  return digits.length > 2 ? `${digits.slice(0, -2)}:${digits.slice(-2)}` : digits;
}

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
  const { colors } = useTheme();
  return (
    <View style={{ gap: 12 }}>
      <View>
        <Field
          label="Time (24-hour)"
          value={time}
          onChangeText={(value) => onTimeChange(formatTime(value))}
          keyboardType="number-pad"
          maxLength={5}
          placeholder="08:30"
        />
        <PillRow options={PRESETS} value={time} onChange={onTimeChange} inset={0} />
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
                  width: 40,
                  height: 40,
                  borderRadius: 20,
                  borderWidth: 1,
                  alignItems: 'center',
                  justifyContent: 'center',
                  borderColor: selected ? colors.primary : colors.strong,
                  backgroundColor: selected ? colors.primary : 'transparent',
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

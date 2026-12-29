import { addDays, goalDayLabel } from '@progress-graph/core';
import { CalendarDays } from 'lucide-react-native';
import { useState } from 'react';
import { View } from 'react-native';

import { CalendarModal } from '../components/CalendarModal';
import { Pill, Row, T } from '../components/ui';
import { SPACE } from '../lib/tokens';

/** The day of a one-day goal: Today, Tomorrow or a date from the calendar. */
export function DayField({ value, onChange, today }: { value: string; onChange: (dateKey: string) => void; today: string }) {
  const [picking, setPicking] = useState(false);
  const tomorrow = addDays(today, 1);
  const other = value !== today && value !== tomorrow;
  return (
    <View style={{ gap: SPACE.sm }}>
      <T variant="label">Day</T>
      <Row style={{ gap: SPACE.sm, flexWrap: 'wrap' }}>
        <Pill label="Today" selected={value === today} onPress={() => onChange(today)} />
        <Pill label="Tomorrow" selected={value === tomorrow} onPress={() => onChange(tomorrow)} />
        <Pill
          label={other ? goalDayLabel(value, today) : 'Pick date'}
          selected={other}
          onPress={() => setPicking(true)}
          leading={(color) => <CalendarDays size={16} color={color} />}
        />
      </Row>
      {picking ? (
        <CalendarModal
          selected={value < today ? today : value}
          today={today}
          future
          onSelect={onChange}
          onClose={() => setPicking(false)}
        />
      ) : null}
    </View>
  );
}

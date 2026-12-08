/** Month grid for jumping to any day, or (optionally) any Mon–Sun week, up to today, or from today on with `future`. */
import { addDays, getIsoWeekKey, parseDateKey } from '@progress-graph/core';
import { ChevronLeft, ChevronRight } from 'lucide-react-native';
import { useState } from 'react';
import { Modal, Pressable, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { longDate, weekLabel, weekStart } from '../lib/format';
import { haptics } from '../lib/haptics';
import { useTheme } from '../lib/theme';
import { HAIRLINE, RADIUS, SPACE } from '../lib/tokens';
import { Button, IconButton, Row, Segmented, T } from './ui';

export type CalendarMode = 'day' | 'week';

const MONTHS = [
  'January', 'February', 'March', 'April', 'May', 'June',
  'July', 'August', 'September', 'October', 'November', 'December',
];
const WEEKDAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
const MODES = [
  { value: 'day', label: 'Day' },
  { value: 'week', label: 'Week' },
] as const;

const monthStartOf = (dateKey: string) => `${dateKey.slice(0, 7)}-01`;

/** Mount to open. A day applies on tap; a week is highlighted first, then confirmed. */
export function CalendarModal({
  selected,
  today,
  allowWeek = false,
  initialMode = 'day',
  future = false,
  onSelect,
  onClose,
}: {
  selected: string;
  today: string;
  /** Shows the Day / Week picker. */
  allowWeek?: boolean;
  initialMode?: CalendarMode;
  /** Offers today and later instead of today and earlier. */
  future?: boolean;
  onSelect: (dateKey: string, mode: CalendarMode) => void;
  onClose: () => void;
}) {
  const { colors, surfaces, mode: theme } = useTheme();
  const insets = useSafeAreaInsets();
  const [mode, setMode] = useState<CalendarMode>(initialMode);
  const [picked, setPicked] = useState(selected);
  const [month, setMonth] = useState(() => monthStartOf(selected));

  const fill = theme === 'dark' ? '#FFFFFF' : '#111111';
  const onFill = theme === 'dark' ? '#000000' : '#FFFFFF';

  const first = parseDateKey(month);
  // Six Monday-first rows always, so the sheet keeps its height between months.
  const gridStart = weekStart(month);
  const weeks = Array.from({ length: 6 }, (_, week) =>
    Array.from({ length: 7 }, (_, day) => addDays(gridStart, week * 7 + day)),
  );
  const pickedWeek = getIsoWeekKey(picked);
  const atLatestMonth = !future && month >= monthStartOf(today);
  const atEarliestMonth = future && month <= monthStartOf(today);

  const showMonth = (next: string) => {
    haptics.select();
    setMonth(monthStartOf(next));
  };

  const apply = (dateKey: string) => {
    onSelect(dateKey, mode);
    onClose();
  };

  const tap = (dateKey: string) => {
    haptics.select();
    if (mode === 'day') apply(dateKey);
    else setPicked(dateKey);
  };

  return (
    <Modal visible transparent animationType="fade" statusBarTranslucent navigationBarTranslucent onRequestClose={onClose}>
      <View style={[styles.backdrop, { paddingBottom: insets.bottom + 12 }]}>
        <Pressable style={StyleSheet.absoluteFill} accessibilityLabel="Close calendar" onPress={onClose} />
        <View
          accessibilityViewIsModal
          style={[styles.sheet, { backgroundColor: surfaces.canvas, borderColor: colors.hairline }]}
        >
          <Row style={{ justifyContent: 'space-between' }}>
            <IconButton
              icon={ChevronLeft}
              label="Previous month"
              size={38}
              color={atEarliestMonth ? colors.strong : colors.ink}
              onPress={() => {
                if (!atEarliestMonth) showMonth(addDays(month, -1));
              }}
            />
            <T variant="heading" accessibilityRole="header" accessibilityLiveRegion="polite">
              {`${MONTHS[first.getMonth()]} ${first.getFullYear()}`}
            </T>
            <IconButton
              icon={ChevronRight}
              label="Next month"
              size={38}
              color={atLatestMonth ? colors.strong : colors.ink}
              onPress={() => {
                // 31 days from the 1st always lands in the following month.
                if (!atLatestMonth) showMonth(addDays(month, 31));
              }}
            />
          </Row>

          {allowWeek ? <Segmented options={MODES} value={mode} onChange={setMode} /> : null}

          <View>
            <Row>
              {WEEKDAYS.map((day) => (
                <T key={day} variant="caption" style={styles.weekday}>
                  {day}
                </T>
              ))}
            </Row>
            {weeks.map((days) => {
              const highlighted = mode === 'week' && getIsoWeekKey(days[0]) === pickedWeek;
              return (
                <Row key={days[0]} style={[styles.week, highlighted && { backgroundColor: surfaces.sunken }]}>
                  {days.map((dateKey) => {
                    const isSelected = dateKey === picked;
                    const unavailable = future ? dateKey < today : dateKey > today;
                    const outside = dateKey.slice(0, 7) !== month.slice(0, 7);
                    const ink = isSelected ? onFill : unavailable ? colors.strong : outside ? colors.ink3 : colors.ink;
                    return (
                      <Pressable
                        key={dateKey}
                        accessibilityRole="button"
                        accessibilityLabel={`${longDate(dateKey)}, ${dateKey.slice(0, 4)}${dateKey === today ? ', today' : ''}`}
                        accessibilityState={{ selected: isSelected || highlighted, disabled: unavailable }}
                        disabled={unavailable}
                        onPress={() => tap(dateKey)}
                        style={({ pressed }) => [styles.cell, { transform: [{ scale: pressed ? 0.92 : 1 }] }]}
                      >
                        <View
                          style={[
                            styles.day,
                            dateKey === today && { borderWidth: 1.5, borderColor: colors.ink3 },
                            isSelected && { backgroundColor: fill, borderColor: fill },
                          ]}
                        >
                          <T color={ink} style={{ fontWeight: isSelected || dateKey === today ? '700' : '500' }}>
                            {String(Number(dateKey.slice(8)))}
                          </T>
                        </View>
                      </Pressable>
                    );
                  })}
                </Row>
              );
            })}
          </View>

          {mode === 'week' ? (
            <Button label={`Inspect ${weekLabel(picked, today)}`} onPress={() => apply(picked)} />
          ) : null}
          <Button
            variant="secondary"
            label="Jump to Today"
            onPress={() => {
              haptics.select();
              apply(today);
            }}
          />
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: { ...StyleSheet.absoluteFillObject, backgroundColor: 'rgba(0,0,0,0.45)', justifyContent: 'flex-end', paddingHorizontal: 12 },
  sheet: { borderRadius: RADIUS.sheet, borderWidth: HAIRLINE, padding: SPACE.lg, gap: SPACE.md },
  weekday: { flex: 1, textAlign: 'center', paddingBottom: 6 },
  week: { borderRadius: RADIUS.pill },
  cell: { flex: 1, height: 42, alignItems: 'center', justifyContent: 'center' },
  day: { width: 36, height: 36, borderRadius: RADIUS.pill, alignItems: 'center', justifyContent: 'center' },
});

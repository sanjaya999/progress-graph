/** The day's weigh-in as one row: step or type it, save it, and take it back. Nothing is asked, and all of it works offline. */
import type { WeightPoint } from '@progress-graph/core';
import { Minus, Plus } from 'lucide-react-native';
import type { LucideIcon } from 'lucide-react-native';
import { memo, useEffect, useRef, useState } from 'react';
import { Alert, Keyboard, Pressable, StyleSheet, TextInput, View, useWindowDimensions } from 'react-native';

import { T } from '../../components/ui';
import { errorMessage } from '../../lib/api';
import type { ServerWeightLog } from '../../lib/api';
import { shortDate } from '../../lib/format';
import { haptics, toast } from '../../lib/haptics';
import { usePreferences } from '../../lib/preferences';
import { outbox, savedLabel } from '../../lib/sync';
import { useTheme } from '../../lib/theme';
import { quietLook } from '../../lib/tint';
import { RADIUS, SPACE } from '../../lib/tokens';
import { startsFrom, steppedText, typedKg, weightText } from '../../lib/weighIns';

/** The id of a weigh-in the server has not named yet. */
const PENDING = 'pending-weight-';

export const WeighIn = memo(function WeighIn({
  dateKey,
  today,
  entry: given,
  series,
  onChange,
}: {
  dateKey: string;
  today: string;
  /** The weigh-in stored for this date; undefined while the day is not loaded. */
  entry: ServerWeightLog | null | undefined;
  series: readonly WeightPoint[];
  /** The weigh-in as it will be once synced, or null once taken back. */
  onChange: (dateKey: string, entry: ServerWeightLog | null) => void;
}) {
  const { colors, surfaces } = useTheme();
  const { weightUnit: unit } = usePreferences().preferences;
  const narrow = useWindowDimensions().width < 350;
  const input = useRef<TextInput>(null);
  const [typing, setTyping] = useState(false);
  useEffect(() => {
    if (!typing) return;
    // Android's back key hides the keyboard and leaves the field focused.
    const hidden = Keyboard.addListener('keyboardDidHide', () => input.current?.blur());
    return () => hidden.remove();
  }, [typing]);
  const [typed, setTyped] = useState<{ dateKey: string; text: string } | null>(null);
  /** What the last save here replaced, so that Undo brings it back. */
  const replaced = useRef<{ dateKey: string; weightKg: number } | null>(null);

  const known = given === undefined ? series.find((point) => point.dateKey === dateKey) : given;
  const storedKg = known?.weightKg ?? null;
  const startKg = storedKg ?? startsFrom(series, dateKey);
  const start = startKg === null ? '' : weightText(startKg, unit);
  const text = typed?.dateKey === dateKey ? typed.text : start;
  const saved = storedKg !== null && text === start;

  const store = async (weightKg: number | null) => {
    const id = known && 'id' in known && !known.id.startsWith(PENDING) ? known.id : undefined;
    const before: ServerWeightLog | null = storedKg === null ? null : { id: id ?? `${PENDING}${dateKey}`, dateKey, weightKg: storedKg };
    onChange(dateKey, weightKg === null ? null : { id: id ?? `${PENDING}${dateKey}`, dateKey, weightKg });
    haptics.success();
    try {
      await outbox.enqueue(weightKg === null ? { kind: 'weight.remove', dateKey, id } : { kind: 'weight.save', dateKey, weightKg });
      toast(savedLabel(weightKg === null ? 'Weigh-in removed' : 'Weigh-in saved'));
      return true;
    } catch (error) {
      // Not stored, so it must not look saved.
      onChange(dateKey, before);
      haptics.error();
      toast(errorMessage(error), { alert: true });
      return false;
    }
  };

  const save = async () => {
    // An untouched number keeps what the scale said, not its rounded pounds.
    const weightKg = text === start ? startKg : typedKg(text, unit);
    if (weightKg === null) {
      haptics.error();
      return Alert.alert('Check the weight', `Enter your weight in ${unit}.`);
    }
    Keyboard.dismiss();
    const before = storedKg;
    setTyped(null);
    if (await store(weightKg)) replaced.current = before === null ? null : { dateKey, weightKg: before };
    else setTyped({ dateKey, text });
  };

  const undo = async () => {
    const earlier = replaced.current?.dateKey === dateKey ? replaced.current.weightKg : null;
    replaced.current = null;
    // The number stays, to be corrected and saved again.
    if (earlier === null) setTyped({ dateKey, text });
    await store(earlier);
  };

  const press = (direction: 1 | -1) => {
    haptics.select();
    setTyped({ dateKey, text: steppedText(text, direction, unit) });
  };

  const quiet = quietLook(colors);
  const day = dateKey === today ? '' : ` · ${shortDate(dateKey)}`;
  return (
    <View style={[styles.row, { backgroundColor: surfaces.card }]}>
      <View style={styles.words}>
        <T numberOfLines={2} maxFontSizeMultiplier={1.15} style={narrow ? styles.small : styles.title}>
          {saved ? 'Weighed in' : 'Weigh in'}
        </T>
        <T numberOfLines={1} maxFontSizeMultiplier={1.15} color={colors.ink2} style={styles.unit}>
          {`${unit}${day}`}
        </T>
      </View>
      <Step icon={Minus} label="Less weight" narrow={narrow} onPress={() => press(-1)} />
      {/* Android's text field keeps a finger that starts on it, so the page would not scroll from here. It gets touches only while typing. */}
      <Pressable accessible={false} onPress={() => input.current?.focus()}>
        <View pointerEvents={typing ? 'auto' : 'none'}>
          <TextInput
            ref={input}
            onFocus={() => setTyping(true)}
            onBlur={() => setTyping(false)}
            accessibilityLabel={`Weight in ${unit}${dateKey === today ? '' : ` on ${shortDate(dateKey)}`}`}
            value={text}
            onChangeText={(next) => setTyped({ dateKey, text: next.replace(',', '.').replace(/[^\d.]/g, '').slice(0, 6) })}
            onSubmitEditing={() => {
              if (!saved) void save();
            }}
            placeholder="0.0"
            placeholderTextColor={colors.ink3}
            cursorColor={colors.ink}
            selectionColor={colors.strong}
            keyboardType="decimal-pad"
            returnKeyType="done"
            selectTextOnFocus
            allowFontScaling={false}
            style={[styles.input, { color: colors.ink, width: narrow ? 62 : 76, fontSize: narrow || text.length > 5 ? 22 : 27 }]}
          />
        </View>
      </Pressable>
      <Step icon={Plus} label="More weight" narrow={narrow} onPress={() => press(1)} />
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={saved ? 'Undo this weigh-in' : 'Save weigh-in'}
        onPress={() => void (saved ? undo() : save())}
        style={({ pressed }) => [styles.save, { backgroundColor: saved ? quiet.fill : colors.primary, opacity: pressed ? 0.6 : 1 }]}
      >
        <T maxFontSizeMultiplier={1.15} color={saved ? quiet.ink : colors.onPrimary} style={styles.tag}>
          {saved ? 'Undo' : 'Save'}
        </T>
      </Pressable>
    </View>
  );
});

function Step({ icon: Icon, label, narrow, onPress }: { icon: LucideIcon; label: string; narrow: boolean; onPress: () => void }) {
  const { colors } = useTheme();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      onPress={onPress}
      style={({ pressed }) => [styles.step, { width: narrow ? 42 : 48, opacity: pressed ? 0.5 : 1 }]}
    >
      <Icon size={24} color={colors.ink} strokeWidth={2.6} />
    </Pressable>
  );
}

const styles = StyleSheet.create({
  row: {
    minHeight: 76,
    flexDirection: 'row',
    alignItems: 'center',
    marginHorizontal: SPACE.lg,
    marginTop: SPACE.sm,
    paddingLeft: 18,
    paddingRight: 10,
    borderRadius: RADIUS.sheet,
  },
  words: { flex: 1 },
  title: { fontSize: 17, lineHeight: 22, fontWeight: '500' },
  small: { fontSize: 15, lineHeight: 19, fontWeight: '500' },
  unit: { fontSize: 13, lineHeight: 17 },
  step: { height: 56, alignItems: 'center', justifyContent: 'center' },
  input: { height: 48, padding: 0, fontWeight: '700', textAlign: 'center', fontVariant: ['tabular-nums'] },
  save: { height: 52, minWidth: 65, paddingHorizontal: SPACE.md, marginLeft: SPACE.xs, borderRadius: RADIUS.add, alignItems: 'center', justifyContent: 'center' },
  tag: { fontSize: 15, lineHeight: 20, fontWeight: '700' },
});

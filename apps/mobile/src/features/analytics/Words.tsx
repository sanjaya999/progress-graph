/** Reflections and gratitude with the score of their day. A tap goes to that day. */
import { memo, useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';

import { Badge } from '../../components/Badge';
import { TonalGroup } from '../../components/TonalGroup';
import { T } from '../../components/ui';
import { isPerfect, percentText, periodName } from '../../lib/analyticsView';
import type { Written } from '../../lib/analyticsView';
import { haptics } from '../../lib/haptics';
import { useTheme } from '../../lib/theme';
import { openLook } from '../../lib/tint';
import type { Tint } from '../../lib/tint';
import { SPACE } from '../../lib/tokens';

const BADGE = 52;
/** How many show before the rest is asked for. */
const FIRST = 5;

export const Words = memo(function Words({ notes, today, tint, onDay }: { notes: readonly Written[]; today: string; tint: Tint; onDay: (dateKey: string) => void }) {
  const { colors } = useTheme();
  const [all, setAll] = useState(false);
  const more = notes.length - FIRST;
  if (!notes.length) {
    return (
      <TonalGroup>
        <View style={styles.row}>
          <T color={colors.ink2} style={styles.text}>
            What you write on Today is kept here
          </T>
        </View>
      </TonalGroup>
    );
  }
  return (
    <>
      <TonalGroup>
        {(all ? notes : notes.slice(0, FIRST)).map((note) => (
          <WordsRow key={note.dateKey} note={note} today={today} tint={tint} onDay={onDay} />
        ))}
      </TonalGroup>
      {more > 0 ? (
        <Pressable
          accessibilityRole="button"
          onPress={() => {
            haptics.select();
            setAll(!all);
          }}
          style={({ pressed }) => [styles.more, { opacity: pressed ? 0.6 : 1 }]}
        >
          <T maxFontSizeMultiplier={1.3} color={tint.tone} style={styles.moreName}>
            {all ? 'Show less' : `Show ${more} more`}
          </T>
        </Pressable>
      ) : null}
    </>
  );
});

function WordsRow({ note, today, tint, onDay }: { note: Written; today: string; tint: Tint; onDay: (dateKey: string) => void }) {
  const { colors } = useTheme();
  const { dateKey, text, thanks, score } = note;
  const full = isPerfect(score);
  const date = periodName({ mode: 'day', dateKey }, today);
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={[date, score === null ? 'nothing scored' : percentText(score), text, thanks ? `Grateful for: ${thanks}` : ''].filter(Boolean).join(', ')}
      accessibilityHint="Shows that day"
      onPress={() => {
        haptics.select();
        onDay(dateKey);
      }}
      android_ripple={{ color: colors.hairline }}
      style={styles.row}
    >
      <Badge shape={full ? 'sun' : 'clover'} size={BADGE} type={15} label={percentText(score)} {...(full ? { fill: tint.tone, ink: tint.onTone } : openLook(tint, colors))} />
      <View style={styles.words}>
        <T numberOfLines={1} maxFontSizeMultiplier={1.3} color={colors.ink2} style={styles.date}>
          {date}
        </T>
        {/* All of it stands at its day. */}
        {text ? (
          <T numberOfLines={4} style={styles.text}>
            {text}
          </T>
        ) : null}
        {thanks ? (
          <T numberOfLines={2} color={text ? colors.ink2 : colors.ink} style={styles.text}>
            {`Grateful for: ${thanks}`}
          </T>
        ) : null}
      </View>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  row: { minHeight: 78, flexDirection: 'row', alignItems: 'center', gap: 14, paddingVertical: SPACE.md, paddingLeft: SPACE.md, paddingRight: 18 },
  words: { flex: 1 },
  date: { fontSize: 14, lineHeight: 19 },
  text: { fontSize: 16, lineHeight: 22 },
  more: { height: 48, alignItems: 'center', justifyContent: 'center' },
  moreName: { fontSize: 15, lineHeight: 20, fontWeight: '700' },
});

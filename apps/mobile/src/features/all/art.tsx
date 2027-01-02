/** The small drawings on the tiles of All. All of them are still: nothing here moves or measures. */
import type { HeatmapCell, SocialPerson } from '@progress-graph/core';
import { memo, useMemo } from 'react';
import { StyleSheet, View } from 'react-native';
import Svg, { Path } from 'react-native-svg';

import { Avatar, T } from '../../components/ui';
import { columns, mapPaths, stand } from '../../lib/allFacts';
import type { WeekShape } from '../../lib/allFacts';
import { SHAPES, SHAPE_BOX } from '../../lib/shapes';
import { useTheme } from '../../lib/theme';
import { quietLook } from '../../lib/tint';
import type { Tint } from '../../lib/tint';
import { RADIUS } from '../../lib/tokens';
import { LEVEL_OPACITY } from '../analytics/Heatmap';

const SHAPE_OF: Record<WeekShape, keyof typeof SHAPES> = { done: 'sun', going: 'clover', open: 'clover', rest: 'circle' };

export const WEEK = { width: 76, height: 34 } as const;
/** The seven days as on the Gym page: a sun once trained, pale until then. Four above three. */
export const Week = memo(function Week({ days, tone }: { days: readonly WeekShape[]; tone: string }) {
  return (
    <View style={styles.week}>
      {days.map((day, index) => (
        <Svg key={index} width={17} height={17} viewBox={SHAPE_BOX}>
          <Path d={SHAPES[SHAPE_OF[day]]} fill={tone} fillOpacity={day === 'done' || day === 'going' ? 1 : 0.28} />
        </Svg>
      ))}
    </View>
  );
});

export const LEVEL = 54;
/** A badge that is as full as the day. */
export const Level = memo(function Level({ level, tint }: { level: number; tint: Tint }) {
  const shape = (opacity: number) => (
    <Svg width={LEVEL} height={LEVEL} viewBox={SHAPE_BOX}>
      <Path d={SHAPES.clover} fill={tint.tone} fillOpacity={opacity} />
    </Svg>
  );
  return (
    <View style={{ width: LEVEL, height: LEVEL }}>
      {shape(0.26)}
      <View style={[styles.filled, { height: Math.round(LEVEL * level) }]}>
        <View style={styles.floor}>{shape(1)}</View>
      </View>
    </View>
  );
});

export const COLUMNS = { width: 150, height: 76 } as const;
/** Seven days, today strong: the last one unless `now` says another. `target` is a dashed line at its own height. */
export const Columns = memo(function Columns({ values, now, target, tone, width }: { values: ReadonlyArray<number | null>; now?: number; target?: number; tone: string; width: number }) {
  const most = Math.max(...values.map((value) => value ?? 0));
  // The highest day stays a little under the name, and the target always shows.
  const high = Math.max(most * 1.16, (target ?? 0) * 1.16);
  const { before, today } = useMemo(() => columns(values, high, { width, height: COLUMNS.height }, now), [values, high, width, now]);
  const line = target ? (COLUMNS.height * (1 - target / high)).toFixed(1) : null;
  return (
    <Svg width={width} height={COLUMNS.height}>
      <Path d={before} fill={tone} fillOpacity={0.36} />
      <Path d={today} fill={tone} />
      {line ? <Path d={`M0 ${line}H${width}`} stroke={tone} strokeWidth={1.25} strokeDasharray="4 5" strokeOpacity={0.8} /> : null}
    </Svg>
  );
});

/** The 90-day map of Analytics in small: the same days, levels and green. */
export const SmallMap = memo(function SmallMap({ cells, step }: { cells: readonly HeatmapCell[]; step: number }) {
  const { colors } = useTheme();
  const { levels, width, height } = useMemo(() => mapPaths(cells, step), [cells, step]);
  return (
    <Svg width={width} height={height}>
      {levels.map((path, level) => (level === 0 ? <Path key={level} d={path} fill={colors.ink} fillOpacity={0.1} /> : <Path key={level} d={path} fill={colors.done} fillOpacity={LEVEL_OPACITY[level]} />))}
    </Svg>
  );
});

/** The width of a step: less where the tile is narrow. */
export const STEP = { wide: 24, narrow: 19 } as const;
export const standWidth = (step: number) => 3 * step + 2 * 4;
/** The winners' stand, with the own place on the strong color. */
export const Stand = memo(function Stand({ rank, players, tint, step }: { rank: number; players: number; tint: Tint; step: number }) {
  const { colors } = useTheme();
  const quiet = quietLook(colors);
  return (
    <View style={styles.stand}>
      {stand(rank, players).map(({ place, height, mine }) => (
        <View key={place} style={[styles.step, { width: step, height, backgroundColor: mine ? tint.tone : quiet.fill }]}>
          <T allowFontScaling={false} numberOfLines={1} color={mine ? tint.onTone : colors.ink2} style={styles.place}>
            {place}
          </T>
        </View>
      ))}
    </View>
  );
});

export const FACES = { one: 32, two: 55 } as const;
/** Who wrote, at most two. */
export const Faces = memo(function Faces({ people }: { people: ReadonlyArray<Pick<SocialPerson, 'name' | 'avatarUrl'>> }) {
  const { surfaces } = useTheme();
  return (
    <View style={styles.faces}>
      {people.map((person, index) => (
        <View key={index} style={[styles.face, { borderColor: surfaces.card }, index > 0 && styles.behind]}>
          <Avatar name={person.name} uri={person.avatarUrl} size={28} />
        </View>
      ))}
    </View>
  );
});

const styles = StyleSheet.create({
  week: { width: WEEK.width, flexDirection: 'row', flexWrap: 'wrap', columnGap: 2.3, rowGap: 1 },
  filled: { position: 'absolute', left: 0, right: 0, bottom: 0, overflow: 'hidden' },
  floor: { position: 'absolute', left: 0, bottom: 0 },
  stand: { flexDirection: 'row', alignItems: 'flex-end', gap: 4 },
  step: { borderTopLeftRadius: RADIUS.sm, borderTopRightRadius: RADIUS.sm, borderBottomLeftRadius: RADIUS.mark, borderBottomRightRadius: RADIUS.mark },
  place: { fontSize: 13, lineHeight: 24, fontWeight: '700', textAlign: 'center' },
  faces: { flexDirection: 'row' },
  face: { borderWidth: 2, borderRadius: RADIUS.pill },
  behind: { marginLeft: -9 },
});

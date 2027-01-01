/** A tick, a half disc and a cross for Done, Semi and Miss, drawn as strokes in any color. */
import type { RecordedCheckInStatus } from '@progress-graph/core';
import Svg, { Path } from 'react-native-svg';

const PATHS: Record<RecordedCheckInStatus, { d: string; stroke: number }> = {
  done: { d: 'M5 12.5l4.5 4.5L19 7.5', stroke: 2.8 },
  // The strokes at the right fill that half.
  semi_done: { d: 'M12 4a8 8 0 1 0 0 16a8 8 0 1 0 0-16M12 4v16M15 5v14M18 7.5v9', stroke: 2.2 },
  not_done: { d: 'M6.5 6.5l11 11M17.5 6.5l-11 11', stroke: 2.8 },
};

export function AnswerIcon({ status, color, size = 24 }: { status: RecordedCheckInStatus; color: string; size?: number }) {
  const { d, stroke } = PATHS[status];
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24">
      <Path d={d} fill="none" stroke={color} strokeWidth={stroke} strokeLinecap="round" strokeLinejoin="round" />
    </Svg>
  );
}

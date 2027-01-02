/** The logger's clocks. Each redraws on its own, so the sets above never re-render for a tick. */
import { useEffect, useRef, useState } from 'react';
import { View } from 'react-native';

import { Button, ProgressBar, Row, T } from '../../components/ui';
import { haptics } from '../../lib/haptics';
import { SPACE } from '../../lib/tokens';
import { REST_STEP_MS, formatClock } from './workoutClock';
import type { RestPeriod } from './workoutClock';

/** The current time, redrawn four times a second while `running`. */
export function useNow(running: boolean): number {
  const [, setTicks] = useState(0);
  useEffect(() => {
    if (!running) return;
    const timer = setInterval(() => setTicks((ticks) => ticks + 1), 250);
    return () => clearInterval(timer);
  }, [running]);
  return Date.now();
}

export function ElapsedClock({ startedAt }: { startedAt: number }) {
  const now = useNow(true);
  return (
    <T variant="strong" accessibilityLabel="Workout time" style={{ paddingHorizontal: SPACE.xs }}>
      {formatClock(Math.max(0, now - startedAt))}
    </T>
  );
}

/**
 * The countdown above the footer buttons while a rest runs. `onRunOut` fires
 * once when it reaches zero on screen, not when skipped or adjusted to zero.
 */
export function RestBar({
  rest,
  next,
  onAdjust,
  onSkip,
  onRunOut,
}: {
  rest: RestPeriod | null;
  /** "Next: Bench press · set 3 · 80 kg × 8". */
  next: string;
  onAdjust: (byMs: number) => void;
  onSkip: () => void;
  onRunOut: () => void;
}) {
  const now = useNow(rest !== null && rest.endsAt > Date.now());
  const left = rest ? Math.max(0, rest.endsAt - now) : 0;
  const seen = useRef<{ rest: RestPeriod | null; running: boolean }>({ rest: null, running: false });
  const runOut = useRef(onRunOut);
  runOut.current = onRunOut;

  useEffect(() => {
    const before = seen.current;
    seen.current = { rest, running: left > 0 };
    // Not on return from the background, long after the end.
    const justNow = rest !== null && now - rest.endsAt < 2000;
    if (rest && before.rest === rest && before.running && left === 0 && justNow) runOut.current();
  }, [rest, left, now]);

  if (!rest || left === 0) return null;
  return (
    <View style={{ gap: SPACE.sm, paddingBottom: SPACE.xs }}>
      <Row style={{ gap: SPACE.sm }}>
        <View style={{ flex: 1 }}>
          <T variant="caption">Rest</T>
          <T variant="title" accessibilityRole="timer" accessibilityLabel={`Rest, ${formatClock(left)} left`}>
            {formatClock(left)}
          </T>
        </View>
        <Button
          small
          variant="secondary"
          label="−15 s"
          onPress={() => {
            haptics.tap();
            onAdjust(-REST_STEP_MS);
          }}
        />
        <Button
          small
          variant="secondary"
          label="+15 s"
          onPress={() => {
            haptics.tap();
            onAdjust(REST_STEP_MS);
          }}
        />
        <Button
          small
          variant="ghost"
          label="Skip"
          onPress={() => {
            haptics.tap();
            onSkip();
          }}
        />
      </Row>
      <T variant="label" numberOfLines={1}>
        {next}
      </T>
      <ProgressBar percent={rest.totalMs > 0 ? (left / rest.totalMs) * 100 : 0} height={4} />
    </View>
  );
}

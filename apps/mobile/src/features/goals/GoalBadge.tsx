/** A goal's badge: its weight in its collection's color, or how it went. */
import { priorityOfWeight } from '@progress-graph/core';
import type { Goal, RecordedCheckInStatus } from '@progress-graph/core';

import { Badge } from '../../components/Badge';
import { useTheme, useTint } from '../../lib/theme';
import { openLook, quietLook } from '../../lib/tint';
import { AnswerIcon } from './AnswerIcon';

export function GoalBadge({
  goal,
  color,
  status,
  strong = false,
  over = false,
}: {
  goal: Pick<Goal, 'weight'>;
  /** The collection's; null for a goal outside any. */
  color: string | null | undefined;
  status?: RecordedCheckInStatus;
  /** High goals fill with their color, as in Plans. On Today that means done. */
  strong?: boolean;
  /** Archived, or a one-day goal whose day has passed: gray, with what it added. */
  over?: boolean;
}) {
  const { colors } = useTheme();
  const tint = useTint(color);
  const priority = priorityOfWeight(goal.weight);
  const quiet = quietLook(colors);
  const shape = priority === 'low' ? 'circle' : 'clover';
  if (over) {
    const ink = status === 'done' ? colors.done : status === 'not_done' ? colors.miss : colors.ink2;
    return <Badge shape={shape} fill={quiet.fill} ink={ink} label={`${status === 'not_done' ? '−' : '+'}${goal.weight}`} />;
  }
  if (status === 'done') return <Badge shape="sun" fill={tint.tone} ink={tint.onTone} icon={(ink) => <AnswerIcon status="done" color={ink} />} />;
  if (status === 'semi_done') return <Badge shape="clover" {...quiet} icon={(ink) => <AnswerIcon status="semi_done" color={ink} size={23} />} />;
  if (status === 'not_done') return <Badge shape="clover" fill={colors.missStage} ink={colors.miss} icon={(ink) => <AnswerIcon status="not_done" color={ink} size={23} />} />;
  const look = priority === 'low' ? quiet : priority === 'high' && strong ? { fill: tint.tone, ink: tint.onTone } : openLook(tint, colors);
  return <Badge shape={shape} {...look} label={`+${goal.weight}`} />;
}

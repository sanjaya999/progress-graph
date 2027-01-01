/** One side of the body as a picture. Drawn again only when a muscle changes its color. */
import { memo } from 'react';
import Svg, { Path } from 'react-native-svg';

import { BODY_BOX, BODY_HEIGHT, BODY_WIDTH, outline } from '../../lib/body';
import type { BodyView, Muscle } from '../../lib/body';
import type { Works } from '../../lib/muscles';
import type { HexColor } from '../../lib/palette';
import { mix } from '../../lib/tint';
import type { Tint } from '../../lib/tint';

export const bodyHeight = (width: number) => (width * BODY_HEIGHT) / BODY_WIDTH;

/** What stays visible of the other muscles while one is chosen. */
const BEHIND = 0.38;

export const BodyFigure = memo(function BodyFigure({
  view,
  width,
  skin,
  limb,
  rest,
  fills,
  picked = null,
  line,
}: {
  view: BodyView;
  width: number;
  /** The edge of the body, and its head, hands and feet. */
  skin: string;
  limb: string;
  /** A muscle without a color of its own. */
  rest: string;
  /** Keep the same object between renders. */
  fills: ReadonlyMap<Muscle, string>;
  /** One muscle in front, with a `line` around it. */
  picked?: Muscle | null;
  line?: string;
}) {
  return (
    <Svg width={width} height={bodyHeight(width)} viewBox={BODY_BOX} pointerEvents="none">
      <Path d={outline(view)} fill={skin} stroke={skin} strokeWidth={7} strokeLinejoin="round" />
      <Path d={view.still} fill={limb} />
      {view.parts.map(({ muscle, path }) => {
        const chosen = muscle === picked;
        return (
          <Path
            key={muscle}
            d={path}
            fill={fills.get(muscle) ?? rest}
            fillOpacity={picked && !chosen ? BEHIND : 1}
            stroke={chosen ? line : undefined}
            strokeWidth={chosen ? 1.8 : 0}
            strokeLinejoin="round"
          />
        );
      })}
    </Svg>
  );
});

/** The colors of a body that shows what an exercise or a whole workout trains. */
export function trainedLook({ stage, tone }: Tint, [main, helping]: Works) {
  const held = (share: number): HexColor => mix(stage, tone, share);
  return {
    skin: held(0.12),
    limb: held(0.2),
    rest: held(0.27),
    fills: new Map<Muscle, string>([...helping.map((muscle) => [muscle, held(0.58)] as const), ...main.map((muscle) => [muscle, tone] as const)]),
  };
}

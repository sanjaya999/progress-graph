/** Monochrome line art for each kind of gym equipment, on a 24dp grid. */
import type { EquipmentType } from '@progress-graph/core';
import { memo } from 'react';
import type { ReactElement } from 'react';
import Svg, { Circle, G, Path, Rect } from 'react-native-svg';

import { useTheme } from '../lib/theme';

const ART: Record<EquipmentType, ReactElement> = {
  // Seated chest press: backrest, seat, press arm and handles.
  machine_press: (
    <>
      <Path d="M5 5v10h8M7 15v6M12 15l1.5 6M3 21h18" />
      <Path d="M5 9h13M18 6v6" />
      <Circle cx={11} cy={5} r={1.8} />
    </>
  ),
  // Lat pulldown: top frame, cable, wide bar and seat.
  machine_pull: (
    <>
      <Path d="M5 3h14M12 3v5" />
      <Path d="M3 11l3-3h12l3 3" />
      <Path d="M8 16h8M12 16v5M8 21h8" />
    </>
  ),
  // Leg press: reclined seat and a footplate on an inclined rail.
  machine_leg: (
    <>
      <Path d="M3 11l3 8h6M3 21h18" />
      <Path d="M10 18l9-9" />
      <Path d="M15 5l7 7" />
      <Circle cx={7} cy={10} r={1.8} />
    </>
  ),
  // Cable tower: post, pulley and a triangle handle.
  cable: (
    <>
      <Path d="M5 3v18M2 21h8M5 4h7" />
      <Circle cx={13} cy={6} r={2} />
      <Path d="M15 6.5l3 7.5M18 14l-3 4h6z" />
    </>
  ),
  barbell: (
    <>
      <Path d="M1.5 12H4M9 12h6M20 12h2.5" />
      <Rect x={4} y={5.5} width={2.5} height={13} rx={1} />
      <Rect x={6.5} y={8} width={2.5} height={8} rx={1} />
      <Rect x={15} y={8} width={2.5} height={8} rx={1} />
      <Rect x={17.5} y={5.5} width={2.5} height={13} rx={1} />
    </>
  ),
  dumbbell: (
    <G rotation={-35} origin="12, 12">
      <Path d="M9 12h6M2.5 10v4M21.5 10v4" />
      <Rect x={4.5} y={7.5} width={4.5} height={9} rx={1.5} />
      <Rect x={15} y={7.5} width={4.5} height={9} rx={1.5} />
    </G>
  ),
  // Smith machine: a bar locked between two guide rails.
  smith: (
    <>
      <Path d="M5 3v18M19 3v18M5 3h14M3 21h4M17 21h4" />
      <Path d="M2 12h20" />
      <Rect x={7} y={8.5} width={2.5} height={7} rx={1} />
      <Rect x={14.5} y={8.5} width={2.5} height={7} rx={1} />
    </>
  ),
  kettlebell: (
    <>
      <Path d="M8.5 10V7a3.5 3.5 0 0 1 7 0v3" />
      <Path d="M8.5 9.5C6 11 5 13.2 5 15.5c0 2.2 .9 4 2.5 5.5h9c1.6-1.5 2.5-3.3 2.5-5.5 0-2.3-1-4.5-3.5-6z" />
    </>
  ),
  bodyweight: (
    <>
      <Circle cx={12} cy={5} r={2.2} />
      <Path d="M4 6l5 4h6l5-4M12 10v5M8.5 21l3.5-6 3.5 6" />
    </>
  ),
};

export const EquipmentIcon = memo(function EquipmentIcon({
  equipment,
  size = 24,
  color,
}: {
  equipment: EquipmentType;
  size?: number;
  color?: string;
}) {
  const { colors } = useTheme();
  return (
    <Svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke={color ?? colors.ink}
      strokeWidth={1.6}
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      {ART[equipment] ?? ART.dumbbell}
    </Svg>
  );
});

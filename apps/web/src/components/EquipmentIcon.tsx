import type { EquipmentType, MuscleGroup } from '@progress-graph/core';
import type { ReactNode } from 'react';
import { cn } from '@/lib/cn';

export const EQUIPMENT_LABEL: Record<EquipmentType, string> = {
  machine_press: 'Press machine',
  machine_pull: 'Pull machine',
  machine_leg: 'Leg machine',
  cable: 'Cable',
  barbell: 'Barbell',
  dumbbell: 'Dumbbell',
  smith: 'Smith machine',
  kettlebell: 'Kettlebell',
  bodyweight: 'Bodyweight',
};

export const MUSCLE_LABEL: Record<MuscleGroup, string> = {
  chest: 'Chest',
  back: 'Back',
  shoulders: 'Shoulders',
  legs: 'Legs',
  arms: 'Arms',
  core: 'Core',
};

/** Hand-drawn 24×24 line glyphs, 1.75px stroke, `currentColor` only. */
const GLYPHS: Record<EquipmentType, ReactNode> = {
  // Seated chest press: weight stack, seat + backrest, press arm with grip.
  machine_press: (
    <>
      <rect x="3.5" y="3" width="4.5" height="17" rx="1" />
      <path d="M3.5 8h4.5M3.5 12.5h4.5" />
      <path d="M2.5 21h19" />
      <path d="M11 20v-5h5M11 15V7" />
      <path d="M8 9.5h11.5M19.5 7.5v4" />
    </>
  ),
  // Lat pulldown: tower, top pulley, cable to a wide bar, seat with knee pad.
  machine_pull: (
    <>
      <path d="M5 21V3h12" />
      <circle cx="17" cy="5" r="1.6" />
      <path d="M17 6.6V10M12.5 10h9" />
      <path d="M9.5 21v-4.5h6M12 13.5h4.5" />
      <path d="M2.5 21h19" />
    </>
  ),
  // Leg press: reclined seat, diagonal sled rail, foot platform.
  machine_leg: (
    <>
      <path d="M2.5 21h19" />
      <path d="M3.5 11 6 18h5" />
      <path d="M8 19 19 6" />
      <path d="M16.4 3.8 21.6 8.2" />
      <path d="M14 21v-9" />
    </>
  ),
  // Cable tower: column, pulley, cable running to a stirrup handle.
  cable: (
    <>
      <path d="M6 21V3h3M3 21h6" />
      <circle cx="10.5" cy="5" r="1.75" />
      <path d="M12 6 18 13" />
      <path d="M18 13l-2.75 4.5h5.5Z" />
    </>
  ),
  // Olympic barbell: stacked plates on both sleeves.
  barbell: (
    <>
      <path d="M8.5 12h7M2 12h1.5M20.5 12H22" />
      <rect x="3.5" y="6" width="2.5" height="12" rx="1" />
      <rect x="6" y="8" width="2.5" height="8" rx="1" />
      <rect x="18" y="6" width="2.5" height="12" rx="1" />
      <rect x="15.5" y="8" width="2.5" height="8" rx="1" />
    </>
  ),
  // Dumbbell on a diagonal so it never reads as a barbell.
  dumbbell: (
    <g transform="rotate(-45 12 12)">
      <path d="M9 12h6M2.5 12H4M20 12h1.5" />
      <rect x="4" y="8" width="3" height="8" rx="1" />
      <rect x="7" y="9.5" width="2" height="5" rx="0.75" />
      <rect x="17" y="8" width="3" height="8" rx="1" />
      <rect x="15" y="9.5" width="2" height="5" rx="0.75" />
    </g>
  ),
  // Smith machine: twin guide rails with a fixed bar and plates.
  smith: (
    <>
      <path d="M5 3v18M19 3v18M5 3h14" />
      <path d="M3 21h4M17 21h4" />
      <path d="M2.5 11.5h19" />
      <rect x="7" y="8.5" width="2" height="6" rx="0.75" />
      <rect x="15" y="8.5" width="2" height="6" rx="0.75" />
    </>
  ),
  // Kettlebell: horn handle over a flat-bottomed bell.
  kettlebell: (
    <>
      <path d="M9 10.4V7.5a3 3 0 0 1 6 0v2.9" />
      <path d="M7.2 20.5h9.6A6.5 6.5 0 1 0 7.2 20.5Z" />
    </>
  ),
  // Bodyweight: a simple standing figure.
  bodyweight: (
    <>
      <circle cx="12" cy="4.5" r="2" />
      <path d="M12 7v7" />
      <path d="M6 9.5 12 11l6-1.5" />
      <path d="M8.5 21 12 14l3.5 7" />
    </>
  ),
};

export function EquipmentIcon({
  equipment, size = 24, className, title,
}: {
  equipment: EquipmentType;
  size?: number;
  className?: string;
  title?: string;
}) {
  return (
    <svg
      viewBox="0 0 24 24"
      width={size}
      height={size}
      fill="none"
      stroke="currentColor"
      strokeWidth={1.75}
      strokeLinecap="round"
      strokeLinejoin="round"
      className={cn('shrink-0', className)}
      role={title ? 'img' : undefined}
      aria-hidden={title ? undefined : true}
      aria-label={title}
    >
      {GLYPHS[equipment] ?? GLYPHS.machine_press}
    </svg>
  );
}

/** The icon on a soft round tile, used in lists and pickers. */
export function EquipmentTile({ equipment, size = 'md', className }: { equipment: EquipmentType; size?: 'sm' | 'md'; className?: string }) {
  return (
    <span
      className={cn(
        'inline-flex shrink-0 items-center justify-center rounded-xl bg-subtle text-ink',
        size === 'sm' ? 'size-8' : 'size-11',
        className,
      )}
      title={EQUIPMENT_LABEL[equipment]}
    >
      <EquipmentIcon equipment={equipment} size={size === 'sm' ? 18 : 24} />
    </span>
  );
}

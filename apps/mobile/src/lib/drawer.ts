/** Bottom drawer motion shared by `Sheet`, `ModalScreen` and the changelog. */

/** A little slower than the OS modal slide, decelerating into place. */
export const DRAWER_OPEN_MS = 380;
/** Quicker on the way out, accelerating away. */
export const DRAWER_CLOSE_MS = 260;

export type DrawerPhase = 'open' | 'closing' | 'closed';
export type DrawerEvent = 'show' | 'dismiss' | 'settled';

export interface DrawerStep {
  phase: DrawerPhase;
  /** The slide to start, if any. */
  motion: 'in' | 'out' | null;
}

export function stepDrawer(phase: DrawerPhase, event: DrawerEvent): DrawerStep {
  switch (event) {
    case 'show':
      // Showing again mid-close reverses the slide from wherever it is.
      return phase === 'open' ? { phase, motion: null } : { phase: 'open', motion: 'in' };
    case 'dismiss':
      // A second tap, back press or route removal while closing must not fire onClose again.
      return phase === 'open' ? { phase: 'closing', motion: 'out' } : { phase, motion: null };
    case 'settled':
      return { phase: phase === 'closing' ? 'closed' : phase, motion: null };
  }
}

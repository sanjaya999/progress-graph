/** Bottom drawer motion shared by `Sheet`, `ModalScreen` and the changelog. */

export interface DrawerSpring {
  stiffness: number;
  damping: number;
  mass: number;
  overshootClamping: true;
}

/**
 * Critically damped springs so React Native's native `SpringAnimation` steps on
 * every 120Hz/144Hz Choreographer vsync (unlike `Animated.timing`, whose
 * `FrameBasedAnimationDriver` quantizes frames at 60fps).
 */
export const DRAWER_OPEN_SPRING: DrawerSpring = {
  stiffness: 170,
  damping: 26,
  mass: 1,
  overshootClamping: true,
};

/** Stiffer critically damped spring on dismiss (zeta = 1.00), zero bounce. */
export const DRAWER_CLOSE_SPRING: DrawerSpring = {
  stiffness: 420,
  damping: 41,
  mass: 1,
  overshootClamping: true,
};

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

/** Width on each side reserved for Android's edge back gesture. */
// Android's back-gesture strip widens with the back-sensitivity setting; 48 dp covers the widest one.
export const DRAWER_EDGE_INSET = 48;

/** Claims only an interior downward pull, leaving horizontal swipes and Android's edge back gesture alone. */
export function shouldClaimDrawerDrag(dx: number, dy: number, startX: number, windowWidth: number): boolean {
  if (windowWidth > DRAWER_EDGE_INSET * 2 && (startX < DRAWER_EDGE_INSET || startX > windowWidth - DRAWER_EDGE_INSET)) {
    return false;
  }
  return dy > 6 && Math.abs(dy) > Math.abs(dx) * 1.2;
}

/** Pull past a quarter of the sheet (at most 120px) or flick down, and letting go closes the drawer. */
export function shouldDismissDrag(dy: number, vy: number, height: number): boolean {
  if (vy < -0.5) return false;
  return dy > Math.min(120, height * 0.25) || (vy > 0.65 && dy > 24);
}

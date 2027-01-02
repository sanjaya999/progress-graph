/**
 * What answers add to the index while the chart's own numbers do not hold them yet. A chart can come
 * from the cache, from before an answer, so each answer is held against the moment its chart was
 * confirmed. Free of React Native, so it runs under `node --test`.
 */
export interface IndexMove {
  points: number;
  /** When the server had it; null while it waits. */
  settledAt: number | null;
}

/** Every waiting answer reached the server by `at`. The same list when none waited. */
export function settleMoves(moves: readonly IndexMove[], at: number): readonly IndexMove[] {
  return moves.some((move) => move.settledAt === null)
    ? moves.map((move) => (move.settledAt === null ? { ...move, settledAt: at } : move))
    : moves;
}

/** Points a chart confirmed at `syncedAt` does not hold. */
export function missingPoints(moves: readonly IndexMove[], syncedAt: number | null): number {
  return moves.reduce(
    (sum, move) => (move.settledAt === null || move.settledAt > (syncedAt ?? 0) ? sum + move.points : sum),
    0,
  );
}

/** Without answers the server had before `dayStart`: every chart of the day holds those. */
export function movesSince(moves: readonly IndexMove[], dayStart: number): IndexMove[] {
  return moves.filter((move) => move.settledAt === null || move.settledAt >= dayStart);
}

/** The same for a page that only reads the answers: one still marked as waiting counts only while something does wait. */
export const missingWhile = (waiting: boolean, moves: readonly IndexMove[], syncedAt: number | null): number =>
  missingPoints(waiting ? moves : moves.filter((move) => move.settledAt !== null), syncedAt);

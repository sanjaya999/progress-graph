/** Compare in words: who leads and by how much. Never says what anyone did. */

export interface Standing {
  userId: string;
  rank: number;
  score: number;
}

/** "12", "4.5". Small gaps keep a decimal, so a close race does not read as level. */
export function gapText(gap: number): string {
  const size = Math.abs(gap);
  return size >= 10 ? String(Math.round(size)) : String(Math.round(size * 10) / 10);
}

const isLevel = (gap: number) => Math.abs(gap) < 0.05;

export const ordinal = (rank: number) => {
  const tens = rank % 100;
  const suffix = tens > 10 && tens < 14 ? 'th' : (['th', 'st', 'nd', 'rd'][rank % 10] ?? 'th');
  return `${rank}${suffix}`;
};

/** `standings` are highest first and hold `meId`. */
export function headline(standings: readonly Standing[], meId: string, nameOf: (id: string) => string): string {
  const me = standings.find((player) => player.userId === meId);
  const [leader, second] = standings;
  if (!me || !leader || !second) return '';
  if (leader.userId === meId || isLevel(leader.score - me.score)) {
    const rival = standings.find((player) => player.userId !== meId);
    const lead = rival ? me.score - rival.score : 0;
    return isLevel(lead) ? 'Level' : `You lead by ${gapText(lead)}`;
  }
  const behind = gapText(leader.score - me.score);
  return standings.length === 2 ? `${nameOf(leader.userId)} leads by ${behind}` : `${ordinal(me.rank)}, ${behind} behind ${nameOf(leader.userId)}`;
}

/** The small line under a name. */
export function gapLine(player: Standing, leader: Standing): string {
  const gap = leader.score - player.score;
  return player.rank === 1 || isLevel(gap) ? 'Leading' : `${gapText(gap)} behind`;
}

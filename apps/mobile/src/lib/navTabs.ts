/**
 * Which tabs the bottom bar shows: Today and Plans, up to two the person chose, and All, which leads
 * to everything else. And the way back from a page that is not in the bar. Free of React Native, so it
 * runs under `node --test`.
 */

export type TabName = 'index' | 'plans' | 'gym' | 'nutrition' | 'walk' | 'phone' | 'vault' | 'files' | 'chat' | 'messages' | 'analytics' | 'all';

/** A tab that can take one of the two free places. */
export type Choice = Exclude<TabName, 'index' | 'plans' | 'all'>;

/** Today, Plans and All keep the other three places of Material's five. */
export const FREE_PLACES = 2;

const CHOICES: readonly Choice[] = ['gym', 'nutrition', 'walk', 'analytics', 'phone', 'vault', 'files', 'chat', 'messages'];
export const isChoice = (value: unknown): value is Choice => CHOICES.includes(value as Choice);

/** The places the bar gave to modules by itself before they could be chosen, in that order. */
const FIRST: readonly Choice[] = ['gym', 'nutrition', 'walk', 'phone', 'vault', 'files', 'chat'];

/** What somebody starts with: the modules the older bar showed, and Analytics, which it always had, where there is room. */
export function startingPicks(on: (tab: Choice) => boolean): Choice[] {
  const modules = FIRST.filter(on).slice(0, FREE_PLACES);
  return modules.length < FREE_PLACES ? [...modules, 'analytics'] : modules;
}

/** What storage held, or null when nothing was chosen yet. */
export function parsePicks(raw: unknown): Choice[] | null {
  return Array.isArray(raw) ? [...new Set(raw.filter(isChoice))].slice(0, FREE_PLACES) : null;
}

/** The bar's tabs. What is switched off leaves its place, and finds it again when it is switched on. */
export const barTabs = (picks: readonly Choice[], on: (tab: Choice) => boolean): TabName[] => ['index', 'plans', ...picks.filter(on), 'all'];

/** Puts a tab in the bar, or takes it out. A third one takes the place of the one chosen first, which is `out`. */
export function swapPick(picks: readonly Choice[], tab: Choice): { picks: Choice[]; out: Choice | null } {
  if (picks.includes(tab)) return { picks: picks.filter((other) => other !== tab), out: null };
  const out = picks.length >= FREE_PLACES ? picks[0] : null;
  return { picks: [...picks.slice(out ? 1 : 0), tab], out };
}

/** Which tab the bar marks: the one on screen, or All for a page that is not in the bar. */
export const markedTab = (tab: TabName, bar: readonly TabName[]): TabName => (bar.includes(tab) ? tab : 'all');

/** The pages gone through since the last tab of the bar, which comes first. A page that comes again cuts the way short. */
export function stepTo(trail: readonly TabName[], tab: TabName, bar: readonly TabName[]): TabName[] {
  if (bar.includes(tab)) return [tab];
  const seen = trail.indexOf(tab);
  return seen >= 0 ? trail.slice(0, seen + 1) : [...trail, tab];
}

/** Where back leads from the last page of the trail: where it was opened, or All after a link from outside. Null in the bar. */
export function backTo(trail: readonly TabName[], bar: readonly TabName[]): TabName | null {
  const here = trail.at(-1);
  if (!here || bar.includes(here)) return null;
  return trail.at(-2) ?? 'all';
}

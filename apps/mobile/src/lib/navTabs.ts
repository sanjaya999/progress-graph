/**
 * Which tabs the bottom bar shows. Overview, Plans and Analytics always do; the
 * modules switched on fill the slots between them in a fixed order, up to five
 * tabs. A module that does not fit keeps its shortcut in the tab header.
 */

export type TabName = 'index' | 'plans' | 'gym' | 'nutrition' | 'walk' | 'phone' | 'vault' | 'files' | 'chat' | 'analytics';

export interface Modules {
  gym: boolean;
  nutrition: boolean;
  walk?: boolean;
  screenTime: boolean;
  vault: boolean;
  documents: boolean;
  assistant: boolean;
}

/** Material's bottom bar holds three to five destinations. */
export const MAX_TABS = 5;

const OPTIONAL: ReadonlyArray<[keyof Modules, TabName]> = [
  ['gym', 'gym'],
  ['nutrition', 'nutrition'],
  ['walk', 'walk'],
  ['screenTime', 'phone'],
  ['vault', 'vault'],
  ['documents', 'files'],
  ['assistant', 'chat'],
];

export function barTabs(modules: Modules): TabName[] {
  const chosen = OPTIONAL.filter(([module]) => Boolean(modules[module])).map(([, tab]) => tab);
  return ['index', 'plans', ...chosen.slice(0, MAX_TABS - 3), 'analytics'];
}

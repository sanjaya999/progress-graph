/** The bottom bar's tabs for this account and phone, how they are changed, and the way back from a page that is not among them. */
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import type { ReactNode } from 'react';

import { useAuth } from './auth';
import { backTo, barTabs, parsePicks, startingPicks, swapPick } from './navTabs';
import type { Choice, TabName } from './navTabs';
import { usePreferences } from './preferences';
import { STORAGE_KEYS } from './storage';
import { useAccountValue } from './useAccountValue';
import { useModules } from './useModules';
import type { Modules } from './useModules';

/** What the tab navigator tells about itself: how to change the tab, and the pages gone through since the last tab of the bar. */
interface Way {
  trail: TabName[];
  go: (tab: TabName) => void;
}

interface Bar {
  tabs: TabName[];
  picks: readonly Choice[];
  modules: Modules;
  /** Puts a tab in the bar or takes it out. Returns the one that made room for it. */
  swap: (tab: Choice) => Choice | null;
  /** Opens a tab, whether it is in the bar or not. */
  open: (tab: TabName) => void;
  /** Goes back from a page outside the bar. False on a page of the bar. */
  back: () => boolean;
  way: { current: Way };
}

const BarContext = createContext<Bar | null>(null);
/** Apart from the rest, so that no page is drawn again for it. */
const EditContext = createContext<[boolean, (editing: boolean) => void]>([false, () => {}]);
/** The tab a page is drawn as; null for a page opened over the tabs. */
const TabContext = createContext<TabName | null>(null);

/** Draws nothing until the choice was read, so that the bar never changes as the app opens. */
export function BarProvider({ children }: { children: ReactNode }) {
  const { status } = useAuth();
  const { synced } = usePreferences();
  const modules = useModules();
  const [stored, save] = useAccountValue(STORAGE_KEYS.barTabs, parsePicks);
  const [editing, setEditing] = useState(false);
  const edit = useMemo<[boolean, (on: boolean) => void]>(() => [editing, setEditing], [editing]);
  const way = useRef<Way>({ trail: [], go: () => {} });

  // The older bar had no assistant while offline.
  const offline = status === 'offline';
  const start = useMemo(() => startingPicks((tab) => modules[tab] === 'on' && !(offline && tab === 'chat')), [modules, offline]);
  // From then on a module that is switched on is found on All and no longer takes a place by itself.
  useEffect(() => {
    if (stored === null && (synced || offline)) save(start);
  }, [stored, synced, offline, start, save]);

  const picks = stored ?? start;
  const tabs = useMemo(() => barTabs(picks, (tab) => modules[tab] === 'on'), [picks, modules]);
  const latest = useRef({ picks, tabs });
  latest.current = { picks, tabs };

  const swap = useCallback(
    (tab: Choice) => {
      // What is switched off holds no place against a new choice.
      const held = latest.current.picks.filter((pick) => latest.current.tabs.includes(pick));
      const { picks: next, out } = swapPick(held, tab);
      latest.current = { ...latest.current, picks: next };
      save(next);
      return out;
    },
    [save],
  );
  const open = useCallback((tab: TabName) => way.current.go(tab), []);
  const back = useCallback(() => {
    const to = backTo(way.current.trail, latest.current.tabs);
    if (to) way.current.go(to);
    return to !== null;
  }, []);

  const bar = useMemo(() => ({ tabs, picks, modules, swap, open, back, way }), [tabs, picks, modules, swap, open, back]);
  if (stored === undefined) return null;
  return (
    <BarContext.Provider value={bar}>
      <EditContext.Provider value={edit}>{children}</EditContext.Provider>
    </BarContext.Provider>
  );
}

export function useBar(): Bar {
  const bar = useContext(BarContext);
  if (!bar) throw new Error('useBar must be used inside BarProvider');
  return bar;
}

/** Whether the bar is being put together, and how to begin and end that. */
export const useBarEdit = () => useContext(EditContext);

export function TabPage({ name, children }: { name: TabName; children: ReactNode }) {
  return <TabContext.Provider value={name}>{children}</TabContext.Provider>;
}

/** True inside a tab: the bar already covers the bottom inset. */
export const useInTab = () => useContext(TabContext) !== null;

/** How to go back from a tab that is not in the bar. Null in the bar, and for pages over the tabs. */
export function useTabBack(): (() => void) | null {
  const tab = useContext(TabContext);
  const bar = useContext(BarContext);
  return tab && bar && !bar.tabs.includes(tab) ? bar.back : null;
}

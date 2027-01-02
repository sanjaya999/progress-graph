/** The bottom bar's tabs for this account and phone, how they are changed, and the way back from a page that is not among them. */
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import type { ReactNode } from 'react';

import { useAuth } from './auth';
import { barTabs, parsePicks, startingPicks, swapPick } from './navTabs';
import type { Choice, TabName } from './navTabs';
import { usePreferences } from './preferences';
import { STORAGE_KEYS } from './storage';
import { useAccountValue } from './useAccountValue';
import { useModules } from './useModules';
import type { Modules } from './useModules';

interface Bar {
  /** False until the choice was read, so that the bar never changes as the app opens. */
  ready: boolean;
  tabs: TabName[];
  modules: Modules;
  /** Puts a tab in the bar or takes it out. Returns the one that made room for it. */
  swap: (tab: Choice) => Choice | null;
}

const BarContext = createContext<Bar | null>(null);
/** Apart from the rest, so that no page is drawn again for it. */
const EditContext = createContext<[boolean, (editing: boolean) => void]>([false, () => {}]);

/** One for the whole app: a link can open the tabs a second time over other pages, and both have the same bar. */
export function BarProvider({ children }: { children: ReactNode }) {
  const { status } = useAuth();
  const { synced } = usePreferences();
  const modules = useModules();
  const [stored, save] = useAccountValue(STORAGE_KEYS.barTabs, parsePicks);
  const [editing, setEditing] = useState(false);
  const edit = useMemo<[boolean, (on: boolean) => void]>(() => [editing, setEditing], [editing]);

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

  const ready = stored !== undefined;
  const bar = useMemo(() => ({ ready, tabs, modules, swap }), [ready, tabs, modules, swap]);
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

// ---- Inside the tabs ----

/** What a page can do with the tabs it is one of. */
export interface Way {
  /** Opens a tab, whether it is in the bar or not. */
  open: (tab: TabName) => void;
  /** Goes back to where a page was opened. False where the phone's own way does: on a page of the bar. */
  back: () => boolean;
}

const WayContext = createContext<Way | null>(null);
export const WayProvider = WayContext.Provider;
/** The tab a page is drawn as; null for a page opened over the tabs. */
const TabContext = createContext<TabName | null>(null);

export function useOpenTab(): Way['open'] {
  const way = useContext(WayContext);
  if (!way) throw new Error('useOpenTab must be used inside the tabs');
  return way.open;
}

export function TabPage({ name, children }: { name: TabName; children: ReactNode }) {
  return <TabContext.Provider value={name}>{children}</TabContext.Provider>;
}

/** True inside a tab: the bar already covers the bottom inset. */
export const useInTab = () => useContext(TabContext) !== null;

/** How to go back from a tab that is not in the bar. Null in the bar, and for pages over the tabs. */
export function useTabBack(): (() => void) | null {
  const tab = useContext(TabContext);
  const way = useContext(WayContext);
  const { tabs } = useBar();
  return tab && way && !tabs.includes(tab) ? way.back : null;
}

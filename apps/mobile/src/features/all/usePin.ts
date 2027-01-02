/** Putting a feature in the bottom bar, or taking it out, and saying so. */
import { useCallback } from 'react';

import { FEATURES } from '../../lib/features';
import { haptics } from '../../lib/haptics';
import type { Choice } from '../../lib/navTabs';
import { useBar } from '../../lib/useBarTabs';
import { useTurnOn } from '../../lib/useModules';
import { say } from './say';

export function usePin(): (tab: Choice) => void {
  const { tabs, modules, swap } = useBar();
  const turnOn = useTurnOn();
  return useCallback(
    (tab) => {
      const { name } = FEATURES[tab];
      haptics.select();
      // Nothing that is switched off can stand in the bar. Chats need a name first, which is a page of its own.
      if (modules[tab] === 'off') {
        turnOn(tab);
        if (tab === 'messages') return;
      }
      const out = swap(tab);
      say(tabs.includes(tab) ? `${name} left your bar` : `${name} is in your bar${out ? `, ${FEATURES[out].name} is out` : ''}`);
    },
    [tabs, modules, swap, turnOn],
  );
}

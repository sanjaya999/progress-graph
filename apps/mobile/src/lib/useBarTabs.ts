import { createContext, useContext } from 'react';

/** True inside a bottom-bar tab: no Back arrow, and the bar already covers the bottom inset. */
export const TabModeContext = createContext(false);

export const useInTab = () => useContext(TabModeContext);

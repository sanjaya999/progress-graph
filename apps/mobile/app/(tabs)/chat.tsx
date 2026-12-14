/** The Chat tab, shown when the assistant is on and fits the bar; the same screen as /assistant. */
import { TabModeContext } from '../../src/lib/useBarTabs';
import AssistantScreen from '../assistant';

export default function ChatTab() {
  return (
    <TabModeContext.Provider value>
      <AssistantScreen />
    </TabModeContext.Provider>
  );
}

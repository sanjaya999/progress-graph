/** Keep /chat available to existing links. */
import { TabModeContext } from '../../src/lib/useBarTabs';
import AssistantScreen from '../assistant';

export default function ChatTab() {
  return (
    <TabModeContext.Provider value>
      <AssistantScreen />
    </TabModeContext.Provider>
  );
}

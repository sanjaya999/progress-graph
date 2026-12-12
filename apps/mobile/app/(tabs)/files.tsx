/** The Documents tab, shown when Documents is on and fits the bar; the same screen as /documents. */
import { TabModeContext } from '../../src/lib/useBarTabs';
import DocumentsScreen from '../documents';

export default function FilesTab() {
  return (
    <TabModeContext.Provider value>
      <DocumentsScreen />
    </TabModeContext.Provider>
  );
}

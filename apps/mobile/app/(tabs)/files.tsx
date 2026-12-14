/** Keep /files available to existing links. */
import { TabModeContext } from '../../src/lib/useBarTabs';
import DocumentsScreen from '../documents';

export default function FilesTab() {
  return (
    <TabModeContext.Provider value>
      <DocumentsScreen />
    </TabModeContext.Provider>
  );
}

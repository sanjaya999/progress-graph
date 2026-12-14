/** Keep /phone available to existing links. */
import { Screen } from '../../src/components/Screen';
import { ScreenTimeContent } from '../../src/features/screenTime/ScreenTimeContent';
import { useScreenTime } from '../../src/features/screenTime/useScreenTime';

export default function PhoneTab() {
  const { state, reload } = useScreenTime();
  return (
    <Screen title="Screen time" refreshing={false} onRefresh={reload}>
      <ScreenTimeContent state={state} reload={reload} />
    </Screen>
  );
}

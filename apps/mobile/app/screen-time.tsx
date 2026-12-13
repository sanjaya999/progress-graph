/**
 * Profile → Screen Time, and where the limit notification lands: the same
 * content as the Screen time tab, drawn as a sheet. Everything stays on the phone.
 */
import { ModalScreen } from '../src/components/ModalScreen';
import { ScreenTimeContent } from '../src/features/screenTime/ScreenTimeContent';
import { useScreenTime } from '../src/features/screenTime/useScreenTime';

export default function ScreenTimeScreen() {
  const { state, reload } = useScreenTime();
  return (
    <ModalScreen title="Screen time">
      <ScreenTimeContent state={state} reload={reload} />
    </ModalScreen>
  );
}

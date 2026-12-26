/** Shortcut route for Walk when the bottom bar already has five tabs. */
import { ModalScreen } from '../../src/components/ModalScreen';
import { WalkContent } from '../../src/features/walk/WalkContent';
import { useWalkData } from '../../src/features/walk/useWalkData';

export default function WalkScreen() {
  const data = useWalkData();
  return (
    <ModalScreen title="Walk">
      <WalkContent data={data} />
    </ModalScreen>
  );
}

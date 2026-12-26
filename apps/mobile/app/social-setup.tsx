import { ModalScreen } from '../src/components/ModalScreen';
import { Setup } from '../src/features/social/people/Setup';

export default function SocialSetupScreen() {
  return (
    <ModalScreen title="Friends">
      <Setup />
    </ModalScreen>
  );
}

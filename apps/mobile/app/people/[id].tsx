import { useLocalSearchParams } from 'expo-router';

import { ModalScreen } from '../../src/components/ModalScreen';
import { PersonProfile } from '../../src/features/social/people/PersonProfile';

export default function PersonScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  return (
    <ModalScreen title="Profile">
      <PersonProfile id={id} />
    </ModalScreen>
  );
}

import { ModalScreen } from '../../src/components/ModalScreen';
import { Loading } from '../../src/components/ui';
import { MyProfile } from '../../src/features/social/people/MyProfile';
import { useSocialStatus } from '../../src/lib/social';

export default function MyProfileScreen() {
  const status = useSocialStatus();
  return <ModalScreen title="You">{status.state === 'ready' ? <MyProfile me={status.me} /> : <Loading />}</ModalScreen>;
}

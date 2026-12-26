import { useLocalSearchParams } from 'expo-router';

import { Ready } from '../../src/features/social/kit';
import { invitedUsername } from '../../src/features/social/people/invite';
import { People } from '../../src/features/social/people/People';

/** `add` comes from a shared username link. */
export default function PeopleScreen() {
  const { add } = useLocalSearchParams();
  return <Ready>{(me) => <People me={me} invited={invitedUsername(add)} />}</Ready>;
}

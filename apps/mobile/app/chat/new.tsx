import { NewGroup } from '../../src/features/social/chat/NewGroup';
import { Ready } from '../../src/features/social/kit';

export default function NewGroupScreen() {
  return <Ready>{() => <NewGroup />}</Ready>;
}

import { useLocalSearchParams } from 'expo-router';

import { ChatScreen } from '../../../src/features/social/chat/Thread';
import { Ready } from '../../../src/features/social/kit';

/** A tapped notification opens this. */
export default function ChatRoute() {
  const { id } = useLocalSearchParams<{ id: string }>();
  return <Ready>{(me) => <ChatScreen id={id} me={me} />}</Ready>;
}

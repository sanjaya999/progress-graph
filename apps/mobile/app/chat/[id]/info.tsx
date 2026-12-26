import { useLocalSearchParams } from 'expo-router';

import { ChatInfoScreen } from '../../../src/features/social/chat/ChatInfo';
import { Ready } from '../../../src/features/social/kit';

export default function ChatInfoRoute() {
  const { id } = useLocalSearchParams<{ id: string }>();
  return <Ready>{() => <ChatInfoScreen id={id} />}</Ready>;
}

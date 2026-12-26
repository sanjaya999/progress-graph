import { ChatList } from '../src/features/social/chat/ChatList';
import { Ready } from '../src/features/social/kit';

export default function ChatsScreen() {
  return <Ready>{(me) => <ChatList me={me} />}</Ready>;
}

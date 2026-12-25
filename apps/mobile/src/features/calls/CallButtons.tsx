import { Phone, Video } from 'lucide-react-native';

import { Button, IconButton, Row } from '../../components/ui';
import type { Chat } from '../../lib/social';
import { SPACE } from '../../lib/tokens';
import { join, start, useCall } from './call';

/** Starts a call in this chat, or joins the one that is on. */
export function CallButtons({ chat }: { chat: Chat }) {
  const { view } = useCall();
  // The server sends no username for someone who is not a friend any more.
  const isClosed = chat.kind === 'dm' ? !chat.others[0]?.person.username : !chat.others.length;
  if (isClosed) return null;
  const { call } = chat;
  const isInIt = view?.conversationId === chat.id && view.phase !== 'ended';
  if (isInIt) return null;
  if (call && call.status !== 'ended') return <Button small label="Join" onPress={() => void join(call)} />;
  return (
    <Row style={{ gap: SPACE.xs }}>
      <IconButton icon={Phone} label="Voice call" size={44} plain onPress={() => void start(chat.id, false)} />
      <IconButton icon={Video} label="Video call" size={44} plain onPress={() => void start(chat.id, true)} />
    </Row>
  );
}

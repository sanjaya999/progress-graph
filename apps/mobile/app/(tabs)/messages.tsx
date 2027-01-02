/** The Chats tab: the same list as /chats. */
import { router } from 'expo-router';

import { Button, EmptyState } from '../../src/components/ui';
import { ChatList } from '../../src/features/social/chat/ChatList';
import { Page, PageHeader, Ready } from '../../src/features/social/kit';
import { useSocialStatus } from '../../src/lib/social';

export default function MessagesTab() {
  const { state } = useSocialStatus();
  // A tab cannot make way for the setup as a page of its own does, so it leads there.
  if (state === 'setup' || state === 'locked') {
    return (
      <Page>
        <PageHeader title="Chats" />
        <EmptyState
          text={state === 'setup' ? 'Choose a name to chat with friends' : 'Your messages are locked on this phone'}
          action={<Button small label={state === 'setup' ? 'Set up' : 'Unlock'} onPress={() => router.push('/social-setup')} />}
        />
      </Page>
    );
  }
  return <Ready>{(me) => <ChatList me={me} />}</Ready>;
}

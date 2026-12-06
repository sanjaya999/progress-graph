/** Past assistant chats: open one, delete one, or start a new chat. */
import type { AssistantConversation } from '@progress-graph/core';
import { router } from 'expo-router';
import { SquarePen, Trash2 } from 'lucide-react-native';
import { Alert, View } from 'react-native';

import { ModalScreen } from '../../src/components/ModalScreen';
import { Divider, EmptyState, ErrorBanner, IconButton, ListRow, Loading } from '../../src/components/ui';
import { api, errorMessage } from '../../src/lib/api';
import { haptics, toast } from '../../src/lib/haptics';
import { useResource } from '../../src/lib/hooks';
import { GUTTER } from '../../src/lib/tokens';

function when(iso: string) {
  const date = new Date(iso);
  const sameDay = date.toDateString() === new Date().toDateString();
  return sameDay
    ? date.toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' })
    : date.toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
}

export default function AssistantHistory() {
  const list = useResource('assistant-conversations', () => api.assistant.conversations());
  const open = (id?: string) =>
    router.dismissTo({ pathname: '/assistant', params: { ...(id ? { id } : {}), at: String(Date.now()) } });

  const remove = (conversation: AssistantConversation) =>
    Alert.alert('Delete this chat?', conversation.title || 'New chat', [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Delete',
        style: 'destructive',
        onPress: () => {
          list.mutate((current) => ({ conversations: current.conversations.filter((row) => row.id !== conversation.id) }));
          api.assistant.removeConversation(conversation.id).then(
            () => haptics.success(),
            (error: unknown) => {
              toast(errorMessage(error), { alert: true });
              void list.reload();
            },
          );
        },
      },
    ]);

  const conversations = list.data?.conversations;
  return (
    <ModalScreen title="Chats" action={<IconButton icon={SquarePen} label="New chat" size={36} onPress={() => open()} />}>
      <ErrorBanner message={list.error} onRetry={list.reload} />
      {!conversations ? (
        list.error ? null : <Loading />
      ) : conversations.length === 0 ? (
        <EmptyState text="No chats yet." />
      ) : (
        conversations.map((conversation, index) => (
          <View key={conversation.id}>
            {index > 0 ? <Divider inset={GUTTER} /> : null}
            <ListRow
              title={conversation.title || 'New chat'}
              detail={when(conversation.updatedAt)}
              onPress={() => open(conversation.id)}
              right={<IconButton icon={Trash2} label="Delete chat" plain size={36} onPress={() => remove(conversation)} />}
            />
          </View>
        ))
      )}
    </ModalScreen>
  );
}

import type { AssistantConversationDetail } from '@progress-graph/core';
import { authenticated } from '@/lib/auth';
import { conversationView } from '@/lib/assistant/harness';
import { conversationRecord, storeFor } from '@/lib/assistant/service';
import { json, preflight } from '@/lib/http';
import type { IdContext } from '@/lib/http';

export const OPTIONS = preflight;

export const GET = authenticated(async (_request, userId, { params }: IdContext) => {
  const { id } = await params;
  const store = storeFor(userId);
  const conversation = await store.conversation(id);
  const [messages, actions] = await Promise.all([store.messages(id), store.actions(id)]);
  return json({
    conversation: conversationRecord(conversation),
    ...conversationView(messages, actions),
  } satisfies AssistantConversationDetail);
});

export const DELETE = authenticated(async (_request, userId, { params }: IdContext) => {
  const { id } = await params;
  await storeFor(userId).deleteConversation(id);
  return json({ ok: true });
});

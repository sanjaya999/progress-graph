import { authenticated } from '@/lib/auth';
import { conversationRecord, storeFor } from '@/lib/assistant/service';
import { json, preflight } from '@/lib/http';

export const OPTIONS = preflight;

export const GET = authenticated(async (_request, userId) => {
  const rows = await storeFor(userId).listConversations();
  return json({ conversations: rows.map(conversationRecord) });
});

export const POST = authenticated(async (_request, userId) => {
  const row = await storeFor(userId).createConversation();
  return json({ conversation: conversationRecord(row) }, 201);
});

import { and, asc, desc, eq, inArray, lt, sql } from 'drizzle-orm';
import type { PgDatabase, PgQueryResultHKT } from 'drizzle-orm/pg-core';
import {
  assistantActions, assistantConversations, assistantMessages, assistantSettings,
} from '@/db/schema';
import type * as schema from '@/db/schema';
import { databaseCode, HttpError } from '@/lib/http';
import type { StoredMessage, Usage } from './wire';

/**
 * Persistence for the assistant. Every query is scoped to the caller's userId;
 * conversation rows are additionally tied to their owner by composite foreign keys.
 */
export type Database = PgDatabase<PgQueryResultHKT, typeof schema>;
export type ConversationRow = typeof assistantConversations.$inferSelect;
export type ActionRow = typeof assistantActions.$inferSelect;
export type NewAction = Omit<typeof assistantActions.$inferInsert, 'id' | 'userId' | 'conversationId' | 'createdAt' | 'updatedAt'>;
export type SettingsRow = typeof assistantSettings.$inferSelect;

export interface NewMessage {
  seq: number;
  role: StoredMessage['role'];
  wire: string;
  usage?: Usage | null;
}

export function assistantStore(db: Database, userId: string) {
  const ownConversation = (id: string) => and(eq(assistantConversations.id, id), eq(assistantConversations.userId, userId));
  const ownActions = (conversationId: string) =>
    and(eq(assistantActions.conversationId, conversationId), eq(assistantActions.userId, userId));

  return {
    userId,

    async settings(): Promise<SettingsRow | undefined> {
      const [row] = await db.select().from(assistantSettings).where(eq(assistantSettings.userId, userId));
      return row;
    },

    async saveSettings(values: Pick<SettingsRow, 'baseUrl' | 'model'> & Partial<Pick<SettingsRow, 'apiKeyCiphertext' | 'apiKeyHint'>>) {
      const [row] = await db.insert(assistantSettings).values({ ...values, userId })
        .onConflictDoUpdate({ target: assistantSettings.userId, set: { ...values, updatedAt: sql`now()` } })
        .returning();
      return row;
    },

    async deleteSettings() {
      await db.delete(assistantSettings).where(eq(assistantSettings.userId, userId));
    },

    async usageTotals() {
      const [totals] = await db.select({
        promptTokens: sql<number>`coalesce(sum(${assistantMessages.promptTokens}), 0)::int`,
        completionTokens: sql<number>`coalesce(sum(${assistantMessages.completionTokens}), 0)::int`,
        cachedTokens: sql<number>`coalesce(sum(${assistantMessages.cachedTokens}), 0)::int`,
      }).from(assistantMessages).where(eq(assistantMessages.userId, userId));
      return totals;
    },

    async createConversation() {
      const [row] = await db.insert(assistantConversations).values({ userId }).returning();
      return row;
    },

    listConversations() {
      return db.select().from(assistantConversations)
        .where(eq(assistantConversations.userId, userId))
        .orderBy(desc(assistantConversations.updatedAt), desc(assistantConversations.createdAt))
        .limit(100);
    },

    async conversation(id: string): Promise<ConversationRow> {
      const [row] = await db.select().from(assistantConversations).where(ownConversation(id));
      if (!row) throw new HttpError(404, 'Conversation not found');
      return row;
    },

    async deleteConversation(id: string) {
      const [row] = await db.delete(assistantConversations).where(ownConversation(id))
        .returning({ id: assistantConversations.id });
      if (!row) throw new HttpError(404, 'Conversation not found');
    },

    async updateConversation(id: string, values: { title?: string; windowStartSeq?: number }) {
      await db.update(assistantConversations).set({ ...values, updatedAt: sql`now()` }).where(ownConversation(id));
    },

    messages(conversationId: string): Promise<StoredMessage[]> {
      return db.select({
        seq: assistantMessages.seq,
        role: assistantMessages.role,
        wire: assistantMessages.wire,
        createdAt: assistantMessages.createdAt,
      }).from(assistantMessages)
        .where(and(eq(assistantMessages.conversationId, conversationId), eq(assistantMessages.userId, userId)))
        .orderBy(asc(assistantMessages.seq));
    },

    /** Seqs are assigned by the caller, so two writers racing on one conversation collide here. */
    async appendMessages(conversationId: string, rows: NewMessage[]) {
      if (rows.length === 0) return;
      try {
        await db.insert(assistantMessages).values(rows.map(({ usage, ...row }) => ({
          ...row,
          userId,
          conversationId,
          promptTokens: usage?.promptTokens,
          completionTokens: usage?.completionTokens,
          cachedTokens: usage?.cachedTokens,
        })));
      } catch (error) {
        if (databaseCode(error) === '23505') throw new HttpError(409, 'This conversation changed. Reload and try again.');
        throw error;
      }
    },

    actions(conversationId: string): Promise<ActionRow[]> {
      return db.select().from(assistantActions).where(ownActions(conversationId))
        .orderBy(asc(assistantActions.messageSeq), asc(assistantActions.callIndex));
    },

    async insertActions(conversationId: string, rows: NewAction[]) {
      if (rows.length === 0) return;
      await db.insert(assistantActions).values(rows.map((row) => ({ ...row, userId, conversationId })));
    },

    /**
     * Atomically moves every unexpired pending action of one round to `applying`
     * (confirmed) or `rejected`. A concurrent or repeated resolve claims nothing.
     */
    async claimPending(conversationId: string, messageSeq: number, confirmed: string[], createdAfter: Date, rejectedResult: string) {
      const isConfirmed = confirmed.length ? inArray(assistantActions.toolCallId, confirmed) : sql`false`;
      return db.update(assistantActions).set({
        status: sql`case when ${isConfirmed} then 'applying' else 'rejected' end`,
        result: sql`case when ${isConfirmed} then null else ${rejectedResult} end`,
        updatedAt: sql`now()`,
      }).where(and(
        ownActions(conversationId),
        eq(assistantActions.messageSeq, messageSeq),
        eq(assistantActions.status, 'pending'),
        sql`${assistantActions.createdAt} > ${createdAfter.toISOString()}`,
      )).returning();
    },

    async finishAction(id: string, status: 'applied' | 'failed', result: string) {
      await db.update(assistantActions).set({ status, result, updatedAt: sql`now()` })
        .where(and(eq(assistantActions.id, id), eq(assistantActions.userId, userId), eq(assistantActions.status, 'applying')));
    },

    /** Closes a round nobody will finish: unconfirmed writes expire, interrupted ones fail. */
    async closeStale(conversationId: string, messageSeq: number, results: { expired: string; interrupted: string }, applyingBefore: Date) {
      const round = and(ownActions(conversationId), eq(assistantActions.messageSeq, messageSeq));
      await db.update(assistantActions).set({ status: 'expired', result: results.expired, updatedAt: sql`now()` })
        .where(and(round, eq(assistantActions.status, 'pending')));
      await db.update(assistantActions).set({ status: 'failed', result: results.interrupted, updatedAt: sql`now()` })
        .where(and(round, eq(assistantActions.status, 'applying'), lt(assistantActions.updatedAt, applyingBefore)));
    },
  };
}

export type AssistantStore = ReturnType<typeof assistantStore>;

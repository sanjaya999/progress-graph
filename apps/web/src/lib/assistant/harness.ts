import type {
  AssistantAction, AssistantClientContext, AssistantDecision, AssistantMessage, AssistantStreamEvent,
} from '@progress-graph/core';
import { HttpError } from '@/lib/http';
import * as goalsRoute from '@/app/api/goals/route';
import * as remindersRoute from '@/app/api/reminders/route';
import { compactResult } from './compact';
import { SYSTEM_PROMPT, userMessageContent, visibleUserText } from './prompt';
import { quirksFor, streamCompletion } from './provider';
import type { ProviderConfig } from './provider';
import { buildRequestBody, nextWindowStart } from './request';
import type { ActionRow, AssistantStore, ConversationRow, NewAction, NewMessage } from './store';
import { PORTABLE_TOOLS_JSON, TOOLS_BY_NAME, TOOLS_JSON, ToolInputError } from './tools';
import type { Invoker, Lookup, RouteHandler, Tool } from './tools';
import { parseWire } from './wire';
import type { StoredMessage, WireMessage, WireToolCall } from './wire';

/** Model calls per turn, counting each continuation after tool results. */
export const MAX_ROUNDS = 6;
export const MAX_CALLS_PER_ROUND = 16;
export const MAX_WRITES_PER_TURN = 10;
/** Unconfirmed changes go stale: a day-relative "log 500 ml today" should not apply tomorrow. */
export const ACTION_TTL_MS = 60 * 60 * 1000;
/** Longer than any request may run, so an `applying` row this old belongs to a dead request. */
const APPLYING_STALE_MS = 10 * 60 * 1000;

const SYSTEM_WIRE = JSON.stringify({ role: 'system', content: SYSTEM_PROMPT } satisfies WireMessage);
const FIXED_CHARS = SYSTEM_WIRE.length + TOOLS_JSON.length;

const RESULTS = {
  rejected: JSON.stringify({ error: 'The person declined this change. It was not applied.' }),
  expired: JSON.stringify({ error: 'The person did not confirm this change in time. It was not applied.' }),
  interrupted: JSON.stringify({ error: 'This change was interrupted and may not have been applied.' }),
  missing: JSON.stringify({ error: 'This call was not run.' }),
};

export interface TurnDeps {
  store: AssistantStore;
  invoke: Invoker;
  provider: ProviderConfig;
  conversation: ConversationRow;
  signal?: AbortSignal;
  now?: () => Date;
}

/* ------------------------------------------------------------------ */
/* Shaping for clients                                                  */
/* ------------------------------------------------------------------ */

export function actionView(row: Pick<ActionRow, 'toolCallId' | 'name' | 'effect' | 'summary' | 'status'>): AssistantAction {
  const { toolCallId, name, effect, summary, status } = row;
  return { toolCallId, name, effect, summary, status };
}

function messageView(message: StoredMessage, actions: ActionRow[]): AssistantMessage | null {
  const wire = parseWire(message);
  const createdAt = message.createdAt.toISOString();
  if (wire.role === 'user') return { seq: message.seq, role: 'user', text: visibleUserText(wire.content), createdAt, actions: [] };
  if (wire.role !== 'assistant') return null;
  return {
    seq: message.seq,
    role: 'assistant',
    text: wire.content ?? '',
    createdAt,
    actions: actions.filter((action) => action.messageSeq === message.seq).map(actionView),
  };
}

export function conversationView(messages: StoredMessage[], actions: ActionRow[], now = new Date()) {
  const cutoff = now.getTime() - ACTION_TTL_MS;
  return {
    messages: messages.flatMap((message) => messageView(message, actions) ?? []),
    pendingActions: actions
      .filter((action) => action.status === 'pending' && action.createdAt.getTime() > cutoff)
      .map(actionView),
  };
}

/* ------------------------------------------------------------------ */
/* Turn state                                                           */
/* ------------------------------------------------------------------ */

/** The last assistant message, when its tool calls have no results yet. */
function openRound(messages: StoredMessage[]) {
  const last = messages.at(-1);
  if (!last || last.role !== 'assistant') return null;
  const wire = parseWire(last);
  return wire.role === 'assistant' && wire.tool_calls?.length ? { seq: last.seq, calls: wire.tool_calls } : null;
}

function toolMessages(calls: WireToolCall[], actions: ActionRow[], seq: number): Omit<NewMessage, 'seq'>[] {
  return calls.map((call, index) => {
    const action = actions.find((row) => row.messageSeq === seq && row.callIndex === index);
    const content = action?.result ?? RESULTS.missing;
    return { role: 'tool', wire: JSON.stringify({ role: 'tool', tool_call_id: call.id, content } satisfies WireMessage) };
  });
}

class Turn {
  readonly messages: StoredMessage[];
  private windowStart: number;
  private readonly now: () => Date;

  constructor(private readonly deps: TurnDeps, messages: StoredMessage[]) {
    this.messages = [...messages];
    this.windowStart = deps.conversation.windowStartSeq;
    this.now = deps.now ?? (() => new Date());
  }

  private get nextSeq() {
    return (this.messages.at(-1)?.seq ?? -1) + 1;
  }

  async append(rows: Omit<NewMessage, 'seq'>[]) {
    const start = this.nextSeq;
    const numbered = rows.map((row, index) => ({ ...row, seq: start + index }));
    await this.deps.store.appendMessages(this.deps.conversation.id, numbered);
    const createdAt = this.now();
    this.messages.push(...numbered.map(({ seq, role, wire }) => ({ seq, role, wire, createdAt })));
  }

  /** Appends tool results for an open round, in tool_calls order. */
  async closeRound(round: { seq: number; calls: WireToolCall[] }) {
    const actions = await this.deps.store.actions(this.deps.conversation.id);
    await this.append(toolMessages(round.calls, actions, round.seq));
  }

  private lookup(): Lookup {
    const cache = new Map<string, Promise<unknown>>();
    const get = <T>(key: string, load: () => Promise<T>) => {
      if (!cache.has(key)) cache.set(key, load());
      return cache.get(key) as Promise<T>;
    };
    const list = async <T>(handler: RouteHandler, path: string, query: Record<string, string>, key: string) => {
      const { status, body } = await this.deps.invoke({ handler, method: 'GET', path, query });
      if (status >= 400) throw new ToolInputError('Could not look that up');
      return (body as Record<string, T[]>)[key];
    };
    return {
      goal: async (id) => {
        const goals = await get('goals', () => list<{ id: string; title: string; cadence: string }>(
          goalsRoute.GET, 'goals', { includeArchived: 'true' }, 'goals'));
        const goal = goals.find((row) => row.id === id);
        if (!goal) throw new ToolInputError(`No goal has id ${id}. Use list_goals to find it.`);
        return goal;
      },
      reminder: async (id) => {
        const reminders = await get('reminders', () => list<{ id: string; title: string }>(
          remindersRoute.GET, 'reminders', {}, 'reminders'));
        const reminder = reminders.find((row) => row.id === id);
        if (!reminder) throw new ToolInputError(`No reminder has id ${id}. Use list_reminders to find it.`);
        return reminder;
      },
    };
  }

  private async execute(tool: Tool, args: unknown): Promise<{ ok: boolean; result: string }> {
    const request = tool.request(args as never) as { path: string; id?: string; query?: Record<string, string>; body?: unknown };
    const handler = tool.effect === 'read' ? tool.route.GET : tool.route[tool.method];
    if (!handler) return { ok: false, result: JSON.stringify({ error: 'This tool is unavailable' }) };
    try {
      const { status, body } = await this.deps.invoke({ handler, method: tool.method, ...request });
      if (status >= 400) {
        const error = body as { error?: string; details?: unknown } | null;
        return { ok: false, result: compactResult({ error: error?.error ?? `Failed with status ${status}`, details: error?.details }) };
      }
      const shaped = tool.effect === 'read' && tool.shape ? tool.shape(body as never) : body;
      return { ok: true, result: compactResult(shaped) };
    } catch {
      return { ok: false, result: JSON.stringify({ error: 'The app could not complete this call' }) };
    }
  }

  /**
   * Validates every call before anything runs. Reads run now. Valid writes
   * become pending actions with a server-written summary; anything invalid
   * goes back to the model as a tool error and never reaches a handler.
   */
  private async prepare(seq: number, calls: WireToolCall[]): Promise<{ rows: NewAction[]; reads: Array<{ name: string; summary: string }> }> {
    const lookup = this.lookup();
    const rows: NewAction[] = [];
    const reads: Array<{ name: string; summary: string }> = [];
    let writes = 0;

    for (const [index, call] of calls.entries()) {
      const tool = TOOLS_BY_NAME.get(call.function.name);
      const base = { messageSeq: seq, callIndex: index, toolCallId: call.id, name: call.function.name.slice(0, 100) };
      const fail = (error: string, summary = `Could not use ${base.name}`): NewAction => ({
        ...base, effect: tool?.effect ?? 'read', arguments: '{}', summary, status: 'failed', result: JSON.stringify({ error }),
      });

      if (!tool) {
        rows.push(fail(`Unknown tool ${base.name}. Use only the tools provided.`));
        continue;
      }
      if (index >= MAX_CALLS_PER_ROUND) {
        rows.push(fail(`Too many tool calls at once. Make at most ${MAX_CALLS_PER_ROUND}.`));
        continue;
      }
      let raw: unknown;
      try {
        raw = JSON.parse(call.function.arguments || '{}');
      } catch {
        rows.push(fail('Arguments were not valid JSON'));
        continue;
      }
      const parsed = tool.input.safeParse(raw);
      if (!parsed.success) {
        const issues = parsed.error.issues.slice(0, 5).map((issue) => `${issue.path.join('.') || 'arguments'}: ${issue.message}`);
        rows.push(fail(`Invalid arguments. ${issues.join('; ')}`));
        continue;
      }
      if (tool.effect === 'write' && writes >= MAX_WRITES_PER_TURN) {
        rows.push(fail(`Too many changes in one turn. Propose at most ${MAX_WRITES_PER_TURN}, then wait for the person.`));
        continue;
      }

      let summary: string;
      try {
        summary = await tool.summarize(parsed.data as never, lookup);
      } catch (error) {
        rows.push(fail(error instanceof ToolInputError ? error.message : 'Could not check these arguments'));
        continue;
      }

      const args = JSON.stringify(parsed.data);
      if (tool.effect === 'write') {
        writes += 1;
        rows.push({ ...base, effect: 'write', arguments: args, summary, status: 'pending', result: null });
      } else {
        reads.push({ name: tool.name, summary });
        const { ok, result } = await this.execute(tool, parsed.data);
        rows.push({ ...base, effect: 'read', arguments: args, summary, status: ok ? 'applied' : 'failed', result });
      }
    }
    return { rows, reads };
  }

  /** Runs model rounds until a plain reply, pending confirmations, or the round limit. */
  async *run(): AsyncGenerator<AssistantStreamEvent> {
    const { store, conversation, provider, signal } = this.deps;
    for (let round = 0; round < MAX_ROUNDS; round += 1) {
      const windowStart = nextWindowStart(this.messages, this.windowStart, { fixed: FIXED_CHARS });
      if (windowStart !== this.windowStart) {
        this.windowStart = windowStart;
        await store.updateConversation(conversation.id, { windowStartSeq: windowStart });
      }
      const body = buildRequestBody({
        model: provider.model,
        baseUrl: provider.baseUrl,
        conversationId: conversation.id,
        systemWire: SYSTEM_WIRE,
        toolsJson: quirksFor(provider.baseUrl).portableSchema ? PORTABLE_TOOLS_JSON : TOOLS_JSON,
        messages: this.messages.filter(({ seq }) => seq >= this.windowStart),
      });

      const seq = this.nextSeq;
      const stream = streamCompletion(provider, body, { signal, idPrefix: `call_${seq}` });
      let next = await stream.next();
      while (!next.done) {
        yield { type: 'delta', text: next.value };
        next = await stream.next();
      }
      const reply = next.value;
      if (!reply.content && reply.toolCalls.length === 0) {
        yield { type: 'error', message: 'The model returned an empty reply. Try again.' };
        return;
      }

      const wire: WireMessage = reply.toolCalls.length
        ? { role: 'assistant', content: reply.content || null, tool_calls: reply.toolCalls }
        : { role: 'assistant', content: reply.content };
      // Tool calls are validated (and reads run) before the message is stored, so a
      // failure here leaves no assistant message without results.
      const { rows, reads } = reply.toolCalls.length ? await this.prepare(seq, reply.toolCalls) : { rows: [], reads: [] };
      for (const read of reads) yield { type: 'tool', ...read };

      await this.append([{ role: 'assistant', wire: JSON.stringify(wire), usage: reply.usage }]);
      await store.insertActions(conversation.id, rows);
      await store.updateConversation(conversation.id, {});

      const stored = this.messages.at(-1)!;
      const now = this.now();
      const actionRows = rows.map((row) => ({ ...row, createdAt: now, result: row.result ?? null }) as ActionRow);
      yield { type: 'message', message: messageView(stored, actionRows)! };
      if (reply.toolCalls.length === 0) return;

      const pending = rows.filter((row) => row.status === 'pending');
      if (pending.length) {
        yield { type: 'actions', actions: pending.map((row) => actionView(row as ActionRow)) };
        return;
      }
      await this.closeRound({ seq, calls: reply.toolCalls });
    }
    yield { type: 'error', message: `Stopped after ${MAX_ROUNDS} steps. Ask again to continue.` };
  }

  /** Finishes a round nobody can confirm any more so the history stays valid. */
  async settleStaleRound() {
    const round = openRound(this.messages);
    if (!round) return;
    const { store, conversation } = this.deps;
    const now = this.now().getTime();
    const actions = (await store.actions(conversation.id)).filter((action) => action.messageSeq === round.seq);
    const live = actions.some((action) => (action.status === 'pending' && action.createdAt.getTime() > now - ACTION_TTL_MS)
      || (action.status === 'applying' && action.updatedAt.getTime() > now - APPLYING_STALE_MS));
    if (live) throw new HttpError(409, 'Confirm or cancel the pending changes first');
    await store.closeStale(conversation.id, round.seq, RESULTS, new Date(now - APPLYING_STALE_MS));
    await this.closeRound(round);
  }

  /** Applies the decisions and returns the round's write actions as they ended up. */
  async resolve(decisions: AssistantDecision[]): Promise<AssistantAction[]> {
    const round = openRound(this.messages);
    const { store, conversation } = this.deps;
    const actions = round ? (await store.actions(conversation.id)).filter((action) => action.messageSeq === round.seq) : [];
    const pending = actions.filter((action) => action.status === 'pending');
    if (!round || pending.length === 0) throw new HttpError(409, 'There is nothing to confirm');

    const cutoff = new Date(this.now().getTime() - ACTION_TTL_MS);
    if (pending.some((action) => action.createdAt <= cutoff)) {
      throw new HttpError(410, 'These changes expired. Send a new message to start again.');
    }
    const decided = new Map(decisions.map(({ toolCallId, decision }) => [toolCallId, decision]));
    if (decided.size !== decisions.length || decided.size !== pending.length
      || pending.some((action) => !decided.has(action.toolCallId))) {
      throw new HttpError(400, 'Decide on every pending change, once each');
    }

    const confirmed = pending.filter((action) => decided.get(action.toolCallId) === 'confirm').map((action) => action.toolCallId);
    const claimed = await store.claimPending(conversation.id, round.seq, confirmed, cutoff, RESULTS.rejected);
    if (claimed.length === 0) throw new HttpError(409, 'These changes were already handled');

    for (const action of claimed.sort((a, b) => a.callIndex - b.callIndex)) {
      if (action.status !== 'applying') continue;
      const tool = TOOLS_BY_NAME.get(action.name);
      // Re-parse the stored, validated arguments: nothing from this request reaches the handler.
      const parsed = tool?.effect === 'write' ? tool.input.safeParse(JSON.parse(action.arguments)) : undefined;
      const outcome = tool && parsed?.success
        ? await this.execute(tool, parsed.data)
        : { ok: false, result: JSON.stringify({ error: 'This change can no longer be applied' }) };
      await store.finishAction(action.id, outcome.ok ? 'applied' : 'failed', outcome.result);
    }
    await this.closeRound(round);
    return (await store.actions(conversation.id))
      .filter((action) => action.messageSeq === round.seq && action.effect === 'write')
      .map(actionView);
  }
}

/* ------------------------------------------------------------------ */
/* Entry points                                                         */
/* ------------------------------------------------------------------ */

/** Checks run before streaming starts so failures surface as HTTP errors. */
export async function startMessage(deps: TurnDeps, text: string, context: AssistantClientContext) {
  const turn = new Turn(deps, await deps.store.messages(deps.conversation.id));
  await turn.settleStaleRound();
  await turn.append([{ role: 'user', wire: JSON.stringify({ role: 'user', content: userMessageContent(text, context) } satisfies WireMessage) }]);
  if (!deps.conversation.title) await deps.store.updateConversation(deps.conversation.id, { title: text.replace(/\s+/g, ' ').slice(0, 80) });
  const userMessage = messageView(turn.messages.at(-1)!, [])!;

  return (async function* () {
    yield { type: 'user', message: userMessage } satisfies AssistantStreamEvent;
    yield* turn.run();
  })();
}

export async function startResolve(deps: TurnDeps, decisions: AssistantDecision[]) {
  const turn = new Turn(deps, await deps.store.messages(deps.conversation.id));
  const actions = await turn.resolve(decisions);

  return (async function* () {
    yield { type: 'actions', actions } satisfies AssistantStreamEvent;
    yield* turn.run();
  })();
}

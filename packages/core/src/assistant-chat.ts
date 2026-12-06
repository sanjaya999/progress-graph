/** Client-side assistant state shared by web and mobile: NDJSON parsing, the chat reducer and text cleanup. */
import type {
  AssistantAction,
  AssistantClientContext,
  AssistantConversationDetail,
  AssistantMessage,
  AssistantStreamEvent,
} from './assistant';

/** Splits a streamed NDJSON body into events. Lines may arrive split across chunks. */
export class NdjsonParser {
  private buffer = '';

  push(text: string): AssistantStreamEvent[] {
    this.buffer += text;
    const lines = this.buffer.split('\n');
    this.buffer = lines.pop() ?? '';
    return lines.flatMap(parseLine);
  }

  end(): AssistantStreamEvent[] {
    const rest = this.buffer;
    this.buffer = '';
    return parseLine(rest);
  }
}

function parseLine(line: string): AssistantStreamEvent[] {
  if (!line.trim()) return [];
  try {
    const event = JSON.parse(line) as AssistantStreamEvent;
    return typeof event?.type === 'string' ? [event] : [];
  } catch {
    return [];
  }
}

/** The phone's civil date, time and UTC offset, sent with each message. */
export function clientContext(now = new Date()): AssistantClientContext {
  const pad = (value: number) => String(value).padStart(2, '0');
  return {
    dateKey: `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`,
    time: `${pad(now.getHours())}:${pad(now.getMinutes())}`,
    utcOffsetMinutes: -now.getTimezoneOffset(),
  };
}

export interface ChatState {
  messages: AssistantMessage[];
  /** Reply text streaming in right now. */
  draft: string;
  /** Captions for reads made during this turn. */
  activity: string[];
  /** Changes waiting for Confirm or Cancel. */
  pending: AssistantAction[];
  busy: boolean;
  error: string | null;
}

export const EMPTY_CHAT: ChatState = { messages: [], draft: '', activity: [], pending: [], busy: false, error: null };

export function chatFromDetail(detail: Pick<AssistantConversationDetail, 'messages' | 'pendingActions'>): ChatState {
  return { ...EMPTY_CHAT, messages: detail.messages, pending: detail.pendingActions };
}

export type ChatEvent = AssistantStreamEvent | { type: 'start' } | { type: 'failed'; message: string };

function upsertMessage(messages: AssistantMessage[], message: AssistantMessage) {
  const index = messages.findIndex((existing) => existing.seq === message.seq);
  return index === -1 ? [...messages, message] : messages.map((existing, at) => (at === index ? message : existing));
}

/** Updates the statuses shown under the message that made each call. */
function withStatuses(messages: AssistantMessage[], actions: AssistantAction[]) {
  const byId = new Map(actions.map((action) => [action.toolCallId, action]));
  let remaining = byId.size;
  const updated = [...messages];
  for (let index = updated.length - 1; index >= 0 && remaining > 0; index -= 1) {
    const message = updated[index];
    if (!message.actions.some((action) => byId.has(action.toolCallId))) continue;
    updated[index] = {
      ...message,
      actions: message.actions.map((action) => {
        const next = byId.get(action.toolCallId);
        if (!next) return action;
        remaining -= 1;
        return next;
      }),
    };
  }
  return updated;
}

export function chatReducer(state: ChatState, event: ChatEvent): ChatState {
  switch (event.type) {
    case 'start':
      return { ...state, busy: true, error: null, draft: '', activity: [] };
    case 'user':
      return { ...state, messages: upsertMessage(state.messages, event.message) };
    case 'delta':
      return { ...state, draft: state.draft + event.text };
    case 'tool':
      return { ...state, activity: [...state.activity, event.summary] };
    case 'message':
      return { ...state, messages: upsertMessage(state.messages, event.message), draft: '', activity: [] };
    case 'actions':
      return {
        ...state,
        messages: withStatuses(state.messages, event.actions),
        pending: event.actions.filter((action) => action.status === 'pending'),
      };
    case 'error':
    case 'failed':
      return { ...state, error: event.message };
    case 'done':
      return { ...state, busy: false, draft: '', activity: [] };
  }
}

/**
 * Replies are asked for in plain text, but models slip into markdown. Strip the
 * common marks so they never show as literal asterisks and hashes.
 */
export function plainText(text: string): string {
  return text
    .replace(/```[a-z]*\n?([\s\S]*?)```/gi, '$1')
    .replace(/^\s{0,3}#{1,6}\s+/gm, '')
    .replace(/^(\s*)[-*+]\s+/gm, '$1• ')
    .replace(/(\*\*|__)(.+?)\1/g, '$2')
    .replace(/(^|[^\w*])\*(?!\s)([^*\n]+?)\*(?!\w)/g, '$1$2')
    .replace(/`([^`\n]+)`/g, '$1')
    .replace(/\[([^\]\n]+)\]\((https?:[^)\s]+)\)/g, '$1 ($2)')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

/** Label for the share of prompt tokens served from cache. */
export function cacheRateLabel(rate: number | null): string {
  return rate === null ? 'No replies yet' : `${Math.round(rate * 100)}% of prompt tokens from cache`;
}

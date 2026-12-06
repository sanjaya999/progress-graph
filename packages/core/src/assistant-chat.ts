/** Client-side assistant state shared by web and mobile: NDJSON parsing, the chat reducer and text cleanup. */
import type {
  AssistantAction,
  AssistantClientContext,
  AssistantConversationDetail,
  AssistantImage,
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

export type ChatEvent =
  | AssistantStreamEvent
  | { type: 'start' }
  | { type: 'failed'; message: string }
  /** The person's message, shown at once while the server stores it. */
  | { type: 'local'; text: string; at: string; images?: AssistantImage[] }
  /** The person stopped the reply: what streamed so far stays on screen. */
  | { type: 'stopped'; at: string };

/** Local messages use negative sequence numbers until the server's copy replaces them. */
const isLocal = (message: AssistantMessage) => message.seq < 0;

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
    case 'local':
      return {
        ...state,
        error: null,
        messages: [
          ...state.messages,
          {
            seq: -(state.messages.filter(isLocal).length + 1),
            role: 'user',
            text: event.text,
            createdAt: event.at,
            actions: [],
            ...(event.images?.length ? { images: event.images } : {}),
          },
        ],
      };
    case 'user': {
      // The server's copy replaces the local one with the same text and photo count; an unsent one stays.
      const photos = (message: AssistantMessage) => message.images?.length ?? 0;
      const local = state.messages.findIndex((message) => isLocal(message) && message.role === 'user'
        && message.text.trim() === event.message.text.trim() && photos(message) === photos(event.message));
      if (local === -1) return { ...state, messages: upsertMessage(state.messages, event.message) };
      // The photos already on screen stay, so they don't load again from the server.
      const { images } = state.messages[local];
      const stored = images ? { ...event.message, images } : event.message;
      return { ...state, messages: upsertMessage(state.messages.filter((_, index) => index !== local), stored) };
    }
    case 'stopped':
      return state.draft.trim()
        ? {
            ...state,
            draft: '',
            activity: [],
            messages: [
              ...state.messages,
              { seq: -(state.messages.filter(isLocal).length + 1), role: 'assistant', text: state.draft, createdAt: event.at, actions: [] },
            ],
          }
        : { ...state, draft: '', activity: [] };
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

/** A run of reply text with one style. */
export interface ChatSpan {
  text: string;
  bold?: boolean;
  italic?: boolean;
  code?: boolean;
}

/** One block of a reply, in the small Markdown subset the chat renders. */
export type ChatBlock =
  | { type: 'paragraph'; spans: ChatSpan[] }
  | { type: 'heading'; spans: ChatSpan[] }
  | { type: 'bullet'; spans: ChatSpan[]; depth: number }
  | { type: 'ordered'; spans: ChatSpan[]; marker: string; depth: number }
  | { type: 'code'; text: string };

const INLINE = /(\*\*[^*\n]+?\*\*|__[^_\n]+?__|`[^`\n]+`|\*(?!\s)[^*\n]+?\*(?!\w)|\[[^\]\n]+\]\([^)\s]+\))/g;

/** Bold, italic, inline code and links; anything unmatched stays literal. */
export function chatSpans(line: string): ChatSpan[] {
  const spans: ChatSpan[] = [];
  let last = 0;
  for (const match of line.matchAll(INLINE)) {
    const token = match[0];
    const at = match.index ?? 0;
    if (at > last) spans.push({ text: line.slice(last, at) });
    if (token.startsWith('**') || token.startsWith('__')) spans.push({ text: token.slice(2, -2), bold: true });
    else if (token.startsWith('`')) spans.push({ text: token.slice(1, -1), code: true });
    else if (token.startsWith('[')) spans.push({ text: token.slice(1, token.indexOf('](')) });
    else spans.push({ text: token.slice(1, -1), italic: true });
    last = at + token.length;
  }
  if (last < line.length) spans.push({ text: line.slice(last) });
  return spans.filter((span) => span.text.length > 0);
}

/**
 * Splits a reply into blocks. Lines inside a paragraph join with a space, as in
 * Markdown. While a reply streams, a dangling `**` or backtick is hidden so
 * half-written marks never flash on screen.
 */
export function chatBlocks(text: string, { streaming = false } = {}): ChatBlock[] {
  let source = text.replace(/\r\n?/g, '\n');
  if (streaming) {
    if ((source.match(/\*\*/g)?.length ?? 0) % 2 === 1) source = source.replace(/\*\*(?!.*\*\*)/s, '');
    if ((source.match(/`/g)?.length ?? 0) % 2 === 1) source = source.replace(/`(?!.*`)/s, '');
  }
  const blocks: ChatBlock[] = [];
  let paragraph: string[] = [];
  let code: string[] | null = null;
  const flush = () => {
    if (paragraph.length) blocks.push({ type: 'paragraph', spans: chatSpans(paragraph.join(' ')) });
    paragraph = [];
  };
  const depthOf = (indent: string) => Math.min(2, Math.floor(indent.replace(/\t/g, '  ').length / 2));

  for (const line of source.split('\n')) {
    if (code) {
      if (/^\s*```/.test(line)) {
        blocks.push({ type: 'code', text: code.join('\n') });
        code = null;
      } else code.push(line);
      continue;
    }
    if (/^\s*```/.test(line)) {
      flush();
      code = [];
      continue;
    }
    if (!line.trim()) {
      flush();
      continue;
    }
    const heading = /^\s{0,3}#{1,6}\s+(.*)$/.exec(line);
    const bullet = /^(\s*)[-*+•]\s+(.*)$/.exec(line);
    const ordered = /^(\s*)(\d{1,3})[.)]\s+(.*)$/.exec(line);
    if (heading) {
      flush();
      blocks.push({ type: 'heading', spans: chatSpans(heading[1].replace(/\s*#+\s*$/, '')) });
    } else if (bullet) {
      flush();
      blocks.push({ type: 'bullet', spans: chatSpans(bullet[2]), depth: depthOf(bullet[1]) });
    } else if (ordered) {
      flush();
      blocks.push({ type: 'ordered', spans: chatSpans(ordered[3]), marker: `${ordered[2]}.`, depth: depthOf(ordered[1]) });
    } else {
      paragraph.push(line.trim());
    }
  }
  flush();
  // An unclosed fence still shows what has streamed so far.
  if (code) blocks.push({ type: 'code', text: code.join('\n') });
  return blocks;
}

/** Label for the share of prompt tokens served from cache. */
export function cacheRateLabel(rate: number | null): string {
  return rate === null ? 'No replies yet' : `${Math.round(rate * 100)}% of prompt tokens from cache`;
}

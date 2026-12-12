import { chatFromDetail, chatReducer, EMPTY_CHAT } from '@progress-graph/core';
import type { AssistantDecision, AssistantStreamEvent, ChatEvent, ChatState } from '@progress-graph/core';
import { useCallback, useEffect, useReducer, useRef, useState } from 'react';

import { api, errorMessage } from '../../lib/api';
import { haptics } from '../../lib/haptics';
import { syncReminders } from '../../lib/notifications';
import { refreshWidgets } from '../../widgets/refreshWidgets';
import type { ChatPhoto } from './photos';

type Action = ChatEvent | { type: 'load'; state: ChatState };

function reducer(state: ChatState, action: Action): ChatState {
  return action.type === 'load' ? action.state : chatReducer(state, action);
}

/** One conversation: loads its history, sends messages and resolves proposed changes, streaming the replies. */
export function useAssistantChat(initialId: string | undefined) {
  const [conversationId, setConversationId] = useState(initialId);
  const [state, dispatch] = useReducer(reducer, EMPTY_CHAT);
  const [loading, setLoading] = useState(Boolean(initialId));
  const abort = useRef<AbortController | null>(null);

  // Streamed text arrives in many small pieces; it is drawn at most once per frame.
  const buffered = useRef('');
  const frame = useRef<number | null>(null);
  const flushText = useCallback(() => {
    if (frame.current !== null) cancelAnimationFrame(frame.current);
    frame.current = null;
    if (!buffered.current) return;
    const text = buffered.current;
    buffered.current = '';
    dispatch({ type: 'delta', text });
  }, []);

  // Mounted once per conversation: the screen keys this hook's owner by conversation.
  useEffect(() => {
    if (!initialId) return;
    let active = true;
    api.assistant.conversation(initialId).then(
      (detail) => active && dispatch({ type: 'load', state: chatFromDetail(detail) }),
      (error: unknown) => active && dispatch({ type: 'failed', message: errorMessage(error) }),
    ).finally(() => active && setLoading(false));
    return () => {
      active = false;
    };
  }, [initialId]);

  useEffect(() => () => {
    abort.current?.abort();
    if (frame.current !== null) cancelAnimationFrame(frame.current);
  }, []);

  const stream = useCallback(async (run: (id: string, onEvent: (event: AssistantStreamEvent) => void, signal: AbortSignal) => Promise<void>, id: string) => {
    const controller = new AbortController();
    abort.current = controller;
    dispatch({ type: 'start' });
    let applied = false;
    try {
      await run(id, (event) => {
        if (controller.signal.aborted) return;
        if (event.type === 'delta') {
          buffered.current += event.text;
          frame.current ??= requestAnimationFrame(flushText);
          return;
        }
        flushText();
        if (event.type === 'actions' && event.actions.some((action) => action.status === 'applied')) applied = true;
        if (event.type === 'actions' && event.actions.some((action) => action.status === 'pending')) haptics.tap();
        dispatch(event);
      }, controller.signal);
    } catch (error) {
      if (!controller.signal.aborted) dispatch({ type: 'failed', message: errorMessage(error) });
    } finally {
      flushText();
      if (abort.current === controller) abort.current = null;
      dispatch({ type: 'done' });
    }
    if (applied) {
      haptics.success();
      refreshWidgets();
      syncReminders().catch(() => {});
    }
  }, [flushText]);

  const send = useCallback(async (text: string, photos: ChatPhoto[] = []) => {
    let id = conversationId;
    if (!id) {
      dispatch({ type: 'start' });
      try {
        id = (await api.assistant.createConversation()).conversation.id;
      } catch (error) {
        dispatch({ type: 'failed', message: errorMessage(error) });
        dispatch({ type: 'done' });
        return undefined;
      }
      setConversationId(id);
    }
    // On screen before streaming begins, so sending feels instant once a conversation exists.
    dispatch({ type: 'local', text, at: new Date().toISOString(), images: photos.map(({ uri }) => ({ url: uri })) });
    const images = photos.map(({ image }) => image);
    await stream((target, onEvent, signal) => api.assistant.send(target, { text, images }, onEvent, signal), id);
    return id;
  }, [conversationId, stream]);

  const resolve = useCallback((decisions: AssistantDecision[]) => {
    if (!conversationId) return Promise.resolve();
    return stream((target, onEvent, signal) => api.assistant.resolve(target, decisions, onEvent, signal), conversationId);
  }, [conversationId, stream]);

  /** Stops the reply on screen. What the server already stored shows when the chat is reopened. */
  const stop = useCallback(() => {
    if (!abort.current) return;
    abort.current.abort();
    flushText();
    dispatch({ type: 'stopped', at: new Date().toISOString() });
    haptics.tap();
  }, [flushText]);

  return { conversationId, state, loading, send, resolve, stop };
}

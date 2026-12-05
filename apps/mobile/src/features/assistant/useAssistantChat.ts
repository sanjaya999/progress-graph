import type { AssistantDecision, AssistantStreamEvent } from '@progress-graph/core';
import { useCallback, useEffect, useReducer, useRef, useState } from 'react';

import { api, errorMessage } from '../../lib/api';
import { chatFromDetail, chatReducer, EMPTY_CHAT } from '../../lib/assistantChat';
import type { ChatEvent, ChatState } from '../../lib/assistantChat';
import { haptics } from '../../lib/haptics';
import { syncReminders } from '../../lib/notifications';
import { refreshWidgets } from '../../widgets/refreshWidgets';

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

  useEffect(() => () => abort.current?.abort(), []);

  const stream = useCallback(async (run: (id: string, onEvent: (event: AssistantStreamEvent) => void, signal: AbortSignal) => Promise<void>, id: string) => {
    const controller = new AbortController();
    abort.current = controller;
    dispatch({ type: 'start' });
    let applied = false;
    try {
      await run(id, (event) => {
        if (event.type === 'actions' && event.actions.some((action) => action.status === 'applied')) applied = true;
        if (event.type === 'actions' && event.actions.some((action) => action.status === 'pending')) haptics.tap();
        dispatch(event);
      }, controller.signal);
    } catch (error) {
      if (!controller.signal.aborted) dispatch({ type: 'failed', message: errorMessage(error) });
    } finally {
      if (!controller.signal.aborted) dispatch({ type: 'done' });
    }
    if (applied) {
      haptics.success();
      refreshWidgets();
      syncReminders().catch(() => {});
    }
  }, []);

  const send = useCallback(async (text: string) => {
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
    await stream((target, onEvent, signal) => api.assistant.send(target, text, onEvent, signal), id);
    return id;
  }, [conversationId, stream]);

  const resolve = useCallback((decisions: AssistantDecision[]) => {
    if (!conversationId) return Promise.resolve();
    return stream((target, onEvent, signal) => api.assistant.resolve(target, decisions, onEvent, signal), conversationId);
  }, [conversationId, stream]);

  return { conversationId, state, loading, send, resolve };
}

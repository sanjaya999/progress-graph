'use client';

import { chatFromDetail, chatReducer, EMPTY_CHAT } from '@progress-graph/core';
import type { AssistantDecision, AssistantStreamEvent, ChatEvent, ChatState } from '@progress-graph/core';
import { useCallback, useEffect, useReducer, useRef, useState } from 'react';
import { api, errorMessage } from '@/lib/api-client';
import { invalidate } from '@/lib/use-api';

type Action = ChatEvent | { type: 'load'; state: ChatState };

function reducer(state: ChatState, action: Action): ChatState {
  return action.type === 'load' ? action.state : chatReducer(state, action);
}

type Stream = (id: string, onEvent: (event: AssistantStreamEvent) => void, signal: AbortSignal) => Promise<void>;

/**
 * One conversation: loads its history, sends messages and resolves proposed
 * changes, streaming the replies. Mount a fresh instance (by `key`) per conversation.
 */
export function useAssistantChat(initialId: string | undefined, onCreated: (id: string) => void) {
  const [conversationId, setConversationId] = useState(initialId);
  const [state, dispatch] = useReducer(reducer, EMPTY_CHAT);
  const [loading, setLoading] = useState(Boolean(initialId));
  const abort = useRef<AbortController | null>(null);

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

  const stream = useCallback(async (run: Stream, id: string) => {
    const controller = new AbortController();
    abort.current = controller;
    dispatch({ type: 'start' });
    let applied = false;
    try {
      await run(id, (event) => {
        if (event.type === 'actions' && event.actions.some((action) => action.status === 'applied')) applied = true;
        dispatch(event);
      }, controller.signal);
    } catch (error) {
      if (!controller.signal.aborted) dispatch({ type: 'failed', message: errorMessage(error) });
    } finally {
      if (!controller.signal.aborted) dispatch({ type: 'done' });
    }
    // Confirmed changes can touch any screen; refresh whatever is mounted.
    if (applied) void invalidate('');
    void invalidate('assistant:conversations');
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
        return;
      }
      setConversationId(id);
      onCreated(id);
    }
    await stream((target, onEvent, signal) => api.assistant.send(target, text, onEvent, signal), id);
  }, [conversationId, onCreated, stream]);

  const resolve = useCallback(async (decisions: AssistantDecision[]) => {
    if (conversationId) await stream((target, onEvent, signal) => api.assistant.resolve(target, decisions, onEvent, signal), conversationId);
  }, [conversationId, stream]);

  return { state, loading, send, resolve };
}

import { EMPTY_CHAT } from '@progress-graph/core';
import type { AssistantMessage } from '@progress-graph/core';
import { useFocusEffect } from 'expo-router';
import { useCallback, useRef, useState } from 'react';
import { vaultOcr } from '../../../modules/vault-ocr';
import { api } from '../../lib/api';
import { todayKey } from '../../lib/format';
import { chatPrompt } from '../../lib/localPrompt';
import { localFailure } from './localModel';
import type { ChatPhoto } from './photos';
import type { useAssistantChat } from './useAssistantChat';

export function useLocalChat(includeProgress: boolean): ReturnType<typeof useAssistantChat> {
  const [state, setState] = useState(EMPTY_CHAT);
  const active = useRef<symbol | null>(null);
  const generating = useRef(false);
  const stop = useCallback(() => {
    if (!active.current) return;
    active.current = null;
    if (generating.current) vaultOcr?.cancel();
    generating.current = false;
    setState((current) => ({ ...current, busy: false, error: 'Stopped.' }));
  }, []);
  useFocusEffect(useCallback(() => stop, [stop]));

  async function send(text: string, photos: ChatPhoto[] = []) {
    if (!vaultOcr || active.current) return;
    const token = Symbol();
    active.current = token;
    const user: AssistantMessage = {
      seq: state.messages.length, role: 'user', text, createdAt: new Date().toISOString(), actions: [],
      images: photos.map(({ uri }) => ({ url: uri })),
    };
    setState({ ...EMPTY_CHAT, messages: [...state.messages, user], busy: true });
    try {
      const summary = includeProgress ? await api.widgetSummary(todayKey()) : undefined;
      if (active.current !== token) return 'local';
      generating.current = true;
      const answer = await vaultOcr.generate(chatPrompt(state.messages, text, summary), photos[0]?.image.data ?? null);
      if (active.current !== token) return 'local';
      if (!answer.trim()) throw new Error('Empty reply');
      const reply: AssistantMessage = { seq: user.seq + 1, role: 'assistant', text: answer, createdAt: new Date().toISOString(), actions: [] };
      setState({ ...EMPTY_CHAT, messages: [...state.messages, user, reply] });
      return 'local';
    } catch (error) {
      if (active.current !== token) return 'local';
      setState({ ...state, error: generating.current ? localFailure(error) : 'Couldn’t read today’s progress. Switch it off to chat without records.' });
      return undefined;
    } finally {
      if (active.current === token) {
        generating.current = false;
        active.current = null;
      }
    }
  }
  return { state, send, stop, resolve: async () => {}, loading: false, conversationId: undefined };
}

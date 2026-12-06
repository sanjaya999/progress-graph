'use client';

import type { AssistantConversation } from '@progress-graph/core';
import { MessagesSquare, SquarePen, Trash2 } from 'lucide-react';
import Link from 'next/link';
import { useCallback, useState } from 'react';
import { AssistantChat } from '@/components/assistant/chat';
import { useToast } from '@/components/providers/toast-provider';
import { Button, buttonClass, IconButton } from '@/components/ui/button';
import { ConfirmDialog } from '@/components/ui/confirm';
import { ErrorNotice, Skeleton } from '@/components/ui/controls';
import { Sheet } from '@/components/ui/sheet';
import { api, errorMessage } from '@/lib/api-client';
import { cn } from '@/lib/cn';
import { useApi } from '@/lib/use-api';

function when(iso: string) {
  const date = new Date(iso);
  return date.toDateString() === new Date().toDateString()
    ? date.toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' })
    : date.toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
}

function ChatList({ conversations, activeId, onOpen, onDelete }: {
  conversations: AssistantConversation[] | undefined;
  activeId?: string;
  onOpen: (id: string) => void;
  onDelete: (conversation: AssistantConversation) => void;
}) {
  if (!conversations) return <div className="flex flex-col gap-2">{[0, 1, 2].map((index) => <Skeleton key={index} className="h-12" />)}</div>;
  if (!conversations.length) return <p className="py-4 text-sm text-ink-2">No chats yet.</p>;
  return (
    <ul className="flex flex-col gap-1">
      {conversations.map((conversation) => (
        <li key={conversation.id} className="group flex items-center gap-1">
          <button
            type="button"
            onClick={() => onOpen(conversation.id)}
            aria-current={conversation.id === activeId ? 'true' : undefined}
            className={cn(
              'flex min-w-0 flex-1 flex-col rounded-xl px-3 py-2.5 text-left transition-colors hover:bg-subtle',
              conversation.id === activeId && 'bg-subtle',
            )}
          >
            <span className="truncate text-[15px] font-semibold text-ink">{conversation.title || 'New chat'}</span>
            <span className="num text-[13px] text-ink-2">{when(conversation.updatedAt)}</span>
          </button>
          <IconButton label="Delete chat" size="sm" onClick={() => onDelete(conversation)} className="opacity-70 hover:opacity-100">
            <Trash2 className="size-4" aria-hidden />
          </IconButton>
        </li>
      ))}
    </ul>
  );
}

export default function AssistantPage() {
  const toast = useToast();
  const settings = useApi('assistant:settings', api.assistant.settings);
  const list = useApi('assistant:conversations', api.assistant.conversations);
  const [session, setSession] = useState<{ key: number; id?: string }>({ key: 0 });
  const [activeId, setActiveId] = useState<string>();
  const [showList, setShowList] = useState(false);
  const [deleting, setDeleting] = useState<AssistantConversation | null>(null);

  const open = (id?: string) => {
    setSession((current) => ({ key: current.key + 1, id }));
    setActiveId(id);
    setShowList(false);
  };
  const onCreated = useCallback((id: string) => setActiveId(id), []);

  async function remove(conversation: AssistantConversation) {
    try {
      await api.assistant.removeConversation(conversation.id);
      list.mutate((current) => current && { conversations: current.conversations.filter((row) => row.id !== conversation.id) });
      if (conversation.id === activeId) open();
    } catch (error) {
      toast(errorMessage(error), { tone: 'error' });
      throw error;
    }
  }

  const chats = (
    <ChatList conversations={list.data?.conversations} activeId={activeId} onOpen={open} onDelete={setDeleting} />
  );
  const configured = settings.data?.settings.configured;

  return (
    <div className="flex h-[calc(100dvh-11rem-env(safe-area-inset-top)-env(safe-area-inset-bottom))] gap-10 md:h-[calc(100dvh-11rem)]">
      <aside className="hidden w-[260px] shrink-0 flex-col gap-4 overflow-y-auto lg:flex">
        <Button variant="secondary" icon={<SquarePen className="size-4" aria-hidden />} onClick={() => open()}>New chat</Button>
        {chats}
      </aside>

      <div className="mx-auto flex min-w-0 max-w-3xl flex-1 flex-col">
        <header className="flex items-center justify-between gap-3 pb-4">
          <h1 className="text-[28px] font-bold tracking-[-0.03em] md:text-[32px]">Assistant</h1>
          <div className="flex items-center gap-1 lg:hidden">
            <IconButton label="Chats" tone="subtle" onClick={() => setShowList(true)}><MessagesSquare className="size-5" aria-hidden /></IconButton>
            <IconButton label="New chat" tone="subtle" onClick={() => open()}><SquarePen className="size-5" aria-hidden /></IconButton>
          </div>
        </header>
        {settings.error && configured === undefined ? (
          <ErrorNotice message={errorMessage(settings.error)} onRetry={settings.reload} />
        ) : configured === undefined ? (
          <Skeleton className="h-40" />
        ) : configured ? (
          <AssistantChat key={session.key} initialId={session.id} onCreated={onCreated} />
        ) : (
          <div className="m-auto flex max-w-md flex-col items-center gap-5 py-12 text-center">
            <h2 className="text-[26px] font-bold tracking-[-0.02em]">Connect a model</h2>
            <p className="text-[15px] text-ink-2">
              The assistant reads your goals, check-ins, nutrition, gym and weight, and proposes changes you confirm.
              Bring any OpenAI-compatible provider and your own API key.
            </p>
            <Link href="/profile#assistant" className={buttonClass('primary', 'lg')}>Connect a model</Link>
          </div>
        )}
      </div>

      <Sheet open={showList} onClose={() => setShowList(false)} title="Chats">{chats}</Sheet>
      <ConfirmDialog
        open={deleting !== null}
        onClose={() => setDeleting(null)}
        onConfirm={() => (deleting ? remove(deleting) : undefined)}
        title="Delete this chat?"
        body={deleting?.title || 'New chat'}
      />
    </div>
  );
}

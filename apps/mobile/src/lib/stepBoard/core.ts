/**
 * Sends the phone's daily step totals for someone who joined, and holds what friends sent. No React
 * Native in here, so it is tested as it runs.
 *
 * It sends whole days again and again, and the server keeps the highest total of each. So nothing
 * has to be remembered about what arrived: after days offline the next send has all of them.
 */
import { stepBoardDays } from '@progress-graph/core';
import type { StepBoard } from '@progress-graph/core';

/** How often steps are sent at most. */
export const SEND_EVERY_MS = 15 * 60_000;
/** After the server could not be reached. */
export const SEND_RETRY_MS = 60_000;

interface Kept {
  joined: boolean;
  /** When steps were last sent, so opening the app often does not send often. */
  sentAt: number;
}

export interface StepBoardState {
  /** The last answer. Stays on screen while the server cannot be reached. */
  board: StepBoard | null;
  /** `missing`: this server is older than the list. */
  status: 'loading' | 'ready' | 'failed' | 'missing';
}

export interface StepBoardDeps {
  now: () => number;
  /** The phone's local day. */
  today: () => string;
  load: (account: string) => Promise<Kept | null>;
  save: (account: string, kept: Kept) => Promise<void>;
  /** The step counter's totals by local day, or null on a phone that counts none. */
  countedSteps: (account: string) => Promise<Record<string, number> | null>;
  server: {
    read: (dateKey: string) => Promise<StepBoard>;
    join: (dateKey: string) => Promise<unknown>;
    leave: () => Promise<unknown>;
    send: (days: Record<string, number>) => Promise<{ joined: boolean }>;
  };
}

const LOADING: StepBoardState = { board: null, status: 'loading' };
const statusOf = (error: unknown) => (error as { status?: unknown } | null)?.status;

export function createStepBoard(deps: StepBoardDeps) {
  const listeners = new Set<() => void>();
  let account: string | null = null;
  let state = LOADING;
  let kept: Kept | null = null;
  let retryAt = 0;
  let sending: Promise<void> | null = null;

  function show(next: StepBoardState) {
    state = next;
    listeners.forEach((listener) => listener());
  }

  async function keep(id: string, patch: Partial<Kept>) {
    if (account !== id) return;
    kept = { joined: false, sentAt: 0, ...kept, ...patch };
    await deps.save(id, kept);
  }

  async function known(id: string): Promise<Kept | null> {
    if (!kept) {
      const loaded = await deps.load(id);
      if (account === id) kept ??= loaded;
    }
    return account === id ? kept : null;
  }

  async function trySend(now: boolean) {
    const id = account;
    if (!id) return;
    const mine = await known(id);
    if (!mine?.joined) return;
    const time = deps.now();
    // A clock set back must not stop it for good.
    if (!now && (Math.abs(time - mine.sentAt) < SEND_EVERY_MS || time < retryAt)) return;
    const counted = await deps.countedSteps(id);
    if (!counted || account !== id) return;
    const days = stepBoardDays(counted, deps.today());
    if (Object.keys(days).length === 0) return;
    try {
      const { joined } = await deps.server.send(days);
      await keep(id, { joined, sentAt: time });
    } catch (error) {
      if (statusOf(error) === 0) retryAt = time + SEND_RETRY_MS;
      else await keep(id, { sentAt: time });
    }
  }

  const board = {
    getState: () => state,
    subscribe(listener: () => void) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },

    /** Whose steps these are, or null when nobody is signed in. */
    attach(id: string | null) {
      if (account === id) return;
      account = id;
      kept = null;
      retryAt = 0;
      show(LOADING);
    },

    /** Call whenever the app opens or the server answers. Mostly does nothing. */
    send(now = false): Promise<void> {
      if (sending && !now) return sending;
      const run = (sending ?? Promise.resolve()).then(() => trySend(now)).catch(() => {});
      sending = run;
      return run.finally(() => {
        if (sending === run) sending = null;
      });
    },

    async refresh(): Promise<void> {
      const id = account;
      if (!id) return;
      try {
        const next = await deps.server.read(deps.today());
        if (account !== id) return;
        show({ board: next, status: 'ready' });
        const mine = await known(id);
        // Joined or left on another phone.
        if ((mine?.joined ?? false) !== next.joined) await keep(id, { joined: next.joined });
      } catch (error) {
        if (account === id) show({ board: state.board, status: statusOf(error) === 404 ? 'missing' : 'failed' });
      }
    },

    /** Rejects when the server refuses or cannot be reached. */
    async join(): Promise<void> {
      const id = account;
      if (!id) return;
      await deps.server.join(deps.today());
      await keep(id, { joined: true });
      await board.send(true);
      await board.refresh();
    },

    async leave(): Promise<void> {
      const id = account;
      if (!id) return;
      await deps.server.leave();
      await keep(id, { joined: false, sentAt: 0 });
      if (account === id) show({ board: { joined: false, thisWeek: [], lastWeek: [] }, status: 'ready' });
    },
  };
  return board;
}

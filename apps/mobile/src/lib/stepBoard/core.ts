/**
 * Sends the phone's daily step totals, and holds what friends sent. It starts by itself on a phone
 * that counts steps, until the person turns it off. No React Native in here, so it is tested as it runs.
 *
 * It sends whole days again and again, and the server keeps the highest total of each. So nothing
 * has to be remembered about what arrived: after days offline the next send has all of them.
 */
import { stepBoardDays } from '@progress-graph/core';
import type { GlobalStepBoard, ReportReason, StepBoard } from '@progress-graph/core';

/** How often steps are sent at most. */
export const SEND_EVERY_MS = 15 * 60_000;
/** After the server could not be reached. */
export const SEND_RETRY_MS = 60_000;

interface Kept {
  joined: boolean;
  /** This person turned it off, so it must not start by itself again. */
  left: boolean;
  /** The app put this person on the list of everyone, or found that they do not want it. Asked once. */
  asked: boolean;
  /** When steps were last sent, so opening the app often does not send often. */
  sentAt: number;
}

export interface StepBoardState {
  /** The last answer. Stays on screen while the server cannot be reached. */
  board: StepBoard | null;
  /** `missing`: this server is older than the list. */
  status: 'loading' | 'ready' | 'failed' | 'missing';
  everyone: GlobalStepBoard | null;
  everyoneStatus: StepBoardState['status'];
}

interface Joined {
  joined: boolean;
  /** On the list of everyone. An older server does not say. */
  isShown?: boolean;
}

export interface StepBoardDeps {
  now: () => number;
  /** The phone's local day. */
  today: () => string;
  load: (account: string) => Promise<Partial<Kept> | null>;
  save: (account: string, kept: Kept) => Promise<void>;
  /** The step counter's totals by local day, or null on a phone that counts none. */
  countedSteps: (account: string) => Promise<Record<string, number> | null>;
  /** Strangers can see this person's steps from now on, and nobody tapped anything. */
  onShown: () => void;
  server: {
    read: (dateKey: string) => Promise<StepBoard>;
    readEveryone: (dateKey: string) => Promise<GlobalStepBoard>;
    /** `auto` changes nothing for someone who turned it off, also on another phone. */
    join: (dateKey: string, options: { auto?: true; global: boolean }) => Promise<Joined>;
    leave: () => Promise<unknown>;
    report: (body: { row: string; reason: ReportReason; note?: string }) => Promise<unknown>;
    send: (days: Record<string, number>) => Promise<{ joined: boolean }>;
  };
}

const LOADING: StepBoardState = { board: null, status: 'loading', everyone: null, everyoneStatus: 'loading' };
const EMPTY = { thisWeek: [], lastWeek: [] };
const statusOf = (error: unknown) => (error as { status?: unknown } | null)?.status;

export function createStepBoard(deps: StepBoardDeps) {
  const listeners = new Set<() => void>();
  let account: string | null = null;
  let state = LOADING;
  let kept: Kept | null = null;
  let retryAt = 0;
  let sending: Promise<void> | null = null;

  function show(next: Partial<StepBoardState>) {
    state = { ...state, ...next };
    listeners.forEach((listener) => listener());
  }

  async function keep(id: string, patch: Partial<Kept>) {
    if (account !== id) return;
    kept = { joined: false, left: false, asked: false, sentAt: 0, ...kept, ...patch };
    await deps.save(id, kept);
  }

  async function known(id: string): Promise<Kept | null> {
    if (!kept) {
      const loaded = await deps.load(id);
      // Before `left` was kept, only someone who had left was noted as not joined.
      if (account === id && loaded) kept ??= { joined: false, left: !loaded.joined, asked: false, sentAt: 0, ...loaded };
    }
    return account === id ? kept : null;
  }

  async function trySend(now: boolean) {
    const id = account;
    if (!id) return;
    const mine = await known(id);
    if (account !== id || mine?.left) return;
    const time = deps.now();
    // A clock set back must not stop it for good. Being asked about both lists does not wait.
    if (!now && ((mine?.asked && Math.abs(time - mine.sentAt) < SEND_EVERY_MS) || time < retryAt)) return;
    const counted = await deps.countedSteps(id);
    if (!counted || account !== id) return;
    const days = stepBoardDays(counted, deps.today());
    try {
      if (!mine?.joined || !mine.asked) {
        const { joined, isShown } = await deps.server.join(deps.today(), { auto: true, global: true });
        await keep(id, { joined, left: !joined, asked: true });
        if (!joined || account !== id) return;
        if (isShown) deps.onShown();
      }
      if (Object.keys(days).length === 0) return;
      const { joined } = await deps.server.send(days);
      await keep(id, { joined, sentAt: time });
    } catch (error) {
      // 409: no profile yet, which can change any minute.
      if (statusOf(error) === 0 || statusOf(error) === 409) retryAt = time + SEND_RETRY_MS;
      else {
        retryAt = time + SEND_EVERY_MS;
        await keep(id, { sentAt: time });
      }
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
        if ((mine?.joined ?? false) !== next.joined) await keep(id, { joined: next.joined, ...(next.joined ? { left: false } : {}) });
      } catch (error) {
        if (account === id) show({ status: statusOf(error) === 404 ? 'missing' : 'failed' });
      }
    },

    async refreshEveryone(): Promise<void> {
      const id = account;
      if (!id) return;
      try {
        const everyone = await deps.server.readEveryone(deps.today());
        if (account === id) show({ everyone, everyoneStatus: 'ready' });
      } catch (error) {
        // An older server does not know this list, and says so with 400.
        const isOlder = statusOf(error) === 400 || statusOf(error) === 404;
        if (account === id) show({ everyoneStatus: isOlder ? 'missing' : 'failed' });
      }
    },

    /** On or off the list of everyone. Friends still see the steps. */
    async setShown(isShown: boolean): Promise<void> {
      const id = account;
      if (!id) return;
      await deps.server.join(deps.today(), { global: isShown });
      await keep(id, { joined: true, left: false, asked: true });
      if (!isShown && account === id) show({ everyone: { isShown, ...EMPTY } });
      await board.refreshEveryone();
    },

    /** Rejects when the server refuses or cannot be reached. */
    async join(): Promise<void> {
      const id = account;
      if (!id) return;
      await deps.server.join(deps.today(), { global: true });
      await keep(id, { joined: true, left: false, asked: true });
      await board.send(true);
      await Promise.all([board.refresh(), board.refreshEveryone()]);
    },

    /** `row` is what the list gave for this stranger. The server leaves them out for this person from now on. */
    async report(row: string, reason: ReportReason, note: string): Promise<void> {
      await deps.server.report({ row, reason, ...(note.trim() ? { note: note.trim() } : {}) });
      await board.refreshEveryone();
    },

    async leave(): Promise<void> {
      const id = account;
      if (!id) return;
      await deps.server.leave();
      await keep(id, { joined: false, left: true, sentAt: 0 });
      if (account === id) show({ board: { joined: false, ...EMPTY }, status: 'ready', everyone: { isShown: false, ...EMPTY } });
    },
  };
  return board;
}

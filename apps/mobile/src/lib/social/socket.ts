/** One WebSocket kept open while wanted: a fresh ticket for each try, jittered backoff and a heartbeat. */
import type { LiveClientEvent, LiveServerEvent } from '@progress-graph/core';

export interface SocketLike {
  onopen: ((event: never) => void) | null;
  onmessage: ((event: { data?: unknown }) => void) | null;
  onclose: ((event: never) => void) | null;
  onerror: ((event: never) => void) | null;
  send(data: string): void;
  close(): void;
}

export interface LiveSocketDeps {
  /** A new address; its ticket works once. */
  address(): Promise<string>;
  open(url: string): SocketLike;
  onEvent(event: LiveServerEvent): void;
  onState(connected: boolean): void;
  schedule(delayMs: number, task: () => void): () => void;
  random(): number;
  now(): number;
}

const PING_MS = 25_000;
const PONG_MS = 10_000;
/** Longer than a ticket takes to arrive on a slow connection. */
const OPEN_MS = 20_000;
const BACKOFF_MS = 1_000;
const BACKOFF_MAX_MS = 60_000;
/** A connection that lasted this long was healthy, so the next try starts from the shortest wait. */
const STABLE_MS = 15_000;

export function reconnectDelay(attempt: number, random: number): number {
  const ceiling = Math.min(BACKOFF_MS * 2 ** attempt, BACKOFF_MAX_MS);
  return ceiling / 2 + (ceiling / 2) * random;
}

export function createLiveSocket(deps: LiveSocketDeps) {
  let wanted = false;
  let socket: SocketLike | null = null;
  let connected = false;
  let attempt = 0;
  let openedAt = 0;
  /** Changes whenever a connection is given up, so its late events are ignored. */
  let generation = 0;
  let cancelTimer: (() => void) | null = null;

  function timer(delayMs: number, task: () => void) {
    cancelTimer?.();
    cancelTimer = deps.schedule(delayMs, () => {
      cancelTimer = null;
      task();
    });
  }

  function drop() {
    generation++;
    cancelTimer?.();
    cancelTimer = null;
    const old = socket;
    socket = null;
    if (old) {
      old.onopen = old.onmessage = old.onclose = old.onerror = null;
      try {
        old.close();
      } catch {
        // Already gone.
      }
    }
    if (connected) {
      connected = false;
      deps.onState(false);
    }
  }

  function retry() {
    if (connected && deps.now() - openedAt > STABLE_MS) attempt = 0;
    drop();
    if (!wanted) return;
    timer(reconnectDelay(attempt++, deps.random()), () => void connect());
  }

  function heartbeat() {
    timer(PING_MS, () => {
      try {
        socket?.send('ping');
      } catch {
        return retry();
      }
      timer(PONG_MS, retry);
    });
  }

  async function connect(): Promise<void> {
    const mine = ++generation;
    timer(OPEN_MS, retry);
    let url: string;
    try {
      url = await deps.address();
    } catch {
      if (mine === generation) retry();
      return;
    }
    if (mine !== generation || !wanted) return;
    const next = deps.open(url);
    socket = next;
    next.onopen = () => {
      if (mine !== generation) return;
      connected = true;
      openedAt = deps.now();
      heartbeat();
      deps.onState(true);
    };
    next.onmessage = ({ data }) => {
      if (mine !== generation || typeof data !== 'string') return;
      // Any traffic proves the connection is alive.
      heartbeat();
      if (data === 'pong') return;
      let event: unknown;
      try {
        event = JSON.parse(data);
      } catch {
        return;
      }
      if (typeof (event as { t?: unknown } | null)?.t === 'string') deps.onEvent(event as LiveServerEvent);
    };
    next.onclose = () => {
      if (mine === generation) retry();
    };
    next.onerror = () => {
      if (mine === generation) retry();
    };
  }

  return {
    get connected() {
      return connected;
    },
    start() {
      if (wanted) return;
      wanted = true;
      attempt = 0;
      void connect();
    },
    stop() {
      wanted = false;
      drop();
    },
    /** False when there is no connection to send on. */
    send(event: LiveClientEvent): boolean {
      if (!connected || !socket) return false;
      try {
        socket.send(JSON.stringify(event));
        return true;
      } catch {
        retry();
        return false;
      }
    },
  };
}

export type LiveSocket = ReturnType<typeof createLiveSocket>;

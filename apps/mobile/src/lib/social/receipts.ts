/** Delivered and seen positions, gathered for a moment and sent together. */

export interface Receipt {
  conversationId: string;
  deliveredSeq?: number;
  seenSeq?: number;
}

export interface ReceiptDeps {
  send(receipts: Receipt[]): Promise<unknown>;
  schedule(delayMs: number, task: () => void): () => void;
}

const DELIVERED_DELAY_MS = 1_500;
const SEEN_DELAY_MS = 300;
const RETRY_DELAY_MS = 15_000;
/** The most one request accepts. */
export const RECEIPT_BATCH = 100;

type Positions = { deliveredSeq: number; seenSeq: number };

const isRefused = (error: unknown) => {
  const status = (error as { status?: unknown } | null)?.status;
  return typeof status === 'number' && status >= 400 && status < 500 && status !== 401 && status !== 408 && status !== 429;
};

export function createReceipts(deps: ReceiptDeps) {
  const waiting = new Map<string, Positions>();
  const sent = new Map<string, Positions>();
  /** On their way in the request that runs now. */
  const sending = new Set<string>();
  let timer: { at: number; cancel: () => void } | null = null;
  let flushing: Promise<void> | null = null;

  function plan(delayMs: number) {
    if (timer && timer.at <= delayMs) return;
    timer?.cancel();
    timer = { at: delayMs, cancel: deps.schedule(delayMs, () => void flush()) };
  }

  const isNews = (id: string, positions: Positions) => {
    const known = sent.get(id);
    return positions.deliveredSeq > (known?.deliveredSeq ?? 0) || positions.seenSeq > (known?.seenSeq ?? 0);
  };

  async function sendAll(): Promise<void> {
    while (waiting.size) {
      const batch = [...waiting].slice(0, RECEIPT_BATCH);
      batch.forEach(([id]) => waiting.delete(id));
      const news = batch.filter(([id, positions]) => isNews(id, positions));
      if (!news.length) continue;
      const receipts = news.map(([conversationId, { deliveredSeq, seenSeq }]) => ({
        conversationId,
        ...(deliveredSeq ? { deliveredSeq } : {}),
        ...(seenSeq ? { seenSeq } : {}),
      }));
      news.forEach(([id]) => sending.add(id));
      try {
        await deps.send(receipts);
      } catch (error) {
        // A chat this account just left spoils the batch; the next read of the list settles the rest.
        if (isRefused(error)) continue;
        news.forEach(([id, positions]) => mark(id, positions, null));
        plan(RETRY_DELAY_MS);
        return;
      } finally {
        sending.clear();
      }
      news.forEach(([id, positions]) => sent.set(id, positions));
    }
  }

  function flush(): Promise<void> {
    timer?.cancel();
    timer = null;
    flushing ??= sendAll().finally(() => {
      flushing = null;
    });
    return flushing;
  }

  function mark(id: string, position: Partial<Positions>, delayMs: number | null) {
    const known = waiting.get(id) ?? sent.get(id) ?? { deliveredSeq: 0, seenSeq: 0 };
    const next = {
      // Something seen was also delivered.
      deliveredSeq: Math.max(known.deliveredSeq, position.deliveredSeq ?? 0, position.seenSeq ?? 0),
      seenSeq: Math.max(known.seenSeq, position.seenSeq ?? 0),
    };
    if (!isNews(id, next)) return;
    waiting.set(id, next);
    if (delayMs !== null) plan(delayMs);
  }

  return {
    delivered: (id: string, seq: number) => mark(id, { deliveredSeq: seq }, DELIVERED_DELAY_MS),
    seen: (id: string, seq: number) => mark(id, { seenSeq: seq }, SEEN_DELAY_MS),
    /**
     * What the server already has, so it is not sent again. Ignored while something waits here: the chat
     * itself shows a position before the server has it, and taking that one for sent would drop it.
     */
    known(id: string, positions: Positions) {
      if (waiting.has(id) || sending.has(id)) return;
      const before = sent.get(id);
      sent.set(id, {
        deliveredSeq: Math.max(before?.deliveredSeq ?? 0, positions.deliveredSeq),
        seenSeq: Math.max(before?.seenSeq ?? 0, positions.seenSeq),
      });
    },
    flush,
    stop() {
      timer?.cancel();
      timer = null;
      waiting.clear();
    },
  };
}

export type Receipts = ReturnType<typeof createReceipts>;

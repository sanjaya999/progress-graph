/** Sending under the right conversation key when it moves underneath. */

export interface EpochSource {
  /** The key to seal with now, moving the epoch first when that is due. */
  current(): Promise<{ epoch: number; key: Uint8Array }>;
  /** Fetches the conversation and its keys again. `code` is what the server refused with. */
  refresh(code: string): Promise<void>;
}

/** Refusals in a row before giving up; each means someone else changed the group in between. */
export const EPOCH_ATTEMPTS = 4;

export function epochConflict(error: unknown): string | null {
  const failure = error as { status?: unknown; code?: unknown } | null;
  if (failure?.status !== 409) return null;
  return failure.code === 'stale_epoch' || failure.code === 'needs_rotation' ? failure.code : null;
}

/** Runs `attempt` under the current key, sealing again under the new one whenever the epoch moved. */
export async function withEpoch<T>(source: EpochSource, attempt: (epoch: number, key: Uint8Array) => Promise<T>): Promise<T> {
  for (let tries = 1; ; tries++) {
    try {
      const { epoch, key } = await source.current();
      return await attempt(epoch, key);
    } catch (error) {
      const code = epochConflict(error);
      if (!code || tries >= EPOCH_ATTEMPTS) throw error;
      await source.refresh(code);
    }
  }
}

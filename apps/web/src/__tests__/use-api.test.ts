import { afterEach, describe, expect, it, vi } from 'vitest';
import { clearCache, invalidate, prefetchApi } from '@/lib/use-api';

afterEach(clearCache);

describe('query prefetching', () => {
  it('deduplicates requests in progress and reuses the warm result', async () => {
    const request = vi.fn(async () => ({ goals: [] }));
    await Promise.all([prefetchApi('goals:today', request), prefetchApi('goals:today', request)]);
    await prefetchApi('goals:today', request);
    expect(request).toHaveBeenCalledTimes(1);
  });

  it('drops an invalidated prefetch even when it completes after invalidation', async () => {
    const pending = Promise.withResolvers<{ goals: string[] }>();
    const stale = prefetchApi('goals:today', () => pending.promise);
    await invalidate('goals:');
    pending.resolve({ goals: ['deleted'] });
    await stale;

    const request = vi.fn(async () => ({ goals: [] }));
    await prefetchApi('goals:today', request);
    expect(request).toHaveBeenCalledTimes(1);
  });

  it('discards results that arrive after the session cache is cleared', async () => {
    const pending = Promise.withResolvers<string>();
    const previousSession = prefetchApi('preferences', () => pending.promise);
    clearCache();
    pending.resolve('previous user');
    await previousSession;

    const request = vi.fn(async () => 'current user');
    await prefetchApi('preferences', request);
    expect(request).toHaveBeenCalledTimes(1);
  });
});

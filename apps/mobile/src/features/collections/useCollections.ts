import { api } from '../../lib/api';
import { useResource } from '../../lib/hooks';

/** Active collections with their all-time scores and streaks. */
export function useCollections(today: string) {
  return useResource(`collections:${today}`, () => api.collections.list({ dateKey: today, range: 'all' }));
}

/** Whether a username can be taken, checked a moment after typing stops. */
import { usernameSchema } from '@progress-graph/core';
import { useEffect, useState } from 'react';

import { social } from '../../../lib/social';

const WAIT_MS = 450;

export type UsernameState =
  | { state: 'empty' | 'checking' | 'free' | 'mine' | 'taken' | 'unknown' }
  | { state: 'invalid'; reason: string };

export function useUsername(typed: string, current: string | null): UsernameState {
  const parsed = usernameSchema.safeParse(typed);
  const username = parsed.success ? parsed.data : null;
  const [answer, setAnswer] = useState<{ username: string; state: 'free' | 'taken' | 'unknown' } | null>(null);

  useEffect(() => {
    if (!username || username === current) return;
    let isCurrent = true;
    const timer = setTimeout(() => {
      social.findPerson(username).then(
        (found) => isCurrent && setAnswer({ username, state: found ? 'taken' : 'free' }),
        // Offline or asked too often: the server decides when it is saved.
        () => isCurrent && setAnswer({ username, state: 'unknown' }),
      );
    }, WAIT_MS);
    return () => {
      isCurrent = false;
      clearTimeout(timer);
    };
  }, [username, current]);

  if (!typed.trim()) return { state: 'empty' };
  if (!username) return { state: 'invalid', reason: parsed.error?.issues[0]?.message ?? 'Not a username' };
  if (username === current) return { state: 'mine' };
  return { state: answer?.username === username ? answer.state : 'checking' };
}

export const canUse = ({ state }: UsernameState) => state === 'free' || state === 'mine' || state === 'unknown';

/** A link that opens someone's profile in the app. `/open` is the one address Android hands to it. */
import { usernameSchema } from '@progress-graph/core';
import { Share } from 'react-native';

import { getApiUrl } from '../../../lib/api';

export async function shareUsername(username: string): Promise<void> {
  const link = `${await getApiUrl()}/open?add=${encodeURIComponent(username)}`;
  await Share.share({ message: `Add me on Progress Graph: @${username}\n${link}` });
}

/** The username in a link, or null for anything that cannot be one. */
export function invitedUsername(value: unknown): string | null {
  const parsed = usernameSchema.safeParse(value);
  return parsed.success ? parsed.data : null;
}

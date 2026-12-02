import { z } from 'zod';
import { mobileRedirectUri, startGoogleOAuth } from '@/lib/google-oauth';
import { api, HttpError, preflight, readQuery } from '@/lib/http';

const querySchema = z.strictObject({
  platform: z.enum(['web', 'mobile']).default('web'),
  redirectUri: z.string().optional(),
});

export const OPTIONS = preflight;
export const GET = api((request) => {
  const { platform, redirectUri } = readQuery(request, querySchema);
  if (platform === 'mobile' && !redirectUri) throw new HttpError(400, 'Mobile sign-in requires redirectUri');
  if (platform === 'web' && redirectUri !== undefined) throw new HttpError(400, 'redirectUri requires mobile sign-in');
  return startGoogleOAuth(request, redirectUri ? mobileRedirectUri(redirectUri) : undefined);
});

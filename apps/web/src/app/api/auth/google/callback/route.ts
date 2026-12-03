import { NextResponse } from 'next/server';
import { setSessionCookie, signSession } from '@/lib/auth';
import { clearGoogleState, finishGoogleOAuth, mobileRedirectUri } from '@/lib/google-oauth';
import { api, preflight } from '@/lib/http';

const callback = api(async (request) => {
  const { user, appOrigin, redirectUri } = await finishGoogleOAuth(request);
  const token = await signSession(user.id);

  if (redirectUri) {
    const location = new URL(mobileRedirectUri(redirectUri));
    location.hash = new URLSearchParams({ token }).toString();
    return NextResponse.redirect(location, 302);
  }
  return setSessionCookie(NextResponse.redirect(new URL('/', appOrigin), 302), token);
});

export const OPTIONS = preflight;
export async function GET(request: Request) {
  return clearGoogleState(await callback(request));
}

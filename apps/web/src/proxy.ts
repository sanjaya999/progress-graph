import { NextResponse } from 'next/server';
import type { NextRequest } from 'next/server';

/**
 * Optimistic auth redirect: app pages without a session cookie go straight to
 * /login (no flash of an empty shell). The cookie is verified by the API; an
 * expired cookie is handled client-side by the AuthProvider guard.
 */
export function proxy(request: NextRequest) {
  if (request.cookies.get('pg_session')?.value) return NextResponse.next();
  const login = new URL('/login', request.url);
  const next = request.nextUrl.pathname;
  if (next !== '/') login.searchParams.set('next', next);
  return NextResponse.redirect(login);
}

export const config = {
  matcher: ['/', '/plans/:path*', '/nutrition/:path*', '/analytics/:path*', '/profile/:path*'],
};

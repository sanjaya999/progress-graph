import { setSessionCookie } from '@/lib/auth';
import { api, json, preflight } from '@/lib/http';

export const OPTIONS = preflight;
export const POST = api(() => setSessionCookie(json({ ok: true }), ''));

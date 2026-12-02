import { api, json, preflight } from '@/lib/http';

export const OPTIONS = preflight;
export const GET = api(() => json({ ok: true, timestamp: new Date().toISOString() }));

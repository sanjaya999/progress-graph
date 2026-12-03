import { api, json, preflight } from '@/lib/http';

export const OPTIONS = preflight;
export const GET = api(() => json({
  googleEnabled: Boolean(process.env.GOOGLE_CLIENT_ID && process.env.GOOGLE_CLIENT_SECRET),
}));

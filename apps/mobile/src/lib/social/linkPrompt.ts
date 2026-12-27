type Request = { id: string; createdAt: string; expiresAt?: string };

export function nextRequest<T extends Request>(requests: T[], dismissed: string[], now: number,
  state: { active: boolean; ready: boolean; call: boolean; locked: boolean }) {
  if (!state.active || !state.ready || state.call || state.locked) return;
  return requests.find(link => !dismissed.includes(link.id) &&
    (link.expiresAt ? Date.parse(link.expiresAt) : Date.parse(link.createdAt) + 600000) > now);
}

import { z } from 'zod';
import { isCanonicalKey } from './crypto';

const bytes32 = z.string().regex(/^[A-Za-z0-9_-]{42}[AEIMQUYcgkosw048]$/);
const deviceKey = bytes32.refine(isCanonicalKey);
export const deviceRequestSchema = z.object({
  name: z.string().trim().min(1).max(60).regex(/^[^\p{Cc}\p{Cf}]+$/u),
  challenge: bytes32,
  publicKey: deviceKey,
}).strict();
export const deviceApprovalSchema = z.object({
  box: z.string().regex(/^[A-Za-z0-9_-]{43}\.[A-Za-z0-9_-]{98}$/).optional(),
}).strict();
export const deviceTokenSchema = z.object({ secret: bytes32 }).strict();
export const deviceInfoSchema = deviceRequestSchema.omit({ challenge: true }).extend({ expiresAt: z.string().datetime() });

/** Only a camera frame may supply this value. Navigation never passes a code. */
export function scannedDevice(data: string) {
  const match = /^progressgraph:signin\?v=1&i=([A-Za-z0-9_-]{32})&k=([A-Za-z0-9_-]{43})$/.exec(data);
  if (!match || !deviceKey.safeParse(match[2]).success) return null;
  return { id: match[1], publicKey: match[2] };
}

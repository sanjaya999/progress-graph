import { createCipheriv, createDecipheriv, hkdfSync, randomBytes } from 'node:crypto';
import { signingKey } from '@/lib/auth';

/**
 * Provider API keys are encrypted at rest with AES-256-GCM. The key is derived
 * from AUTH_SECRET with HKDF under its own info string, so it never doubles as
 * the session signing key. The user id is bound as associated data: a
 * ciphertext copied onto another user's row fails to decrypt.
 */
const VERSION = 'v1';
const INFO = 'progress-graph/assistant-api-key/v1';

function encryptionKey() {
  return Buffer.from(hkdfSync('sha256', signingKey(), Buffer.alloc(0), INFO, 32));
}

export function encryptSecret(plaintext: string, userId: string): string {
  const iv = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', encryptionKey(), iv);
  cipher.setAAD(Buffer.from(userId));
  const ciphertext = Buffer.concat([cipher.update(plaintext, 'utf8'), cipher.final()]);
  return [VERSION, iv, ciphertext, cipher.getAuthTag()]
    .map((part) => (typeof part === 'string' ? part : part.toString('base64url')))
    .join(':');
}

/** Returns null when the value was tampered with or AUTH_SECRET changed since it was stored. */
export function decryptSecret(stored: string, userId: string): string | null {
  const [version, iv, ciphertext, tag] = stored.split(':');
  if (version !== VERSION || !iv || !ciphertext || !tag) return null;
  try {
    const decipher = createDecipheriv('aes-256-gcm', encryptionKey(), Buffer.from(iv, 'base64url'));
    decipher.setAAD(Buffer.from(userId));
    decipher.setAuthTag(Buffer.from(tag, 'base64url'));
    return Buffer.concat([decipher.update(Buffer.from(ciphertext, 'base64url')), decipher.final()]).toString('utf8');
  } catch {
    return null;
  }
}

export function keyHint(apiKey: string) {
  return `…${apiKey.slice(-4)}`;
}

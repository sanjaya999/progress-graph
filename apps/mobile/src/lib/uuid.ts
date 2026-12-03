/**
 * RFC 4122 version 4 UUIDs for records created on this device, so the server
 * recognises a replayed write instead of storing it twice.
 */
type RandomSource = { getRandomValues?: (array: Uint8Array) => Uint8Array };

export function generateUuid(): string {
  const bytes = new Uint8Array(16);
  const source = (globalThis as { crypto?: RandomSource }).crypto;
  if (source?.getRandomValues) source.getRandomValues(bytes);
  // Hermes ships without Web Crypto.
  else for (let i = 0; i < bytes.length; i++) bytes[i] = Math.floor(Math.random() * 256);
  bytes[6] = (bytes[6] & 0x0f) | 0x40;
  bytes[8] = (bytes[8] & 0x3f) | 0x80;
  const hex = Array.from(bytes, (byte) => byte.toString(16).padStart(2, '0')).join('');
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

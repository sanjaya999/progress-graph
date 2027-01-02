/** MD5 of a text as 32 hex digits. Only for the ids the server makes with it, never for anything secret. */
const SHIFTS = [[7, 12, 17, 22], [5, 9, 14, 20], [4, 11, 16, 23], [6, 10, 15, 21]];
const SINES = Array.from({ length: 64 }, (_, index) => Math.floor(Math.abs(Math.sin(index + 1)) * 2 ** 32) | 0);

function bytesOf(text: string): number[] {
  return [...encodeURIComponent(text).matchAll(/%([0-9A-F]{2})|(.)/g)].map(([, hex, sign]) => (hex ? parseInt(hex, 16) : sign.charCodeAt(0)));
}

export function md5(text: string): string {
  const bytes = bytesOf(text);
  const bits = bytes.length * 8;
  bytes.push(0x80);
  while (bytes.length % 64 !== 56) bytes.push(0);
  for (let at = 0; at < 8; at++) bytes.push(Math.floor(bits / 2 ** (8 * at)) & 0xff);

  const sums = [0x67452301, 0xefcdab89 | 0, 0x98badcfe | 0, 0x10325476];
  for (let block = 0; block < bytes.length; block += 64) {
    const word = (index: number) => [3, 2, 1, 0].reduce((sum, at) => (sum << 8) | bytes[block + index * 4 + at], 0);
    let [a, b, c, d] = sums;
    for (let step = 0; step < 64; step++) {
      const round = step >> 4;
      const mixed = [(b & c) | (~b & d), (d & b) | (~d & c), b ^ c ^ d, c ^ (b | ~d)][round];
      const index = [step, 5 * step + 1, 3 * step + 5, 7 * step][round] % 16;
      const sum = (a + mixed + SINES[step] + word(index)) | 0;
      const by = SHIFTS[round][step % 4];
      [a, d, c, b] = [d, c, b, (b + ((sum << by) | (sum >>> (32 - by)))) | 0];
    }
    [a, b, c, d].forEach((value, index) => { sums[index] = (sums[index] + value) | 0; });
  }
  return sums.flatMap((sum) => [0, 8, 16, 24].map((by) => ((sum >>> by) & 0xff).toString(16).padStart(2, '0'))).join('');
}

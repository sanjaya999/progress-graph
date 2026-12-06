import { lookup } from 'node:dns/promises';
import { isIP } from 'node:net';

/**
 * Validates a user-supplied provider base URL before the server ever fetches it.
 * The server holds the user's key and runs inside a cloud network, so a URL
 * that reaches loopback, link-local metadata, or private ranges is refused.
 * `assertResolvesPublic` adds the DNS half: a public-looking name that points
 * at a private address is refused too. A name that changes its answer between
 * this lookup and the fetch (DNS rebinding) is not caught.
 */
export class UnsafeUrlError extends Error {}

const BLOCKED_SUFFIXES = ['.localhost', '.local', '.internal', '.localdomain', '.home.arpa'];

export function normalizeBaseUrl(input: string, { allowHttp = process.env.NODE_ENV !== 'production' } = {}): string {
  let url: URL;
  try {
    url = new URL(input.trim());
  } catch {
    throw new UnsafeUrlError('Enter a full URL, e.g. https://api.openai.com/v1');
  }
  if (url.protocol !== 'https:' && !(allowHttp && url.protocol === 'http:')) {
    throw new UnsafeUrlError('The base URL must use https');
  }
  if (url.username || url.password) throw new UnsafeUrlError('Put the API key in the key field, not the URL');
  if (url.search || url.hash) throw new UnsafeUrlError('The base URL cannot have a query or fragment');

  const host = url.hostname.toLowerCase().replace(/\.$/, '');
  if (!host.includes('.') && isIP(stripBrackets(host)) === 0) throw new UnsafeUrlError('Use a public hostname');
  if (host === 'localhost' || BLOCKED_SUFFIXES.some((suffix) => host.endsWith(suffix))) {
    throw new UnsafeUrlError('Local and internal hosts are not allowed');
  }
  if (isPrivateAddress(stripBrackets(host))) throw new UnsafeUrlError('Private and loopback addresses are not allowed');

  return `${url.origin}${url.pathname.replace(/\/+$/, '')}`;
}

type Resolver = (host: string) => Promise<{ address: string }[]>;

const systemResolver: Resolver = (host) => lookup(host, { all: true, verbatim: true });

/** Resolves the URL's host and refuses it when any address it points to is private. */
export async function assertResolvesPublic(baseUrl: string, resolve: Resolver = systemResolver): Promise<void> {
  const host = stripBrackets(new URL(baseUrl).hostname);
  let addresses: { address: string }[];
  try {
    addresses = await resolve(host);
  } catch {
    throw new UnsafeUrlError('Could not find that host. Check the base URL.');
  }
  if (addresses.length === 0 || addresses.some(({ address }) => isPrivateAddress(address))) {
    throw new UnsafeUrlError('That host points to a private address');
  }
}

function stripBrackets(host: string) {
  return host.startsWith('[') && host.endsWith(']') ? host.slice(1, -1) : host;
}

/** True for any IP literal that is not a globally routable unicast address. Hostnames return false. */
export function isPrivateAddress(host: string): boolean {
  const version = isIP(host);
  if (version === 4) return isPrivateV4(host.split('.').map(Number));
  if (version === 6) return isPrivateV6(host);
  return false;
}

function isPrivateV4([a, b]: number[]) {
  return a === 0 || a === 10 || a === 127 || a >= 224
    || (a === 100 && b >= 64 && b <= 127)
    || (a === 169 && b === 254)
    || (a === 172 && b >= 16 && b <= 31)
    || (a === 192 && b === 168)
    || (a === 192 && b === 0)
    || (a === 198 && (b === 18 || b === 19));
}

function isPrivateV6(host: string) {
  const groups = expandV6(host);
  if (!groups) return true;
  if (groups.slice(0, 7).every((group) => group === 0) && groups[7] <= 1) return true; // :: and ::1
  // IPv4-mapped (::ffff:a.b.c.d) and IPv4-compatible forms carry a v4 address in the low 32 bits.
  if (groups.slice(0, 5).every((group) => group === 0) && (groups[5] === 0xffff || groups[5] === 0)) {
    return isPrivateV4([groups[6] >> 8, groups[6] & 0xff]);
  }
  const first = groups[0];
  return (first & 0xfe00) === 0xfc00 // fc00::/7 unique local
    || (first & 0xffc0) === 0xfe80 // fe80::/10 link-local
    || (first & 0xffc0) === 0xfec0 // fec0::/10 site-local
    || (first & 0xff00) === 0xff00 // ff00::/8 multicast
    || (first === 0x64 && groups[1] === 0xff9b) // 64:ff9b::/96 NAT64
    || first === 0x2002 // 6to4
    || (first === 0x2001 && groups[1] === 0xdb8); // documentation
}

/** Eight 16-bit groups, or null when the literal cannot be parsed. */
function expandV6(host: string): number[] | null {
  let text = host.split('%', 1)[0];
  const v4 = /(\d+\.\d+\.\d+\.\d+)$/.exec(text);
  if (v4) {
    const [a, b, c, d] = v4[1].split('.').map(Number);
    text = `${text.slice(0, -v4[1].length)}${((a << 8) | b).toString(16)}:${((c << 8) | d).toString(16)}`;
  }
  const [head, tail] = text.split('::');
  const parse = (part: string | undefined) => (part ? part.split(':').map((group) => parseInt(group, 16)) : []);
  const left = parse(head);
  const right = parse(tail);
  const groups = tail === undefined ? left : [...left, ...Array(8 - left.length - right.length).fill(0), ...right];
  return groups.length === 8 && groups.every((group) => Number.isInteger(group) && group >= 0 && group <= 0xffff)
    ? groups
    : null;
}

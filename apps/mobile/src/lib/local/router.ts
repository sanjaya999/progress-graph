/**
 * Finds the handler registered for a method and path, the way Next.js app
 * routes resolve: a literal segment beats a `:param` at the same position, and
 * a path whose route lacks the method is a 405, never another route's match.
 */
export type Method = 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';

export interface Route<H> {
  method: Method;
  /** e.g. `/api/goals/:id` */
  pattern: string;
  handler: H;
}

export type RouteMatch<H> =
  | { kind: 'found'; handler: H; params: Record<string, string> }
  | { kind: 'not_found' }
  | { kind: 'method_not_allowed' };

interface Pattern<H> {
  segments: string[];
  handlers: Map<Method, H>;
}

function segmentsOf(path: string): string[] {
  return path.replace(/^\/+|\/+$/g, '').split('/');
}

const isParam = (segment: string) => segment.startsWith(':');

/** Negative when `a` is more specific: the first segment where they differ is literal in `a`. */
function specificity(a: string[], b: string[]): number {
  for (let index = 0; index < a.length; index++) {
    const difference = Number(isParam(a[index])) - Number(isParam(b[index]));
    if (difference) return difference;
  }
  return 0;
}

export function createRouter<H>(routes: readonly Route<H>[]): (method: Method, path: string) => RouteMatch<H> {
  const patterns = new Map<string, Pattern<H>>();
  for (const route of routes) {
    const key = segmentsOf(route.pattern).map((segment) => (isParam(segment) ? ':' : segment)).join('/');
    const pattern = patterns.get(key) ?? { segments: segmentsOf(route.pattern), handlers: new Map() };
    if (pattern.handlers.has(route.method)) throw new Error(`Duplicate route ${route.method} ${route.pattern}`);
    pattern.handlers.set(route.method, route.handler);
    patterns.set(key, pattern);
  }
  const ordered = [...patterns.values()].sort((a, b) =>
    a.segments.length - b.segments.length || specificity(a.segments, b.segments));

  return (method, path) => {
    const parts = segmentsOf(path);
    for (const pattern of ordered) {
      if (pattern.segments.length !== parts.length) continue;
      const params: Record<string, string> = {};
      const matches = pattern.segments.every((segment, index) => {
        if (!isParam(segment)) return segment === parts[index];
        if (!parts[index]) return false;
        try {
          params[segment.slice(1)] = decodeURIComponent(parts[index]);
          return true;
        } catch {
          return false;
        }
      });
      if (!matches) continue;
      const handler = pattern.handlers.get(method);
      return handler === undefined ? { kind: 'method_not_allowed' } : { kind: 'found', handler, params };
    }
    return { kind: 'not_found' };
  };
}

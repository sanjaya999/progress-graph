import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { describe, test } from 'node:test';
import { fileURLToPath } from 'node:url';

import { createRouter } from '../local/router.ts';
import type { Method, Route } from '../local/router.ts';

const lib = join(dirname(fileURLToPath(import.meta.url)), '..');

/** Endpoints offline mode leaves to the shell: sign-in, the assistant, documents and the test email. */
const SERVER_ONLY = [/^\/api\/auth\//, /^\/api\/assistant\//, /^\/api\/docs(\/|$)/, /^\/api\/reminders\/test-email$/,
  // Only for what an older app queued for the server.
  /^\/api\/tasks(\/|$)/];

/** Every `[method, path]` the `api` client in api.ts requests, with `${...}` path parts as params. */
function clientEndpoints(): Array<[Method, string]> {
  const source = readFileSync(join(lib, 'api.ts'), 'utf8');
  const client = source.slice(source.indexOf('export const api = {'));
  const paths = [...client.matchAll(/(['`])(\/api\/[^'`]*)\1/g)];
  const endpoints = paths.map((match, index) => {
    const options = client.slice(match.index, paths[index + 1]?.index ?? client.length);
    const method = /method: '(\w+)'/.exec(options)?.[1] ?? 'GET';
    return `${method} ${match[2].replace(/\$\{[^}]*\}/g, ':param')}`;
  });
  return [...new Set(endpoints)].map((endpoint) => endpoint.split(' ') as [Method, string]);
}

/** Every route the local route tables register. */
function localRoutes(): Route<string>[] {
  const folder = join(lib, 'local');
  return readdirSync(folder).filter((file) => file.endsWith('.ts')).flatMap((file) => (
    [...readFileSync(join(folder, file), 'utf8').matchAll(/\{ method: '(\w+)', pattern: '([^']+)', handler: (\w+) \}/g)]
      .map(([, method, pattern, handler]) => ({ method: method as Method, pattern, handler: `${file}:${handler}` }))
  ));
}

describe('offline mode coverage', () => {
  const endpoints = clientEndpoints();
  const routes = localRoutes();

  test('finds the client endpoints and the local routes', () => {
    assert.ok(endpoints.length > 60, `only ${endpoints.length} endpoints found in api.ts`);
    assert.ok(routes.length > 50, `only ${routes.length} local routes found`);
  });

  test('every endpoint offline mode serves has a local route', () => {
    const match = createRouter(routes);
    const missing = endpoints
      .filter(([, path]) => !SERVER_ONLY.some((pattern) => pattern.test(path)))
      .filter(([method, path]) => match(method, path).kind !== 'found')
      .map(([method, path]) => `${method} ${path}`);
    assert.deepEqual(missing, []);
  });

  test('every local route answers a client endpoint', () => {
    const match = createRouter(endpoints.map(([method, pattern]) => ({ method, pattern: pattern.replace(/:param/g, ':id'), handler: '' })));
    const unused = routes
      .filter((route) => match(route.method, route.pattern).kind !== 'found')
      .map((route) => `${route.method} ${route.pattern}`);
    assert.deepEqual(unused, []);
  });
});

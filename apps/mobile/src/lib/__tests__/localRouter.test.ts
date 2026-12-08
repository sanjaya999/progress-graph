import assert from 'node:assert/strict';
import { describe, test } from 'node:test';

import { createRouter } from '../local/router.ts';
import type { Route } from '../local/router.ts';

const routes: Route<string>[] = [
  { method: 'GET', pattern: '/api/goals', handler: 'goals.list' },
  { method: 'PATCH', pattern: '/api/goals/:id', handler: 'goals.update' },
  { method: 'DELETE', pattern: '/api/goals/:id', handler: 'goals.remove' },
  { method: 'PATCH', pattern: '/api/gym/variations/:id', handler: 'variations.update' },
  { method: 'PUT', pattern: '/api/gym/variations/order', handler: 'variations.order' },
  { method: 'GET', pattern: '/api/gym/variations/compare', handler: 'variations.compare' },
  { method: 'POST', pattern: '/api/gym/workouts/:id/sets', handler: 'sets.add' },
];

const match = createRouter(routes);

describe('local router', () => {
  test('matches a literal path', () => {
    assert.deepEqual(match('GET', '/api/goals'), { kind: 'found', handler: 'goals.list', params: {} });
  });

  test('decodes params', () => {
    assert.deepEqual(match('PATCH', '/api/goals/a%2Fb%20c'), {
      kind: 'found',
      handler: 'goals.update',
      params: { id: 'a/b c' },
    });
    assert.deepEqual(match('POST', '/api/gym/workouts/w1/sets'), {
      kind: 'found',
      handler: 'sets.add',
      params: { id: 'w1' },
    });
  });

  test('prefers a literal segment over a param', () => {
    assert.equal((match('PUT', '/api/gym/variations/order') as { handler: string }).handler, 'variations.order');
    assert.equal((match('GET', '/api/gym/variations/compare') as { handler: string }).handler, 'variations.compare');
    assert.equal((match('PATCH', '/api/gym/variations/v1') as { handler: string }).handler, 'variations.update');
  });

  test('a literal route without the method is a 405, not the param route', () => {
    assert.deepEqual(match('PATCH', '/api/gym/variations/order'), { kind: 'method_not_allowed' });
    assert.deepEqual(match('POST', '/api/goals/g1'), { kind: 'method_not_allowed' });
  });

  test('unknown paths are not found', () => {
    assert.deepEqual(match('GET', '/api/nope'), { kind: 'not_found' });
    assert.deepEqual(match('GET', '/api/goals/g1/extra'), { kind: 'not_found' });
    assert.deepEqual(match('PATCH', '/api/goals/%E0%A4%A'), { kind: 'not_found' });
  });

  test('rejects a duplicate registration', () => {
    assert.throws(() => createRouter([routes[1], { ...routes[1], handler: 'again' }]), /Duplicate route/);
  });
});

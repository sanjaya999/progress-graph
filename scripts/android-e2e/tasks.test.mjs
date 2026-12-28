// Exercise the offline handlers against real SQLite without loading the native API client.
import { DatabaseSync } from 'node:sqlite';
import { expect, it, vi } from 'vitest';
import { createRouter } from '../../apps/mobile/src/lib/local/router';
import { MIGRATIONS } from '../../apps/mobile/src/lib/local/schema';
import { taskRoutes } from '../../apps/mobile/src/lib/local/tasks';

vi.mock('../../apps/mobile/src/lib/api', () => ({
  ApiError: class extends Error {
    constructor(status, message) {
      super(message);
      this.status = status;
    }
  },
}));

it('upgrades existing tasks and keeps details on partial writes', async () => {
  const sql = new DatabaseSync(':memory:');
  for (const migration of MIGRATIONS.slice(0, 2)) sql.exec(migration);
  sql.exec("INSERT INTO tasks (id, title, dateKey, createdAt, updatedAt) VALUES ('old', 'Read', '2026-12-28', 'a', 'a')");
  for (const migration of MIGRATIONS.slice(2)) sql.exec(migration);

  const db = {
    getAllAsync: (query, args) => sql.prepare(query).all(...args),
    getFirstAsync: (query, args) => sql.prepare(query).get(...args),
    runAsync: (query, args) => sql.prepare(query).run(...args),
  };
  const route = createRouter(taskRoutes);
  const call = (method, path, body) => {
    const { handler, params } = route(method, path);
    return handler({ db, params, body, query: {} });
  };
  const defaults = { weight: 5, category: 'General', description: null };
  expect(await call('GET', '/api/tasks')).toMatchObject({ tasks: [{ id: 'old', ...defaults }] });
  const input = { title: 'Call', dateKey: '2026-12-28' };
  const { task } = await call('POST', '/api/tasks', input);
  expect(task).toMatchObject(defaults);
  const details = { weight: 8, category: 'Work', description: 'Bring notes' };
  const path = `/api/tasks/${task.id}`;
  await call('PATCH', path, details);
  expect(await call('PATCH', path, { title: 'Meet' })).toMatchObject({ task: { title: 'Meet', ...details } });
  await expect(call('PATCH', path, { weight: 0 })).rejects.toMatchObject({ status: 400 });
  await expect(call('POST', '/api/tasks', { ...input, category: '' })).rejects.toMatchObject({ status: 400 });
  sql.close();
});

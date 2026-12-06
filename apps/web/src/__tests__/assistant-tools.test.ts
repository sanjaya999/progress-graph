import { describe, expect, it } from 'vitest';
import * as assistantActionsRoute from '@/app/api/assistant/conversations/[id]/actions/route';
import * as assistantMessagesRoute from '@/app/api/assistant/conversations/[id]/messages/route';
import * as assistantConversationRoute from '@/app/api/assistant/conversations/[id]/route';
import * as assistantConversationsRoute from '@/app/api/assistant/conversations/route';
import * as assistantSettingsRoute from '@/app/api/assistant/settings/route';
import * as assistantTestRoute from '@/app/api/assistant/settings/test/route';
import * as loginRoute from '@/app/api/auth/login/route';
import * as logoutRoute from '@/app/api/auth/logout/route';
import * as meRoute from '@/app/api/auth/me/route';
import * as registerRoute from '@/app/api/auth/register/route';
import { TOOLS, TOOLS_JSON } from '@/lib/assistant/tools';

const SAMPLE_ARGS: Record<string, unknown> = {
  get_overview: { dateKey: '2026-12-05' },
  list_goals: { dateKey: '2026-12-05' },
  get_analytics: {},
  list_collections: { dateKey: '2026-12-05' },
  list_reminders: {},
  get_nutrition_day: { dateKey: '2026-12-05' },
  search_foods: { q: 'egg' },
  get_weight_history: {},
  list_workouts: {},
  search_exercises: {},
  get_preferences: {},
  create_goal: { title: 'Run', cadence: 'daily', category: 'Health', weight: 5 },
  update_goal: { goalId: 'g1', changes: { weight: 6 } },
  check_in: { goalId: 'g1', periodKey: '2026-12-05', status: 'done' },
  create_collection: { name: 'Q1' },
  create_reminder: { title: 'Water', timeOfDay: '09:00' },
  update_reminder: { reminderId: 'r1', changes: { enabled: false } },
  log_food: { name: 'Egg', mealType: 'breakfast', dateKey: '2026-12-05', calories: 70, protein: 6, carbs: 0, fat: 5 },
  log_water: { dateKey: '2026-12-05', amountMl: 250 },
  log_weight: { dateKey: '2026-12-05', weightKg: 72.5 },
  log_workout: { dateKey: '2026-12-05', sets: [{ exerciseId: 'bench_press', weightKg: 60, reps: 8 }] },
  set_workout_schedule: { workoutSchedule: Array.from({ length: 7 }, () => ({ label: 'Push' })) },
};

function routeOf(name: string) {
  const tool = TOOLS.find((entry) => entry.name === name)!;
  const { path, id } = tool.request(tool.input.parse(SAMPLE_ARGS[name]) as never) as { path: string; id?: string };
  return `${tool.method} ${path}${id ? ` (id ${id})` : ''}`;
}

describe('assistant tool registry', () => {
  it('reaches exactly this allowlist of route handlers', () => {
    expect(Object.fromEntries(TOOLS.map((tool) => [tool.name, routeOf(tool.name)]))).toEqual({
      get_overview: 'GET widget/summary',
      list_goals: 'GET goals',
      get_analytics: 'GET analytics',
      list_collections: 'GET collections',
      list_reminders: 'GET reminders',
      get_nutrition_day: 'GET nutrition/logs',
      search_foods: 'GET nutrition/foods',
      get_weight_history: 'GET body/weight',
      list_workouts: 'GET gym/workouts',
      search_exercises: 'GET gym/exercises',
      get_preferences: 'GET preferences',
      create_goal: 'POST goals',
      update_goal: 'PATCH goals/g1 (id g1)',
      check_in: 'POST checkins',
      create_collection: 'POST collections',
      create_reminder: 'POST reminders',
      update_reminder: 'PATCH reminders/r1 (id r1)',
      log_food: 'POST nutrition/logs',
      log_water: 'POST nutrition/water',
      log_weight: 'POST body/weight',
      log_workout: 'POST gym/workouts',
      set_workout_schedule: 'PUT preferences',
    });
  });

  it('binds read tools to GET handlers and writes to a non-DELETE handler', () => {
    for (const tool of TOOLS) {
      if (tool.effect === 'read') {
        expect(tool.method).toBe('GET');
        expect(tool.route.GET).toBeTypeOf('function');
        expect(tool.request(tool.input.parse(SAMPLE_ARGS[tool.name]) as never)).not.toHaveProperty('body');
      } else {
        expect(['POST', 'PUT', 'PATCH']).toContain(tool.method);
        expect(tool.route[tool.method]).toBeTypeOf('function');
      }
    }
  });

  it('never reaches auth, account or assistant settings handlers', () => {
    const forbidden = [
      loginRoute, logoutRoute, meRoute, registerRoute, assistantSettingsRoute, assistantTestRoute,
      assistantConversationsRoute, assistantConversationRoute, assistantMessagesRoute, assistantActionsRoute,
    ].flatMap((module) => Object.values(module).filter((value) => typeof value === 'function'));
    const reachable = TOOLS.map((tool) => (tool.effect === 'read' ? tool.route.GET : tool.route[tool.method]));
    expect(reachable.filter((handler) => forbidden.includes(handler as never))).toEqual([]);
  });

  it('rejects a user id in any tool\'s arguments', () => {
    for (const tool of TOOLS) {
      const args = SAMPLE_ARGS[tool.name] as Record<string, unknown>;
      expect(tool.input.safeParse(args).success, tool.name).toBe(true);
      expect(tool.input.safeParse({ ...args, userId: 'someone-else' }).success, tool.name).toBe(false);
      expect(tool.input.safeParse({ ...args, user_id: 'someone-else' }).success, tool.name).toBe(false);
    }
  });

  it('serializes one compact, deterministic tool list', () => {
    const tools = JSON.parse(TOOLS_JSON) as Array<{ type: string; function: { name: string; parameters: { type: string } } }>;
    expect(tools.map((tool) => tool.function.name)).toEqual(TOOLS.map((tool) => tool.name));
    expect(new Set(tools.map((tool) => tool.function.name)).size).toBe(tools.length);
    for (const tool of tools) {
      expect(tool.type).toBe('function');
      expect(tool.function.name).toMatch(/^[a-z_]{1,64}$/);
      expect(tool.function.parameters.type).toBe('object');
    }
    expect(TOOLS_JSON).not.toContain('$schema');
    expect(TOOLS_JSON).not.toMatch(/\d{2}\]\)\)\)/);
    expect(TOOLS_JSON.length).toBeLessThan(16_000);
  });
});

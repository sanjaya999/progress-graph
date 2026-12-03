import { createCustomExerciseSchema, exerciseListQuerySchema, STARTER_EXERCISES } from '@progress-graph/core';
import { eq } from 'drizzle-orm';
import { getDb } from '@/db';
import { customExercises } from '@/db/schema';
import { authenticated } from '@/lib/auth';
import { customExerciseRecord } from '@/lib/gym';
import { json, preflight, readBody, readQuery } from '@/lib/http';

export const OPTIONS = preflight;

export const GET = authenticated(async (request, userId) => {
  const { q, muscleGroup, equipment } = readQuery(request, exerciseListQuerySchema);
  const custom = await getDb().select().from(customExercises).where(eq(customExercises.userId, userId));
  const search = q.toLowerCase();
  const exercises = [
    ...custom.map(customExerciseRecord),
    ...STARTER_EXERCISES.map((exercise) => ({ ...exercise, notes: null, isCustom: false as const })),
  ].filter((exercise) => (!muscleGroup || exercise.muscleGroup === muscleGroup)
    && (!equipment || exercise.equipment === equipment)
    && [exercise.name, exercise.muscleGroup, exercise.equipment.replace(/_/g, ' ')]
      .some((value) => value.toLowerCase().includes(search)))
    .sort((a, b) => Number(b.isCustom) - Number(a.isCustom)
      || a.name.localeCompare(b.name) || a.id.localeCompare(b.id));
  return json({ exercises });
});

export const POST = authenticated(async (request, userId) => {
  const input = await readBody(request, createCustomExerciseSchema);
  const [exercise] = await getDb().insert(customExercises).values({ ...input, userId }).returning();
  return json({ exercise: customExerciseRecord(exercise) }, 201);
});

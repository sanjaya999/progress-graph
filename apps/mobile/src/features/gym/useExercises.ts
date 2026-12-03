/** The built-in catalog shows at once; the server adds the user's own machines. */
import { STARTER_EXERCISES } from '@progress-graph/core';
import { useCallback, useEffect, useState } from 'react';

import { api, errorMessage } from '../../lib/api';
import type { ServerExercise } from '../../lib/api';

export function useExercises() {
  const [exercises, setExercises] = useState<readonly ServerExercise[]>(STARTER_EXERCISES);
  const [error, setError] = useState<string | null>(null);

  const reload = useCallback(() => {
    setError(null);
    api.gym
      .exercises()
      .then((result) => setExercises(result.exercises))
      .catch((failure) => setError(errorMessage(failure)));
  }, []);
  useEffect(reload, [reload]);

  const add = useCallback((exercise: ServerExercise) => setExercises((current) => [exercise, ...current]), []);
  const remove = useCallback(
    (exerciseId: string) => setExercises((current) => current.filter((e) => e.id !== exerciseId)),
    [],
  );

  return { exercises, error, reload, add, remove };
}

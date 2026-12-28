import { GOAL_PRIORITIES, PRIORITY_LABEL, priorityOfWeight } from '@progress-graph/core';
import type { Goal, GoalPriority } from '@progress-graph/core';
import { useState } from 'react';
import { View } from 'react-native';

import { Field, Segmented, T } from '../components/ui';
import { SPACE } from '../lib/tokens';

const PRIORITIES = GOAL_PRIORITIES.map((value) => ({ value, label: PRIORITY_LABEL[value] }));

export function usePlanDetails(item?: Pick<Goal, 'category' | 'description' | 'weight'>) {
  const [category, setCategory] = useState(item?.category ?? 'General');
  const [description, setDescription] = useState(item?.description ?? '');
  const [priority, setPriority] = useState<GoalPriority>(item ? priorityOfWeight(item.weight) : 'medium');
  return { category, setCategory, description, setDescription, priority, setPriority };
}

export function PlanDetails({ fields, goal = false }: { fields: ReturnType<typeof usePlanDetails>; goal?: boolean }) {
  const { category, setCategory, description, setDescription, priority, setPriority } = fields;
  return (
    <>
      <Field label="Category" value={category} onChangeText={setCategory} maxLength={80} />
      <Field
        label="Description (optional)"
        value={description}
        onChangeText={setDescription}
        maxLength={2000}
        multiline
      />
      <View style={{ gap: SPACE.sm }}>
        <T variant="label">Priority</T>
        <Segmented options={PRIORITIES} value={priority} onChange={setPriority} />
        {goal ? <T variant="caption">High goals count more toward your score.</T> : null}
      </View>
    </>
  );
}

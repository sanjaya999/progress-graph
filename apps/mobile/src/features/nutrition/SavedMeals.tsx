import type { MealType } from '@progress-graph/core';
import { Plus, Trash2 } from 'lucide-react-native';
import { useEffect, useState } from 'react';
import { Alert, View } from 'react-native';

import {
  Button,
  Divider,
  EmptyState,
  ErrorBanner,
  Field,
  IconButton,
  Loading,
  Row,
  Segmented,
  Sheet,
  T,
} from '../../components/ui';
import { api, errorMessage } from '../../lib/api';
import type { ServerFood, ServerMeal } from '../../lib/api';
import { haptics, toast } from '../../lib/haptics';
import { MEAL_TYPES, kcal, macroLine, mealTotals } from './shared';
import { Stepper } from './Stepper';

interface Draft {
  food: ServerFood;
  quantity: number;
}

export function SavedMeals({
  dateKey,
  initialMeal,
  onClose,
  onLogged,
}: {
  dateKey: string;
  initialMeal: MealType;
  onClose: () => void;
  onLogged: () => void;
}) {
  const [creating, setCreating] = useState(false);
  const [mealType, setMealType] = useState<MealType>(initialMeal);
  const [meals, setMeals] = useState<ServerMeal[] | null>(null);
  const [foods, setFoods] = useState<ServerFood[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [name, setName] = useState('');
  const [search, setSearch] = useState('');
  const [items, setItems] = useState<Draft[]>([]);
  const [busy, setBusy] = useState<string | null>(null);

  const load = () => {
    setError(null);
    Promise.all([api.nutrition.meals(), api.nutrition.foods()])
      .then(([mealResult, foodResult]) => {
        setMeals(mealResult.meals);
        setFoods(foodResult.foods);
      })
      .catch((failure) => setError(errorMessage(failure)));
  };
  useEffect(load, []);

  const submit = async (key: string, action: () => Promise<void>) => {
    setBusy(key);
    try {
      await action();
    } catch (failure) {
      haptics.error();
      Alert.alert('Couldn’t save', errorMessage(failure));
    } finally {
      setBusy(null);
    }
  };

  const log = (meal: ServerMeal) =>
    submit(meal.id, async () => {
      await api.nutrition.logMeal(meal.id, { dateKey, mealType });
      haptics.success();
      toast(`${meal.name} logged to ${mealType}`);
      onLogged();
    });

  const remove = (meal: ServerMeal) =>
    Alert.alert(`Delete ${meal.name}?`, 'Entries already logged are kept.', [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Delete',
        style: 'destructive',
        onPress: () =>
          submit(meal.id, async () => {
            await api.nutrition.removeMeal(meal.id);
            setMeals((current) => current?.filter((m) => m.id !== meal.id) ?? null);
          }),
      },
    ]);

  const create = () => {
    if (!name.trim() || items.length === 0) {
      return Alert.alert('Almost there', 'Give the meal a name and add at least one food.');
    }
    submit('create', async () => {
      const { meal } = await api.nutrition.createMeal({
        name: name.trim(),
        items: items.map((item) => ({ foodItemId: item.food.id, quantity: item.quantity })),
      });
      setMeals((current) => [...(current ?? []), meal]);
      setName('');
      setItems([]);
      setSearch('');
      setCreating(false);
      haptics.success();
    });
  };

  const query = search.trim().toLowerCase();
  const matches = query
    ? foods.filter((food) => food.name.toLowerCase().includes(query) && !items.some((i) => i.food.id === food.id)).slice(0, 8)
    : [];
  const draftTotals = mealTotals(items.map(({ food, quantity }) => ({ ...food, quantity })));

  return (
    <Sheet
      visible
      full
      title={creating ? 'New meal' : 'Saved meals'}
      onClose={onClose}
      footer={
        creating ? (
          <>
            <Button label={`Save meal · ${kcal(draftTotals.calories)}`} onPress={create} loading={busy === 'create'} />
            <Button variant="ghost" label="Cancel" onPress={() => setCreating(false)} />
          </>
        ) : (
          <Button icon={Plus} label="Create a meal" onPress={() => setCreating(true)} disabled={!meals} />
        )
      }
    >
      <ErrorBanner message={error} onRetry={load} />
      {creating ? (
        <>
          <Field label="Meal name" value={name} onChangeText={setName} maxLength={120} placeholder="Usual breakfast" />
          {items.map((item) => (
            <Row key={item.food.id} style={{ gap: 10 }}>
              <View style={{ flex: 1 }}>
                <T variant="strong">{item.food.name}</T>
                <T variant="caption">{`${item.food.servingLabel} · ${kcal(item.food.calories * item.quantity)}`}</T>
              </View>
              <Stepper
                value={item.quantity}
                onChange={(quantity) =>
                  setItems((current) => current.map((i) => (i.food.id === item.food.id ? { ...i, quantity } : i)))
                }
              />
              <IconButton
                plain
                icon={Trash2}
                size={32}
                label={`Remove ${item.food.name}`}
                onPress={() => setItems((current) => current.filter((i) => i.food.id !== item.food.id))}
              />
            </Row>
          ))}
          <Divider />
          <Field label="Add foods" placeholder="Search foods" value={search} onChangeText={setSearch} autoCorrect={false} />
          {matches.map((food) => (
            <Row key={food.id} style={{ gap: 10 }}>
              <View style={{ flex: 1 }}>
                <T>{food.name}</T>
                <T variant="caption">{`${food.servingLabel} · ${kcal(food.calories)}`}</T>
              </View>
              <IconButton
                icon={Plus}
                size={36}
                label={`Add ${food.name}`}
                onPress={() => {
                  setItems((current) => [...current, { food, quantity: 1 }]);
                  setSearch('');
                }}
              />
            </Row>
          ))}
        </>
      ) : (
        <>
          <T variant="label">Log to</T>
          <Segmented options={MEAL_TYPES} value={mealType} onChange={setMealType} />
          {!meals ? (
            error ? null : (
              <Loading />
            )
          ) : meals.length === 0 ? (
            <EmptyState text="Save the combinations you eat often and log them in one tap." />
          ) : (
            meals.map((meal) => {
              const totals = mealTotals(meal.items);
              return (
                <View key={meal.id} style={{ gap: 10 }}>
                  <Divider />
                  <Row style={{ gap: 10 }}>
                    <View style={{ flex: 1 }}>
                      <T variant="strong">{meal.name}</T>
                      <T variant="caption">{`${kcal(totals.calories)} · ${macroLine(totals)}`}</T>
                      <T variant="caption" numberOfLines={2}>
                        {meal.items.map((item) => item.name).join(', ')}
                      </T>
                    </View>
                    <IconButton plain icon={Trash2} size={32} label={`Delete ${meal.name}`} onPress={() => remove(meal)} />
                    <Button small label="Log" onPress={() => log(meal)} loading={busy === meal.id} />
                  </Row>
                </View>
              );
            })
          )}
        </>
      )}
    </Sheet>
  );
}

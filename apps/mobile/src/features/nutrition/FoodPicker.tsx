import type { MealType } from '@progress-graph/core';
import { BookmarkPlus, Copy, Plus, Star } from 'lucide-react-native';
import { useMemo, useState } from 'react';
import { Alert, FlatList, Pressable, View } from 'react-native';

import {
  Button,
  Divider,
  EmptyState,
  ErrorBanner,
  Field,
  IconButton,
  Loading,
  PillRow,
  Row,
  Segmented,
  Sheet,
  T,
} from '../../components/ui';
import { api, errorMessage } from '../../lib/api';
import type { CalorieLogInput, ServerCalorieLog, ServerFood } from '../../lib/api';
import { parseNonNegative, parsePositive } from '../../lib/format';
import { haptics, toast } from '../../lib/haptics';
import { useResource } from '../../lib/hooks';
import { outbox, savedLabel } from '../../lib/sync';
import { GUTTER } from '../../lib/tokens';
import { generateUuid } from '../../lib/uuid';
import { useTheme } from '../../lib/theme';
import { SavedMeals } from './SavedMeals';
import { MEAL_TYPES, kcal, logForServings, macroLine } from './shared';
import { Stepper } from './Stepper';
import { useStarterFavorites } from './useStarterFavorites';

type Step = 'list' | 'quick' | 'create';

const EMPTY_FORM = { name: '', serving: '1 serving', category: 'Custom', calories: '', protein: '', carbs: '', fat: '' };

export function FoodPicker({
  dateKey,
  initialMeal,
  onMealsLogged,
  onCopyYesterday,
  copying,
  onClose,
  onLogged,
}: {
  dateKey: string;
  initialMeal: MealType;
  onMealsLogged: () => void;
  onCopyYesterday: () => void;
  copying: boolean;
  onClose: () => void;
  /** Receives the entry as it will appear once synced. */
  onLogged: (log: ServerCalorieLog) => void;
}) {
  const { colors, surfaces } = useTheme();
  const starters = useStarterFavorites();
  const [view, setView] = useState<Step>('list');
  const [savedMeals, setSavedMeals] = useState(false);
  const [meal, setMeal] = useState<MealType>(initialMeal);
  // Cached, so logging from the catalog works offline.
  const catalog = useResource('nutrition-foods', () => api.nutrition.foods());
  const foods = catalog.data?.foods ?? null;
  const setFoods = (change: (current: ServerFood[]) => ServerFood[]) =>
    catalog.mutate((current) => ({ foods: change(current.foods) }));
  const [search, setSearch] = useState('');
  const [filter, setFilter] = useState('all');
  const [picked, setPicked] = useState<ServerFood | null>(null);
  const [servings, setServings] = useState(1);
  const [form, setForm] = useState(EMPTY_FORM);
  const [busy, setBusy] = useState(false);

  const isFavorite = (food: ServerFood) => (food.isCustom ? food.isFavorite : starters.favorites.has(food.id));

  const filters = useMemo(
    () => [
      { value: 'all', label: 'All' },
      { value: 'favorites', label: 'Favorites' },
      { value: 'custom', label: 'My foods' },
      ...[...new Set((foods ?? []).map((food) => food.category))].sort().map((c) => ({ value: `c:${c}`, label: c })),
    ],
    [foods],
  );

  const query = search.trim().toLowerCase();
  const visible = (foods ?? [])
    .filter((food) => {
      if (filter === 'favorites' && !isFavorite(food)) return false;
      if (filter === 'custom' && !food.isCustom) return false;
      if (filter.startsWith('c:') && food.category !== filter.slice(2)) return false;
      return !query || `${food.name} ${food.category} ${food.servingLabel}`.toLowerCase().includes(query);
    })
    .sort((a, b) => Number(isFavorite(b)) - Number(isFavorite(a)) || a.name.localeCompare(b.name));

  const submit = async (action: () => Promise<void>) => {
    setBusy(true);
    try {
      await action();
    } catch (error) {
      haptics.error();
      Alert.alert('Couldn’t save', errorMessage(error));
    } finally {
      setBusy(false);
    }
  };

  /** Resolves once the entry is stored on the device; it syncs from there. */
  const queueLog = async (input: CalorieLogInput) => {
    const log = { ...input, id: generateUuid() };
    await outbox.enqueue({ kind: 'nutrition.add', ...log });
    haptics.success();
    onLogged(log);
  };

  const logFood = (food: ServerFood, amount: number) =>
    submit(async () => {
      await queueLog(logForServings(food, amount, dateKey, meal));
      toast(savedLabel(`${food.name} added to ${meal}`));
      setPicked(null);
    });

  const toggleFavorite = (food: ServerFood) => {
    haptics.select();
    if (!food.isCustom) return starters.toggle(food.id);
    const next = !food.isFavorite;
    const apply = (value: boolean) =>
      setFoods((current) => current.map((f) => (f.id === food.id ? { ...f, isFavorite: value } : f)));
    apply(next);
    api.nutrition.updateFood(food.id, { isFavorite: next }).catch((error) => {
      apply(!next);
      toast(errorMessage(error), { alert: true });
    });
  };

  const removeCustom = (food: ServerFood) =>
    Alert.alert(`Delete ${food.name}?`, 'Entries already logged are kept.', [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Delete',
        style: 'destructive',
        onPress: () =>
          submit(async () => {
            await api.nutrition.removeFood(food.id);
            setFoods((current) => current.filter((f) => f.id !== food.id));
            setPicked(null);
          }),
      },
    ]);

  /** Shared validation for quick-add and new custom food. */
  const readNutrients = () => {
    const calories = parseNonNegative(form.calories);
    const protein = parseNonNegative(form.protein);
    const carbs = parseNonNegative(form.carbs);
    const fat = parseNonNegative(form.fat);
    if (calories === null || protein === null || carbs === null || fat === null) {
      Alert.alert('Check the numbers', 'Calories and macros must be zero or more.');
      return null;
    }
    return { calories, protein, carbs, fat };
  };

  const quickAdd = () => {
    const nutrients = readNutrients();
    if (!nutrients) return;
    if (!parsePositive(form.calories)) return Alert.alert('Add calories', 'Enter the calories to log.');
    submit(async () => {
      await queueLog({ ...nutrients, dateKey, mealType: meal, name: form.name.trim() || 'Quick add' });
      toast(savedLabel(`Added to ${meal}`));
      setForm(EMPTY_FORM);
      setView('list');
    });
  };

  const createFood = () => {
    const nutrients = readNutrients();
    if (!nutrients) return;
    if (!form.name.trim()) return Alert.alert('Name the food', 'A name is required.');
    submit(async () => {
      const { food } = await api.nutrition.createFood({
        ...nutrients,
        name: form.name.trim(),
        servingLabel: form.serving.trim() || '1 serving',
        category: form.category.trim() || 'Custom',
      });
      setFoods((current) => [food, ...current]);
      setForm(EMPTY_FORM);
      setSearch('');
      setFilter('custom');
      setView('list');
      haptics.success();
    });
  };

  const field = (key: keyof typeof EMPTY_FORM) => ({
    value: form[key],
    onChangeText: (value: string) => setForm((current) => ({ ...current, [key]: value })),
  });

  const nutrientFields = (
    <>
      <Field label="Calories (kcal)" keyboardType="decimal-pad" {...field('calories')} />
      <Row style={{ gap: 10 }}>
        {(['protein', 'carbs', 'fat'] as const).map((key) => (
          <View key={key} style={{ flex: 1 }}>
            <Field label={`${key[0].toUpperCase()}${key.slice(1)} (g)`} keyboardType="decimal-pad" {...field(key)} />
          </View>
        ))}
      </Row>
    </>
  );

  const mealSwitch = <Segmented options={MEAL_TYPES} value={meal} onChange={setMeal} />;

  const footer =
    view === 'quick' ? (
      <>
        <Button label="Log calories" onPress={quickAdd} loading={busy} />
        <Button variant="ghost" label="Back to foods" onPress={() => setView('list')} />
      </>
    ) : view === 'create' ? (
      <>
        <Button label="Save food" onPress={createFood} loading={busy} />
        <Button variant="ghost" label="Back to foods" onPress={() => setView('list')} />
      </>
    ) : picked ? (
      <>
        <Row style={{ justifyContent: 'space-between', gap: 12 }}>
          <View style={{ flex: 1 }}>
            <T variant="strong" numberOfLines={1}>
              {picked.name}
            </T>
            <T variant="caption">{`${kcal(picked.calories * servings)} · ${picked.servingLabel}`}</T>
          </View>
          <Stepper value={servings} onChange={setServings} />
        </Row>
        <Button label={`Add to ${meal}`} onPress={() => logFood(picked, servings)} loading={busy} />
        {picked.isCustom ? <Button small variant="danger" label="Delete food" onPress={() => removeCustom(picked)} /> : null}
      </>
    ) : (
      <Row style={{ gap: 10 }}>
        <Button style={{ flex: 1 }} variant="secondary" label="Quick add" onPress={() => setView('quick')} />
        <Button style={{ flex: 1 }} variant="secondary" label="New food" onPress={() => setView('create')} />
      </Row>
    );

  return (
    <Sheet
      visible
      full
      scroll={view !== 'list'}
      title={view === 'quick' ? 'Quick add' : view === 'create' ? 'New food' : 'Add food'}
      onClose={onClose}
      footer={footer}
    >
      {view === 'quick' ? (
        <>
          {mealSwitch}
          <Field label="Label (optional)" maxLength={120} {...field('name')} />
          {nutrientFields}
        </>
      ) : view === 'create' ? (
        <>
          <Field label="Name" maxLength={120} {...field('name')} />
          <Field label="Serving" maxLength={120} {...field('serving')} />
          <Field label="Category" maxLength={80} {...field('category')} />
          {nutrientFields}
        </>
      ) : (
        <View style={{ flex: 1 }}>
          <View style={{ paddingHorizontal: GUTTER, paddingTop: 12, gap: 10 }}>
            {mealSwitch}
            <Row style={{ gap: 8, flexWrap: 'wrap' }}>
              <Button small variant="ghost" icon={BookmarkPlus} label="Saved meals" onPress={() => setSavedMeals(true)} />
              <Button small variant="ghost" icon={Copy} label="Copy yesterday" onPress={onCopyYesterday} loading={copying} />
            </Row>
            <Field placeholder="Search foods" value={search} onChangeText={setSearch} autoCorrect={false} />
          </View>
          <View>
            <PillRow options={filters} value={filter} onChange={setFilter} />
          </View>
          <Divider />
          <ErrorBanner message={catalog.error} onRetry={catalog.reload} />
          {!foods ? (
            catalog.error ? null : (
              <Loading />
            )
          ) : (
            <FlatList
              data={visible}
              keyExtractor={(food) => food.id}
              keyboardShouldPersistTaps="handled"
              extraData={[picked, starters.favorites, busy]}
              ItemSeparatorComponent={() => <Divider inset={GUTTER} />}
              ListEmptyComponent={<EmptyState text="No foods match. Try Quick add or New food." />}
              renderItem={({ item }) => (
                <Pressable
                  accessibilityRole="button"
                  onPress={() => {
                    setPicked(item);
                    setServings(1);
                  }}
                  android_ripple={{ color: colors.hairline }}
                  style={{
                    flexDirection: 'row',
                    alignItems: 'center',
                    gap: 8,
                    paddingLeft: 8,
                    paddingRight: GUTTER,
                    paddingVertical: 10,
                    backgroundColor: picked?.id === item.id ? surfaces.sunken : 'transparent',
                  }}
                >
                  <IconButton
                    plain
                    icon={Star}
                    size={36}
                    label={isFavorite(item) ? `Remove ${item.name} from favorites` : `Favorite ${item.name}`}
                    color={isFavorite(item) ? colors.ink : colors.ink3}
                    fill={isFavorite(item) ? colors.ink : 'none'}
                    onPress={() => toggleFavorite(item)}
                  />
                  <View style={{ flex: 1 }}>
                    <T variant="strong">{item.name}</T>
                    <T variant="caption">{`${item.servingLabel} · ${kcal(item.calories)}`}</T>
                    <T variant="caption">{macroLine(item)}</T>
                  </View>
                  <IconButton
                    icon={Plus}
                    size={36}
                    label={`Quick add ${item.name}`}
                    onPress={() => {
                      if (!busy) logFood(item, 1);
                    }}
                  />
                </Pressable>
              )}
            />
          )}
        </View>
      )}
      {savedMeals ? (
        <SavedMeals dateKey={dateKey} initialMeal={meal} onClose={() => setSavedMeals(false)} onLogged={onMealsLogged} />
      ) : null}
    </Sheet>
  );
}

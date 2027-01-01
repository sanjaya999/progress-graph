// Half a year in the gym and three months of meals, water and weights, made up day by day but always
// the same for a day. Days are offsets from today, all before it: today is left to the scripts.

/** A small repeatable random number generator (mulberry32). */
export function random(seed) {
  let state = seed;
  return () => {
    state = (state + 0x6d2b79f5) | 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4_294_967_296;
  };
}

/** Push, pull and legs twice a week and a rest day, turned so that today is the second Pull whatever the day of the run. Sunday first, as the app keeps it. */
const TURN = ['Pull', 'Legs', 'Rest', 'Push', 'Pull', 'Legs', 'Push'];
const WEEKDAY = new Date().getUTCDay();
export const SCHEDULE = TURN.map((_, weekday) => TURN[(weekday - WEEKDAY + 7) % 7]).map((label) => (label === 'Rest' ? { label, isRest: true } : { label }));

/** Exercise, kilos half a year ago and now, repetitions. */
const SPLITS = {
  Push: [['barbell-bench-press', 58, 72.5, 8], ['shoulder-press-machine', 30, 42.5, 10], ['pec-deck', 40, 52.5, 12]],
  Pull: [['barbell-row', 46, 60, 8], ['lat-pulldown-machine', 42, 55, 10], ['seated-cable-row', 45, 57.5, 10], ['rear-delt-fly-machine', 25, 32.5, 12]],
  Legs: [['barbell-squat', 70, 95, 6], ['leg-press-machine', 110, 160, 10], ['lying-leg-curl-machine', 30, 42.5, 12], ['standing-calf-raise-machine', 50, 70, 15]],
};
/** A second way to do the same day, so that two can be compared. */
const PULL_B = [['barbell-row', 46, 60, 8], ['close-grip-lat-pulldown', 40, 52.5, 10], ['t-bar-row-machine', 30, 45, 10]];
const WEEKS = 26;

/** Workouts with their sets, and the named variations. `exercise` looks one up by its id. */
export function workouts({ id, dayKey, at, exercise }) {
  const next = random(21);
  const asPlanned = (exerciseId, sets) => {
    const { name, muscleGroup, equipment } = exercise(exerciseId);
    return { exerciseId, exerciseName: name, muscleGroup, equipment, sets, warmupSets: 0 };
  };
  const variation = (split, name, ids, position) => ({
    id: id(`variation ${name}`), split, name, exercises: ids.map((exerciseId) => asPlanned(exerciseId, 3)), isDefault: position === 0, position,
    createdAt: at(-WEEKS * 7), updatedAt: at(-WEEKS * 7),
  });
  const variations = [
    variation('Push', 'Push A', SPLITS.Push.map(([exerciseId]) => exerciseId), 0),
    variation('Pull', 'Pull A', SPLITS.Pull.map(([exerciseId]) => exerciseId), 0),
    variation('Pull', 'Pull B', PULL_B.map(([exerciseId]) => exerciseId), 1),
    variation('Legs', 'Legs A', SPLITS.Legs.map(([exerciseId]) => exerciseId), 0),
  ];
  const sessions = [];
  const sets = [];
  for (let offset = -WEEKS * 7; offset < 0; offset++) {
    const split = SCHEDULE[new Date(at(offset)).getUTCDay()];
    // A day missed now and then, but never yesterday, so that the week has something in it.
    const missed = next() < 0.16 && offset < -1;
    if (split.isRest || missed) continue;
    // The Pull of this day of the week is the second way, so the one three days ago is the first.
    const second = split.label === 'Pull' && offset % 7 === 0;
    const session = { id: id(`session ${offset}`), title: split.label, dateKey: dayKey(offset), durationMin: 42 + Math.floor(next() * 22), notes: null, variationId: variations.find((one) => one.split === split.label && one.isDefault === !second).id, createdAt: at(offset, '17:30:00') };
    sessions.push(session);
    const progress = 1 + offset / (WEEKS * 7);
    (second ? PULL_B : SPLITS[split.label]).forEach(([exerciseId, from, to, reps], place) => {
      const { name, muscleGroup, equipment } = exercise(exerciseId);
      const weightKg = Math.round((from + (to - from) * (0.3 * progress + 0.7 * progress ** 2) + (next() - 0.5) * 2.5) / 2.5) * 2.5;
      for (let number = 1; number <= 3; number++) {
        sets.push({
          id: id(`set ${offset} ${exerciseId} ${number}`), sessionId: session.id, exerciseId, exerciseName: name, muscleGroup, equipment, setNumber: place * 3 + number,
          weightKg, reps: Math.max(3, reps + (next() < 0.3 ? 1 : 0) - (number === 3 && next() < 0.6 ? 1 : 0)), rpe: number === 3 ? 8 + Math.round(next() * 2) / 2 : null, isWarmup: false, createdAt: at(offset, '17:40:00'),
        });
      }
    });
  }
  return { variations, sessions, sets };
}

const DISHES = {
  breakfast: [['Oats and banana', 380, 14, 64, 8], ['Eggs on toast', 410, 24, 32, 20], ['Yogurt with berries', 290, 22, 34, 6]],
  lunch: [['Rice and lentils', 610, 24, 104, 11], ['Chicken wrap', 560, 38, 52, 20], ['Tofu bowl', 520, 30, 58, 18]],
  dinner: [['Salmon and potatoes', 640, 42, 48, 28], ['Pasta with beans', 690, 28, 112, 14], ['Chicken and rice', 620, 46, 70, 15]],
  snack: [['Apple and peanut butter', 210, 6, 24, 11], ['Protein shake', 180, 27, 9, 3]],
};
const DAYS = 90;

/** Meals, water and weigh-ins of the days before today; some days have no meals or no weight. */
export function table({ id, dayKey, at }) {
  const next = random(33);
  const logs = [];
  const water = [];
  const weights = [];
  for (let offset = -DAYS; offset < 0; offset++) {
    const dateKey = dayKey(offset);
    if (next() > 0.06 || offset > -8) {
      for (const [mealType, dishes] of Object.entries(DISHES)) {
        if (mealType === 'snack' && next() < 0.4) continue;
        const [name, calories, protein, carbs, fat] = dishes[Math.floor(next() * dishes.length)];
        const size = 0.85 + next() * 0.35;
        const [kcal, p, c, f] = [calories, protein, carbs, fat].map((value) => Math.round(value * size));
        logs.push({ id: id(`meal ${offset} ${mealType}`), dateKey, mealType, name, calories: kcal, protein: p, carbs: c, fat: f, createdAt: at(offset, '12:00:00') });
      }
    }
    for (let glass = 0; glass < 5 + Math.floor(next() * 6); glass++) water.push({ id: id(`glass ${offset} ${glass}`), dateKey, amountMl: 250, createdAt: at(offset, `1${glass % 10}:00:00`) });
    if (next() > 0.1) weights.push({ id: id(`weight ${offset}`), dateKey, weightKg: Math.round((72.4 - (offset / DAYS) * 3.4 + (next() - 0.5) * 0.9) * 10) / 10, createdAt: at(offset, '07:00:00') });
  }
  const food = ([name, calories, protein, carbs, fat], servingLabel) => ({ id: id(`food ${name}`), name, servingLabel, category: 'Custom', calories, protein, carbs, fat, isFavorite: true, createdAt: at(-60) });
  const foods = [food(DISHES.breakfast[1], '1 plate'), food(DISHES.snack[1], '1 glass')];
  const meal = (name, dishes) => ({
    id: id(`saved ${name}`), name, createdAt: at(-40),
    items: dishes.map(([dish, calories, protein, carbs, fat]) => ({ name: dish, servingLabel: '1 serving', quantity: 1, calories, protein, carbs, fat })),
  });
  const meals = [meal('Workday breakfast', [DISHES.breakfast[0], DISHES.snack[1]]), meal('Big lunch', [DISHES.lunch[1], DISHES.snack[0]])];
  return { logs, water, weights, foods, meals };
}

import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { describe, test } from 'node:test';
import { fileURLToPath } from 'node:url';

import type { WeeklyWorkoutSchedule } from '@progress-graph/core';

import { DEFAULT_WIDGET_CONFIG, parseWidgetConfig, widgetConfigKey } from '../../widgets/config.ts';
import type { WidgetConfig } from '../../widgets/config.ts';
import { TRANSLUCENT_ALPHA, resolveLook } from '../../widgets/look.ts';
import { WIDGETS, WIDGET_NAMES, isWidgetName, widgetDeclarations } from '../../widgets/registry.ts';
import {
  caloriesView,
  collectionView,
  freshness,
  gymView,
  momentumView,
  proteinView,
  streakView,
  tileLayout,
  todayGoalsView,
  waterView,
  weightView,
} from '../../widgets/views.ts';
import type { Facts, Message, Tile, View } from '../../widgets/views.ts';
import type { WidgetSummaryResponse } from '../api.ts';
import { MATERIAL_PALETTES, PALETTES, paletteFromSeed } from '../palette.ts';

const mobileRoot = join(dirname(fileURLToPath(import.meta.url)), '..', '..', '..');
const TODAY = '2026-12-08'; // a Tuesday

const SUMMARY: WidgetSummaryResponse = {
  dateKey: TODAY,
  momentumIndex: 104.26,
  delta7d: 2.4,
  trendStatus: 'climbing',
  streakDays: 6,
  bestStreakDays: 9,
  todayCompletionRate: 62.5,
  todayDoneCount: 2,
  todaySemiDoneCount: 1,
  todayTotalCount: 4,
  sparkline7d: [],
  calorieTarget: 2200,
  waterTargetMl: 2500,
  nutrition: {
    calories: 1300,
    protein: 90,
    carbs: 150,
    fat: 40,
    waterMl: 1000,
    remainingCalories: 900,
    surplusCalories: 0,
    proteinPercent: 75,
    carbsPercent: 60,
    fatPercent: 50,
    waterPercent: 40,
  },
  latestWeight: { dateKey: '2026-12-06', weightKg: 80.4, movingAvg7d: 80.9 },
  topGoals: [],
  topCollections: [
    { id: 'c1', name: 'Fitness', color: '#22C55E', streakDays: 5, netDelta: 3.2, avgCompletionRate: 82 },
    { id: 'c2', name: 'Reading', color: '#3B82F6', streakDays: 0, netDelta: -1.5, avgCompletionRate: 40 },
  ],
};

const PPL: WeeklyWorkoutSchedule = [
  { label: '', isRest: true },
  { label: 'Push' },
  { label: 'Pull' },
  { label: 'Legs' },
  { label: 'Push' },
  { label: 'Pull' },
  { label: 'Legs' },
];

function facts(patch: Partial<Facts> = {}, summary: Partial<WidgetSummaryResponse> = {}): Facts {
  return {
    summary: { ...SUMMARY, ...summary },
    today: TODAY,
    offline: false,
    nutritionEnabled: true,
    gymEnabled: true,
    schedule: PPL,
    splitOverride: null,
    weight: { dateKey: '2026-12-06', current: 80.4, average: 80.9, unit: 'kg', goal: null },
    collections: SUMMARY.topCollections ?? [],
    ...patch,
  };
}

function asTile(view: View): Tile {
  assert.equal(view.kind, 'tile');
  return view as Tile;
}

describe('widget registry', () => {
  test('catalog.json, which app.config.ts declares, matches the registry', () => {
    const catalog = JSON.parse(readFileSync(join(mobileRoot, 'src/widgets/catalog.json'), 'utf8'));
    assert.deepEqual(catalog, widgetDeclarations(), 'run `pnpm --filter @progress-graph/mobile widgets`');
  });

  test('every widget has a preview image on disk', () => {
    for (const declaration of widgetDeclarations()) {
      assert.ok(existsSync(join(mobileRoot, declaration.previewImage)), declaration.previewImage);
    }
  });

  test('widgets already on home screens keep their names', () => {
    for (const name of ['MomentumWidget', 'TodaySnapshotWidget', 'StreakWidget', 'WaterWidget']) {
      assert.ok(isWidgetName(name), name);
    }
    assert.equal(isWidgetName('toString'), false);
  });

  test('2×2 widgets fit the smallest cell and every widget is reconfigurable', () => {
    for (const declaration of widgetDeclarations()) {
      assert.equal(declaration.widgetFeatures, 'reconfigurable|configuration_optional');
      if (WIDGETS[declaration.name as keyof typeof WIDGETS].size === 'small') {
        assert.equal(declaration.minWidth, '110dp');
        assert.equal(declaration.targetCellWidth, 2);
        assert.equal(declaration.targetCellHeight, 2);
      }
    }
    assert.equal(new Set(WIDGET_NAMES).size, WIDGET_NAMES.length);
  });
});

describe('widget config', () => {
  test('nothing stored gives the defaults: system theme, solid, no collection', () => {
    assert.deepEqual(parseWidgetConfig(null), DEFAULT_WIDGET_CONFIG);
    assert.deepEqual(parseWidgetConfig('junk'), DEFAULT_WIDGET_CONFIG);
    assert.equal(DEFAULT_WIDGET_CONFIG.theme, 'system');
  });

  test('keeps valid fields and replaces unknown ones field by field', () => {
    assert.deepEqual(parseWidgetConfig({ theme: 'dark', background: 'glass', collectionId: 'c2' }), {
      theme: 'dark',
      background: 'solid',
      collectionId: 'c2',
    });
    assert.deepEqual(parseWidgetConfig({ background: 'translucent', collectionId: '' }), {
      theme: 'system',
      background: 'translucent',
      collectionId: null,
    });
  });

  test('each widget keeps its own storage key', () => {
    assert.notEqual(widgetConfigKey(12), widgetConfigKey(13));
  });
});

describe('widget look', () => {
  const config = (patch: Partial<WidgetConfig>): WidgetConfig => ({ ...DEFAULT_WIDGET_CONFIG, ...patch });

  test('System follows the device; Light and Dark ignore it', () => {
    assert.equal(resolveLook(config({ theme: 'system' }), { systemDark: true, seed: null }).mode, 'dark');
    assert.equal(resolveLook(config({ theme: 'system' }), { systemDark: false, seed: null }).mode, 'light');
    assert.equal(resolveLook(config({ theme: 'light' }), { systemDark: true, seed: null }).mode, 'light');
    assert.equal(resolveLook(config({ theme: 'dark' }), { systemDark: false, seed: null }).colors, PALETTES.dark);
  });

  test('Material You uses the wallpaper seed, else the static Material palette', () => {
    const seeded = resolveLook(config({ theme: 'materialYou' }), { systemDark: true, seed: '#B3261E' });
    assert.deepEqual(seeded.colors, paletteFromSeed('dark', '#B3261E').colors);
    const fallback = resolveLook(config({ theme: 'materialYou' }), { systemDark: false, seed: null });
    assert.equal(fallback.colors, MATERIAL_PALETTES.light);
  });

  test('translucent cards keep some of the card color and drop the outline', () => {
    const solid = resolveLook(config({ theme: 'light' }), { systemDark: false, seed: null });
    assert.equal(solid.card, PALETTES.light.raised);
    assert.equal(solid.edge, PALETTES.light.hairline);
    const glass = resolveLook(config({ theme: 'dark', background: 'translucent' }), { systemDark: false, seed: null });
    assert.equal(glass.card, `rgba(18, 18, 18, ${TRANSLUCENT_ALPHA})`);
    assert.equal(glass.edge, null);
  });
});

describe('widget layout', () => {
  test('the smallest 2×2 cell drops the bar but keeps the supporting line', () => {
    const small = tileLayout(110, 110, '6');
    assert.equal(small.showProgress, false);
    assert.equal(small.showSupport, true);
    assert.ok(small.heroSize < tileLayout(170, 170, '6').heroSize);
  });

  test('an unreported size draws as a regular 2×2, and a big one grows the number', () => {
    assert.deepEqual(tileLayout(0, 0, '6'), tileLayout(150, 150, '6'));
    assert.ok(tileLayout(0, 0, '6').showProgress);
    assert.ok(tileLayout(220, 220, '6').heroSize > tileLayout(150, 150, '6').heroSize);
  });

  test('words shrink so a split name fits the cell', () => {
    assert.ok(tileLayout(150, 150, 'Full Body').heroSize < tileLayout(150, 150, 'Push').heroSize);
  });
});

describe('widget views', () => {
  test('freshness names an older snapshot’s day, else says offline', () => {
    assert.equal(freshness('2026-12-07', TODAY, false), 'Dec 7');
    assert.equal(freshness(TODAY, TODAY, true), 'Offline');
    assert.equal(freshness(TODAY, TODAY, false), null);
    assert.equal(streakView(facts({}, { dateKey: '2026-12-01' })).note, 'Dec 1');
  });

  test('streak: count, best, and a personal best in green', () => {
    const tile = streakView(facts());
    assert.equal(tile.hero, '6');
    assert.equal(tile.unit, 'days');
    assert.equal(tile.support, 'Best 9 days');
    const best = streakView(facts({}, { streakDays: 9 }));
    assert.equal(best.support, 'Personal best');
    assert.equal(best.supportTone, 'done');
    assert.equal(streakView(facts({}, { streakDays: 0 })).support, 'Check in to start one');
  });

  test('momentum: index with one decimal and the week’s change', () => {
    const tile = momentumView(facts());
    assert.equal(tile.hero, '104.3');
    assert.equal(tile.support, '▲ +2.4 this week');
    assert.equal(tile.supportTone, 'done');
    assert.equal(momentumView(facts({}, { delta7d: 0.2 })).support, '– Steady this week');
    assert.equal(momentumView(facts({}, { delta7d: -3 })).supportTone, 'miss');
  });

  test('today’s goals: done of total with a bar, all done in green, none yet', () => {
    const tile = todayGoalsView(facts());
    assert.equal(tile.hero, '2');
    assert.equal(tile.unit, '/ 4 done');
    assert.deepEqual(tile.progress, { percent: 50, tone: 'accent' });
    assert.equal(tile.support, '63% score');
    const all = todayGoalsView(facts({}, { todayDoneCount: 4 }));
    assert.equal(all.support, 'All done');
    assert.equal(all.heroTone, 'done');
    assert.equal(todayGoalsView(facts({}, { todayTotalCount: 0, todayDoneCount: 0 })).progress, null);
  });

  test('calories: left with a bar, or over in red', () => {
    const left = asTile(caloriesView(facts()));
    assert.equal(left.hero, '900');
    assert.equal(left.unit, 'kcal left');
    assert.equal(left.support, '1,300 of 2,200 eaten');
    const over = asTile(caloriesView(facts({}, { nutrition: { ...SUMMARY.nutrition!, calories: 2500, remainingCalories: 0, surplusCalories: 300 } })));
    assert.equal(over.hero, '300');
    assert.equal(over.unit, 'kcal over');
    assert.equal(over.heroTone, 'miss');
    assert.equal(over.progress?.percent, 100);
    assert.equal(asTile(caloriesView(facts({}, { nutrition: null }))).hero, '2,200');
  });

  test('protein: the target comes back from the percent once anything is logged', () => {
    const tile = asTile(proteinView(facts()));
    assert.equal(tile.hero, '90');
    assert.equal(tile.support, 'of 120 g · 75%');
    assert.equal(asTile(proteinView(facts({}, { nutrition: null }))).support, 'Nothing logged yet');
  });

  test('water: against the target, green once reached', () => {
    const tile = asTile(waterView(facts()));
    assert.equal(tile.hero, '1,000');
    assert.equal(tile.support, 'of 2,500 ml');
    assert.equal(tile.progress?.percent, 40);
    const done = asTile(waterView(facts({}, { nutrition: { ...SUMMARY.nutrition!, waterMl: 2600, waterPercent: 104 } })));
    assert.equal(done.support, 'Target reached');
    assert.equal(done.progress?.percent, 100);
  });

  test('nutrition widgets say so when the module is off', () => {
    for (const view of [caloriesView, proteinView, waterView, weightView]) {
      assert.equal((view(facts({ nutritionEnabled: false })) as Message).title, 'Nutrition is off');
    }
  });

  test('weight: latest, its day, and the goal or the 7-day average', () => {
    const tile = asTile(weightView(facts()));
    assert.equal(tile.hero, '80.4');
    assert.equal(tile.unit, 'kg');
    assert.equal(tile.note, 'Dec 6');
    assert.equal(tile.support, '▼ 0.5 vs 7-day avg');
    const goal = asTile(weightView(facts({ weight: { dateKey: TODAY, current: 80.4, average: 80.9, unit: 'kg', goal: { remaining: 2.4, reached: false } } })));
    assert.equal(goal.note, 'Today');
    assert.equal(goal.support, '2.4 kg to goal');
    assert.equal(asTile(weightView(facts({ weight: null }))).support, 'No weigh-ins yet');
  });

  test('collection: the picked one, else the fastest climber, with clear empty states', () => {
    const picked = asTile(collectionView(facts(), 'c2'));
    assert.equal(picked.label, 'Reading');
    assert.equal(picked.dot, '#3B82F6');
    assert.equal(picked.hero, '40%');
    assert.equal(picked.support, '0-day streak · −1.5');
    assert.equal(picked.route, 'collection/c2');
    assert.equal(asTile(collectionView(facts(), null)).label, 'Fitness');
    assert.equal((collectionView(facts(), 'gone') as Message).title, 'Collection not found');
    assert.equal((collectionView(facts({ collections: [] }), null) as Message).title, 'No collections yet');
  });

  test('gym: today’s split and tomorrow’s, rest days, a picked split, no plan, module off', () => {
    const tuesday = asTile(gymView(facts()));
    assert.equal(tuesday.hero, 'Pull');
    assert.equal(tuesday.support, 'Tomorrow · Legs');
    const sunday = asTile(gymView(facts({ today: '2026-12-13' })));
    assert.equal(sunday.hero, 'Rest day');
    assert.equal(sunday.heroTone, 'muted');
    assert.equal(sunday.support, 'Tomorrow · Push');
    assert.equal(asTile(gymView(facts({ today: '2026-12-13', splitOverride: 'Legs' }))).hero, 'Legs');
    assert.equal(asTile(gymView(facts({ schedule: null }))).hero, 'No plan');
    assert.equal((gymView(facts({ gymEnabled: false })) as Message).title, 'Gym is off');
  });
});

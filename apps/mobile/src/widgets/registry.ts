/**
 * Every home screen widget, in the order the launcher's picker lists them.
 * This is the one list to edit to add a widget: app.config.ts declares them
 * from `catalog.json`, which `pnpm --filter @progress-graph/mobile widgets`
 * writes from here (a unit test fails while the two differ), and
 * `renderWidget.tsx` must give each name a renderer.
 *
 * Kept free of React Native so app.config.ts's generator and the tests load it.
 */

/** `small` is 2×2 cells and `wide` 4×2; both resize. */
export type WidgetSize = 'small' | 'wide';

/** A per-widget choice beyond theme and background. */
export type WidgetOption = 'collection';

export interface WidgetSpec {
  label: string;
  description: string;
  size: WidgetSize;
  /** A file in apps/mobile/assets, drawn by scripts/generate-assets.mjs. */
  preview: `widget-${string}-preview.png`;
  options?: readonly WidgetOption[];
}

export const WIDGETS = {
  StreakWidget: {
    label: 'Streak',
    description: 'Your day streak and best run',
    size: 'small',
    preview: 'widget-streak-preview.png',
  },
  MomentumSmallWidget: {
    label: 'Momentum',
    description: 'Momentum Index and its 7-day change',
    size: 'small',
    preview: 'widget-momentum-small-preview.png',
  },
  TodayGoalsWidget: {
    label: 'Today’s goals',
    description: 'Goals done today, with a progress bar',
    size: 'small',
    preview: 'widget-goals-preview.png',
  },
  CaloriesWidget: {
    label: 'Calories',
    description: 'Calories left or over today’s target',
    size: 'small',
    preview: 'widget-calories-preview.png',
  },
  ProteinWidget: {
    label: 'Protein',
    description: 'Protein eaten against today’s target',
    size: 'small',
    preview: 'widget-protein-preview.png',
  },
  WaterWidget: {
    label: 'Water',
    description: 'Water drunk against today’s target',
    size: 'small',
    preview: 'widget-water-preview.png',
  },
  WeightWidget: {
    label: 'Body weight',
    description: 'Latest weigh-in and how it compares',
    size: 'small',
    preview: 'widget-weight-preview.png',
  },
  CollectionWidget: {
    label: 'Collection',
    description: 'One collection’s completion, streak and change',
    size: 'small',
    preview: 'widget-collection-preview.png',
    options: ['collection'],
  },
  GymWidget: {
    label: 'Gym today',
    description: 'Today’s split from your weekly plan',
    size: 'small',
    preview: 'widget-gym-preview.png',
  },
  MomentumWidget: {
    label: 'Momentum · wide',
    description: 'Momentum Index, 7-day change and the last 7 days',
    size: 'wide',
    preview: 'widget-momentum-preview.png',
  },
  TodaySnapshotWidget: {
    label: 'Today snapshot',
    description: 'Today’s goals with calories and protein',
    size: 'wide',
    preview: 'widget-today-preview.png',
  },
} as const satisfies Record<string, WidgetSpec>;

export type WidgetName = keyof typeof WIDGETS;

export const WIDGET_NAMES = Object.keys(WIDGETS) as WidgetName[];

export function isWidgetName(name: string): name is WidgetName {
  return Object.prototype.hasOwnProperty.call(WIDGETS, name);
}

export function widgetOptions(name: WidgetName): readonly WidgetOption[] {
  const spec: WidgetSpec = WIDGETS[name];
  return spec.options ?? [];
}

/** One `react-native-android-widget` declaration, as app.config.ts passes it on. */
export interface WidgetDeclaration {
  name: string;
  label: string;
  description: string;
  minWidth: `${number}dp`;
  minHeight: `${number}dp`;
  targetCellWidth: number;
  targetCellHeight: number;
  maxResizeWidth: `${number}dp`;
  maxResizeHeight: `${number}dp`;
  resizeMode: 'horizontal|vertical';
  previewImage: `./assets/${string}`;
  widgetFeatures: 'reconfigurable|configuration_optional';
  updatePeriodMillis: number;
}

const SIZES = {
  small: { minWidth: '110dp', minHeight: '110dp', targetCellWidth: 2, targetCellHeight: 2, maxResizeWidth: '400dp', maxResizeHeight: '220dp' },
  wide: { minWidth: '250dp', minHeight: '110dp', targetCellWidth: 4, targetCellHeight: 2, maxResizeWidth: '400dp', maxResizeHeight: '220dp' },
} as const;

/** Android's floor for periodic updates. */
const UPDATE_PERIOD_MS = 30 * 60 * 1000;

/** What catalog.json holds. */
export function widgetDeclarations(): WidgetDeclaration[] {
  return WIDGET_NAMES.map((name) => {
    const spec: WidgetSpec = WIDGETS[name];
    return {
      name,
      label: spec.label,
      description: spec.description,
      ...SIZES[spec.size],
      resizeMode: 'horizontal|vertical',
      previewImage: `./assets/${spec.preview}`,
      // Configure from the widget's long-press menu; adding one never opens a screen first.
      widgetFeatures: 'reconfigurable|configuration_optional',
      updatePeriodMillis: UPDATE_PERIOD_MS,
    };
  });
}

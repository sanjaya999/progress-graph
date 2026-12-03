/** Must match the widget names declared in app.config.ts. */
export const WIDGET_NAMES = ['MomentumWidget', 'TodaySnapshotWidget', 'StreakWidget', 'WaterWidget'] as const;
export type WidgetName = (typeof WIDGET_NAMES)[number];

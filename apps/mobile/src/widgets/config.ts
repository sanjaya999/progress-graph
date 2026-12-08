/**
 * What a person picks for one placed widget, stored per `widgetId`. Pure, so
 * the tests and the headless task share one parser.
 */

export const WIDGET_THEMES = ['system', 'light', 'dark', 'materialYou'] as const;
export type WidgetTheme = (typeof WIDGET_THEMES)[number];

export const WIDGET_BACKGROUNDS = ['solid', 'translucent'] as const;
export type WidgetBackground = (typeof WIDGET_BACKGROUNDS)[number];

export interface WidgetConfig {
  theme: WidgetTheme;
  background: WidgetBackground;
  /** The Collection widget's collection; null shows the one climbing fastest. */
  collectionId: string | null;
}

export const DEFAULT_WIDGET_CONFIG: WidgetConfig = { theme: 'system', background: 'solid', collectionId: null };

/** Each widget's own key, so saving one never rewrites, or races, another's. */
export function widgetConfigKey(widgetId: number): string {
  return `pg.widgetConfig:${widgetId}`;
}

function oneOf<T extends string>(values: readonly T[], value: unknown, fallback: T): T {
  return values.includes(value as T) ? (value as T) : fallback;
}

/** Stored JSON back to a config. Missing or unknown fields take the default, so older saves keep working. */
export function parseWidgetConfig(raw: unknown): WidgetConfig {
  const stored = typeof raw === 'object' && raw !== null ? (raw as Record<string, unknown>) : {};
  return {
    theme: oneOf(WIDGET_THEMES, stored.theme, DEFAULT_WIDGET_CONFIG.theme),
    background: oneOf(WIDGET_BACKGROUNDS, stored.background, DEFAULT_WIDGET_CONFIG.background),
    collectionId:
      typeof stored.collectionId === 'string' && stored.collectionId ? stored.collectionId : DEFAULT_WIDGET_CONFIG.collectionId,
  };
}

export const THEME_LABEL: Record<WidgetTheme, string> = {
  system: 'System',
  light: 'Light',
  dark: 'Dark',
  materialYou: 'Material You',
};

export const BACKGROUND_LABEL: Record<WidgetBackground, string> = {
  solid: 'Solid',
  translucent: 'Translucent',
};

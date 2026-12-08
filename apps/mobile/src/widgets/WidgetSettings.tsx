/**
 * One placed widget's settings: theme, background and, for the Collection
 * widget, which collection. Each pick redraws the widget on the home screen at
 * once; Save keeps it, Cancel puts the saved look back. Used by the launcher's
 * configure screen and by Profile → Home screen widgets.
 */
import { useEffect, useRef, useState } from 'react';
import { View } from 'react-native';

import { Button, PillRow, Row, Segmented, T } from '../components/ui';
import { haptics } from '../lib/haptics';
import { GUTTER, SPACE } from '../lib/tokens';
import { BACKGROUND_LABEL, DEFAULT_WIDGET_CONFIG, THEME_LABEL, WIDGET_BACKGROUNDS, WIDGET_THEMES } from './config';
import type { WidgetConfig } from './config';
import { loadCollections, readWidgetConfig, saveWidgetConfig } from './data';
import { widgetOptions } from './registry';
import type { WidgetName } from './registry';
import type { CollectionStat } from './views';

const THEME_OPTIONS = WIDGET_THEMES.map((value) => ({ value, label: THEME_LABEL[value] }));
const BACKGROUND_OPTIONS = WIDGET_BACKGROUNDS.map((value) => ({ value, label: BACKGROUND_LABEL[value] }));

const THEME_DETAIL: Record<WidgetConfig['theme'], string> = {
  system: 'Follows your phone’s dark mode.',
  light: 'Always light.',
  dark: 'Always dark.',
  materialYou: 'Colors from your wallpaper, light or dark with your phone.',
};

/** The PillRow value for "no collection picked". */
const FASTEST = '';

export function WidgetSettings({
  name,
  widgetId,
  draw,
  onDone,
}: {
  name: WidgetName;
  widgetId: number;
  /** Redraws this widget with the given settings. */
  draw: (config: WidgetConfig) => Promise<void>;
  onDone: (saved: boolean) => void;
}) {
  const [saved, setSaved] = useState<WidgetConfig | null>(null);
  const [draft, setDraft] = useState<WidgetConfig>(DEFAULT_WIDGET_CONFIG);
  const [busy, setBusy] = useState(false);
  const pickCollection = widgetOptions(name).includes('collection');
  const [collections, setCollections] = useState<CollectionStat[] | null | undefined>(undefined);
  const finished = useRef(false);

  useEffect(() => {
    let active = true;
    readWidgetConfig(widgetId).then((config) => {
      if (!active) return;
      setSaved(config);
      setDraft(config);
    });
    if (pickCollection) loadCollections(true).then((list) => active && setCollections(list));
    return () => {
      active = false;
    };
  }, [widgetId, pickCollection]);

  // Leaving without saving (Back, or the screen closing) puts the saved look back.
  const latest = useRef({ draw, saved });
  latest.current = { draw, saved };
  useEffect(
    () => () => {
      const { draw: redraw, saved: kept } = latest.current;
      if (!finished.current && kept) void redraw(kept).catch(() => {});
    },
    [],
  );

  if (!saved) return null;

  const change = (patch: Partial<WidgetConfig>) => {
    const next = { ...draft, ...patch };
    setDraft(next);
    void draw(next).catch(() => {});
  };

  const save = async () => {
    setBusy(true);
    haptics.success();
    await saveWidgetConfig(widgetId, draft);
    await draw(draft).catch(() => {});
    finished.current = true;
    onDone(true);
  };

  const cancel = () => {
    finished.current = true;
    void draw(saved).catch(() => {});
    onDone(false);
  };

  return (
    <View style={{ gap: SPACE.xl }}>
      <View style={{ gap: SPACE.sm }}>
        <T variant="label" style={{ paddingHorizontal: GUTTER }}>
          Theme
        </T>
        <PillRow options={THEME_OPTIONS} value={draft.theme} onChange={(theme) => change({ theme })} />
        <T variant="caption" style={{ paddingHorizontal: GUTTER }}>
          {THEME_DETAIL[draft.theme]}
        </T>
      </View>

      <View style={{ gap: SPACE.sm, paddingHorizontal: GUTTER }}>
        <T variant="label">Background</T>
        <Segmented options={BACKGROUND_OPTIONS} value={draft.background} onChange={(background) => change({ background })} />
      </View>

      {pickCollection ? (
        <View style={{ gap: SPACE.sm }}>
          <T variant="label" style={{ paddingHorizontal: GUTTER }}>
            Collection
          </T>
          {collections === undefined ? (
            <T variant="caption" style={{ paddingHorizontal: GUTTER }}>
              Loading collections…
            </T>
          ) : (
            <>
              <PillRow
                options={[
                  { value: FASTEST, label: 'Climbing fastest' },
                  ...(collections ?? []).map((item) => ({ value: item.id, label: item.name, dot: item.color })),
                ]}
                value={draft.collectionId ?? FASTEST}
                onChange={(id) => change({ collectionId: id === FASTEST ? null : id })}
              />
              <T variant="caption" style={{ paddingHorizontal: GUTTER }}>
                {collections === null
                  ? 'Can’t load your collections. Check your connection and open this again.'
                  : draft.collectionId === null
                    ? 'Shows whichever collection is climbing fastest.'
                    : 'Shows its completion, streak and change.'}
              </T>
            </>
          )}
        </View>
      ) : null}

      <Row style={{ gap: SPACE.md, paddingHorizontal: GUTTER }}>
        <Button label="Cancel" variant="secondary" onPress={cancel} style={{ flex: 1 }} />
        <Button label="Save" onPress={save} loading={busy} style={{ flex: 1 }} />
      </Row>
    </View>
  );
}

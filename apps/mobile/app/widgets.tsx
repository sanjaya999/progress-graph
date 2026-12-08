/**
 * Profile → Home screen widgets: every placed widget, each opening its
 * settings. Launchers on Android 11 and older, and some skins, have no
 * Reconfigure in the widget's menu, so this is the way in for them.
 */
import { LayoutGrid, RefreshCw } from 'lucide-react-native';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { Platform, View } from 'react-native';
import { getWidgetInfo, requestWidgetUpdateById } from 'react-native-android-widget';
import type { WidgetInfo } from 'react-native-android-widget';

import { ModalScreen } from '../src/components/ModalScreen';
import { Divider, EmptyState, IconButton, ListRow } from '../src/components/ui';
import { toast } from '../src/lib/haptics';
import { GUTTER } from '../src/lib/tokens';
import type { WidgetConfig } from '../src/widgets/config';
import { THEME_LABEL } from '../src/widgets/config';
import { readWidgetConfig } from '../src/widgets/data';
import { refreshWidgets } from '../src/widgets/refreshWidgets';
import { WIDGETS, WIDGET_NAMES } from '../src/widgets/registry';
import type { WidgetName } from '../src/widgets/registry';
import { drawWidget, widgetSource } from '../src/widgets/renderWidget';
import { WidgetSettings } from '../src/widgets/WidgetSettings';

interface Placed {
  name: WidgetName;
  info: WidgetInfo;
  config: WidgetConfig;
}

async function placedWidgets(): Promise<Placed[]> {
  if (Platform.OS !== 'android') return [];
  try {
    const lists = await Promise.all(
      WIDGET_NAMES.map(async (name) => {
        const infos = await getWidgetInfo(name);
        return Promise.all(infos.map(async (info) => ({ name, info, config: await readWidgetConfig(info.widgetId) })));
      }),
    );
    return lists.flat();
  } catch {
    // The native module is absent in Expo Go.
    return [];
  }
}

function sizeLabel(info: WidgetInfo): string {
  return info.width > 0 && info.height > 0 ? `${Math.round(info.width)} × ${Math.round(info.height)} dp` : '';
}

function Editor({ placed, onDone }: { placed: Placed; onDone: () => void }) {
  const source = useMemo(() => widgetSource(false), []);
  const draw = useCallback(
    (config: WidgetConfig) =>
      requestWidgetUpdateById({
        widgetName: placed.name,
        widgetId: placed.info.widgetId,
        renderWidget: (info) => drawWidget(placed.name, info, source, config),
      }),
    [placed, source],
  );
  return <WidgetSettings name={placed.name} widgetId={placed.info.widgetId} draw={draw} onDone={onDone} />;
}

export default function Widgets() {
  const [placed, setPlaced] = useState<Placed[] | undefined>(undefined);
  const [editing, setEditing] = useState<Placed | null>(null);

  const load = useCallback(() => {
    placedWidgets().then(setPlaced);
  }, []);
  useEffect(load, [load]);

  const refresh = async () => {
    const count = await refreshWidgets();
    toast(count ? `Refreshed ${count} ${count === 1 ? 'widget' : 'widgets'}` : 'No widgets on your home screen yet');
  };

  return (
    <ModalScreen
      title={editing ? WIDGETS[editing.name].label : 'Home screen widgets'}
      action={editing ? undefined : <IconButton icon={RefreshCw} label="Refresh widgets" size={36} onPress={refresh} />}
    >
      <View style={{ paddingTop: GUTTER }}>
        {editing ? (
          <Editor
            placed={editing}
            onDone={() => {
              setEditing(null);
              load();
            }}
          />
        ) : placed === undefined ? null : placed.length === 0 ? (
          <EmptyState text="No widgets yet. Long-press your home screen, tap Widgets and find Progress Graph." />
        ) : (
          placed.map((item, index) => (
            <View key={item.info.widgetId}>
              {index > 0 ? <Divider inset={GUTTER} /> : null}
              <ListRow
                icon={LayoutGrid}
                title={WIDGETS[item.name].label}
                detail={[THEME_LABEL[item.config.theme], item.config.background === 'translucent' ? 'Translucent' : '', sizeLabel(item.info)]
                  .filter(Boolean)
                  .join(' · ')}
                onPress={() => setEditing(item)}
              />
            </View>
          ))
        )}
      </View>
    </ModalScreen>
  );
}

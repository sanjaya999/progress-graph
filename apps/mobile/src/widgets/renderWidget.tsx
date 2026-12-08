import type { WidgetInfo } from 'react-native-android-widget';

import { loadCachedWidgetState, loadCollections, loadWidgetState, readDeviceLook, readWidgetConfig } from './data';
import type { WidgetState } from './data';
import type { WidgetConfig } from './config';
import { MessageWidget, TileWidget } from './kit';
import { resolveLook } from './look';
import type { Look } from './look';
import { MomentumWidget } from './MomentumWidget';
import { widgetOptions } from './registry';
import type { WidgetName } from './registry';
import { TodaySnapshotWidget } from './TodaySnapshotWidget';
import {
  SIGNED_OUT,
  UNAVAILABLE,
  caloriesView,
  collectionView,
  gymView,
  momentumView,
  proteinView,
  streakView,
  todayGoalsView,
  waterView,
  weightView,
} from './views';
import type { CollectionStat, Facts, View } from './views';

interface DrawProps {
  look: Look;
  facts: Facts;
  config: WidgetConfig;
  info: WidgetInfo;
}

type Draw = (props: DrawProps) => React.JSX.Element;

function drawView(look: Look, view: View, info: WidgetInfo) {
  return view.kind === 'message' ? (
    <MessageWidget look={look} message={view} />
  ) : (
    <TileWidget look={look} tile={view} width={info.width} height={info.height} />
  );
}

const tile =
  (view: (facts: Facts, config: WidgetConfig) => View): Draw =>
  ({ look, facts, config, info }) =>
    drawView(look, view(facts, config), info);

/** Every name in the registry needs a renderer; the type rejects a missing one. */
const RENDERERS: Record<WidgetName, Draw> = {
  StreakWidget: tile(streakView),
  MomentumSmallWidget: tile(momentumView),
  TodayGoalsWidget: tile(todayGoalsView),
  CaloriesWidget: tile(caloriesView),
  ProteinWidget: tile(proteinView),
  WaterWidget: tile(waterView),
  WeightWidget: tile(weightView),
  CollectionWidget: tile((facts, config) => collectionView(facts, config.collectionId)),
  GymWidget: tile(gymView),
  MomentumWidget: ({ look, facts, info }) => (
    <MomentumWidget look={look} facts={facts} width={info.width} height={info.height} />
  ),
  TodaySnapshotWidget: ({ look, facts, info }) => (
    <TodaySnapshotWidget look={look} facts={facts} height={info.height} />
  ),
};

/** Where one redraw pass reads its data, each part loaded once however many widgets ask. */
export interface WidgetSource {
  state(): Promise<WidgetState>;
  collections(): Promise<CollectionStat[] | null>;
}

/** `fresh` asks the server; otherwise only the cache is read, to draw at once. */
export function widgetSource(fresh: boolean): WidgetSource {
  let state: Promise<WidgetState> | undefined;
  let collections: Promise<CollectionStat[] | null> | undefined;
  return {
    state: () => (state ??= fresh ? loadWidgetState() : loadCachedWidgetState()),
    collections: () => (collections ??= loadCollections(fresh)),
  };
}

/** `config` draws with unsaved settings, as the settings screen does. */
export async function drawWidget(
  name: WidgetName,
  info: WidgetInfo,
  source: WidgetSource,
  config?: WidgetConfig,
): Promise<React.JSX.Element> {
  const settings = config ?? (await readWidgetConfig(info.widgetId));
  const look = resolveLook(settings, readDeviceLook(settings.theme === 'materialYou'));
  const state = await source.state();
  if (state.kind !== 'ready') {
    return <MessageWidget look={look} message={state.kind === 'signedOut' ? SIGNED_OUT : UNAVAILABLE} />;
  }
  let facts = state.facts;
  if (widgetOptions(name).includes('collection')) {
    const collections = await source.collections();
    if (collections) facts = { ...facts, collections };
  }
  return RENDERERS[name]({ look, facts, config: settings, info });
}

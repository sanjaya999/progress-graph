/**
 * The widgets' one visual system: a rounded card, a small label on top, one
 * big number, one supporting line and an optional bar. Every 2×2 widget is a
 * `TileWidget`; the two wide widgets build from the same pieces.
 */
import { FlexWidget, TextWidget } from 'react-native-android-widget';
import type { FlexWidgetStyle } from 'react-native-android-widget';

import type { HexColor, Palette } from '../lib/palette';
import { APP_SCHEME } from '../lib/scheme';
import type { Look } from './look';
import { tileLayout } from './views';
import type { Message, Route, Tile, Tone } from './views';

/** Opens this build: staging widgets launch Progress Graph Staging, not the production app. */
export const APP_URI = `${APP_SCHEME}://`;

const CARD_RADIUS = 22;
const BAR_HEIGHT = 6;
/** A size the launcher didn't report is drawn as a default 2×2. */
const DEFAULT_SIDE = 150;

export const TYPE = {
  label: { fontSize: 12, fontWeight: '600' },
  note: { fontSize: 11, fontWeight: '600' },
  unit: { fontSize: 13, fontWeight: '600' },
  support: { fontSize: 12, fontWeight: '600' },
  body: { fontSize: 12, fontWeight: '400' },
} as const;

export function toneColor(colors: Palette, tone: Tone): HexColor {
  switch (tone) {
    case 'ink':
      return colors.ink;
    case 'muted':
      return colors.ink2;
    case 'accent':
      return colors.primary;
    default:
      return colors[tone];
  }
}

export function routeUri(route: Route): string {
  return `${APP_URI}${route}`;
}

export function Card({
  look,
  route,
  padding,
  style,
  children,
}: {
  look: Look;
  route: Route;
  padding: number;
  style?: FlexWidgetStyle;
  children: React.ReactNode;
}) {
  return (
    <FlexWidget
      clickAction="OPEN_URI"
      clickActionData={{ uri: routeUri(route) }}
      style={{
        width: 'match_parent',
        height: 'match_parent',
        backgroundColor: look.card,
        borderRadius: CARD_RADIUS,
        ...(look.edge ? { borderWidth: 1, borderColor: look.edge } : {}),
        padding,
        ...style,
      }}
    >
      {children}
    </FlexWidget>
  );
}

/** The label row: what this is on the left, freshness on the right. */
export function Header({ look, label, note, dot }: { look: Look; label: string; note: string | null; dot?: string | null }) {
  const { colors } = look;
  return (
    <FlexWidget style={{ flexDirection: 'row', width: 'match_parent', alignItems: 'center' }}>
      {dot && /^#[0-9A-F]{6}$/i.test(dot) ? (
        <FlexWidget
          style={{ width: 8, height: 8, borderRadius: 4, backgroundColor: dot as HexColor, marginRight: 6 }}
        />
      ) : null}
      <FlexWidget style={{ flex: 1 }}>
        <TextWidget text={label} maxLines={1} truncate="END" style={{ ...TYPE.label, color: colors.ink2 }} />
      </FlexWidget>
      {note ? (
        <TextWidget text={note} maxLines={1} style={{ ...TYPE.note, color: colors.ink3, marginLeft: 6 }} />
      ) : null}
    </FlexWidget>
  );
}

export function Hero({
  look,
  value,
  unit,
  tone,
  size,
}: {
  look: Look;
  value: string;
  unit: string | null;
  tone: Tone;
  size: number;
}) {
  const { colors } = look;
  return (
    <FlexWidget style={{ flexDirection: 'row', alignItems: 'flex-end', width: 'match_parent' }}>
      <TextWidget
        text={value}
        maxLines={1}
        truncate="END"
        style={{ fontSize: size, fontWeight: '700', color: toneColor(colors, tone) }}
      />
      {unit ? (
        <TextWidget
          text={unit}
          maxLines={1}
          style={{ ...TYPE.unit, color: colors.ink2, marginLeft: 4, marginBottom: Math.round(size * 0.16) }}
        />
      ) : null}
    </FlexWidget>
  );
}

/** Widget layouts take no percentages, so the bar is sized in dp. */
export function Bar({ look, width, percent, tone }: { look: Look; width: number; percent: number; tone: Tone }) {
  const fill = Math.round((width * Math.max(0, Math.min(100, percent))) / 100);
  return (
    <FlexWidget
      style={{ width, height: BAR_HEIGHT, borderRadius: BAR_HEIGHT / 2, backgroundColor: look.colors.sunken }}
    >
      {fill > 0 ? (
        <FlexWidget
          style={{
            width: Math.max(BAR_HEIGHT, fill),
            height: BAR_HEIGHT,
            borderRadius: BAR_HEIGHT / 2,
            backgroundColor: toneColor(look.colors, tone),
          }}
        />
      ) : null}
    </FlexWidget>
  );
}

export function TileWidget({ look, tile, width, height }: { look: Look; tile: Tile; width: number; height: number }) {
  const layout = tileLayout(width, height, tile.hero);
  const track = Math.max(0, (width > 0 ? width : DEFAULT_SIDE) - layout.padding * 2);
  return (
    <Card look={look} route={tile.route} padding={layout.padding} style={{ justifyContent: 'space-between' }}>
      <Header look={look} label={tile.label} note={tile.note} dot={tile.dot} />
      <FlexWidget style={{ width: 'match_parent' }}>
        <Hero look={look} value={tile.hero} unit={tile.unit} tone={tile.heroTone} size={layout.heroSize} />
        {layout.showSupport && tile.support ? (
          <TextWidget
            text={tile.support}
            maxLines={1}
            truncate="END"
            style={{ ...TYPE.support, color: toneColor(look.colors, tile.supportTone) }}
          />
        ) : null}
        {layout.showProgress && tile.progress ? (
          <FlexWidget style={{ marginTop: 10 }}>
            <Bar look={look} width={track} percent={tile.progress.percent} tone={tile.progress.tone} />
          </FlexWidget>
        ) : null}
      </FlexWidget>
    </Card>
  );
}

/** Signed out, no data yet, or a module that is off. */
export function MessageWidget({ look, message }: { look: Look; message: Message }) {
  const { colors } = look;
  return (
    <Card look={look} route={message.route} padding={14} style={{ justifyContent: 'center', alignItems: 'center' }}>
      <TextWidget
        text={message.title}
        maxLines={2}
        style={{ fontSize: 14, fontWeight: '700', color: colors.ink, textAlign: 'center' }}
      />
      <TextWidget
        text={message.detail}
        maxLines={2}
        style={{ ...TYPE.body, color: colors.ink2, marginTop: 4, textAlign: 'center' }}
      />
    </Card>
  );
}

import type { ReactNode } from 'react';

/*
 * Theme-aware SVG mockups for the /ios install steps. Colors read the
 * --pg-* tokens, so every frame follows light/dark mode without a client hook.
 */

const W = 280;
const C = {
  canvas: 'var(--pg-canvas)',
  subtle: 'var(--pg-subtle)',
  track: 'var(--pg-track)',
  line: 'var(--pg-line)',
  strong: 'var(--pg-line-strong)',
  ink: 'var(--pg-ink)',
  ink2: 'var(--pg-ink-2)',
  ink3: 'var(--pg-ink-3)',
};
const MONO = 'ui-monospace, SFMono-Regular, Menlo, monospace';
const IOS_YELLOW = '#FFD60A';
const HAIRLINE = { stroke: C.line, vectorEffect: 'non-scaling-stroke' as const };
const GLYPH = { fill: 'none', strokeWidth: 1.6, strokeLinecap: 'round' as const, strokeLinejoin: 'round' as const };

function Frame({ label, height, fill = C.canvas, children }: { label: string; height: number; fill?: string; children: ReactNode }) {
  return (
    <svg viewBox={`0 0 ${W} ${height}`} role="img" aria-label={label} className="block h-auto w-full max-w-[320px] select-none">
      <rect x="0.5" y="0.5" width={W - 1} height={height - 1} rx="16" fill={fill} {...HAIRLINE} />
      {children}
    </svg>
  );
}

function StatusBar({ fill = C.ink }: { fill?: string }) {
  return (
    <>
      <text x="22" y="26" fontSize="11" fontWeight="600" fill={fill}>9:41</text>
      <rect x="236" y="17" width="20" height="10" rx="3" fill="none" stroke={fill} strokeOpacity="0.5" />
      <rect x="238" y="19" width="13" height="6" rx="1.5" fill={fill} />
    </>
  );
}

/* A stylized, deterministic 21×21 code: real finder and timing patterns, hashed data modules. */
const QR_N = 21;
const FINDERS = [[0, 0], [14, 0], [0, 14]] as const;

function qrModule(x: number, y: number) {
  for (const [ox, oy] of FINDERS) {
    const dx = x - ox;
    const dy = y - oy;
    if (dx >= 0 && dx <= 6 && dy >= 0 && dy <= 6) {
      return dx === 0 || dx === 6 || dy === 0 || dy === 6 || (dx >= 2 && dx <= 4 && dy >= 2 && dy <= 4);
    }
    if (dx >= -1 && dx <= 7 && dy >= -1 && dy <= 7) return false;
  }
  if (x === 6 || y === 6) return (x + y) % 2 === 0;
  let h = (Math.imul(x, 374761393) + Math.imul(y, 668265263)) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) & 3) < 2;
}

const QR_PATH = Array.from({ length: QR_N * QR_N }, (_, i) => [i % QR_N, Math.floor(i / QR_N)] as const)
  .filter(([x, y]) => qrModule(x, y))
  .map(([x, y]) => `M${x} ${y}h1v1h-1z`)
  .join('');

function QrCode({ x, y, size, fg, bg }: { x: number; y: number; size: number; fg: string; bg: string }) {
  return (
    <svg x={x} y={y} width={size} height={size} viewBox="-2 -2 25 25" shapeRendering="crispEdges">
      <rect x="-2" y="-2" width="25" height="25" fill={bg} />
      <path d={QR_PATH} fill={fg} />
    </svg>
  );
}

/* ── Safari: Add to Home Screen ─────────────────────────────── */

export function SafariAddressArt() {
  return (
    <Frame label="Safari address bar showing progress-graph.vercel.app" height={128}>
      <StatusBar />
      <rect x="16" y="42" width="248" height="38" rx="12" fill={C.subtle} />
      <g transform="translate(55 55)">
        <rect x="0" y="5" width="9" height="7" rx="1.5" fill={C.ink2} />
        <path d="M2 5V3.5a2.5 2.5 0 0 1 5 0V5" fill="none" stroke={C.ink2} strokeWidth="1.4" />
      </g>
      <text x="71" y="65.5" fontSize="12.5" fontWeight="500" fill={C.ink}>progress-graph.vercel.app</text>
      <rect x="16" y="96" width="148" height="8" rx="4" fill={C.track} />
      <rect x="16" y="110" width="96" height="8" rx="4" fill={C.track} />
    </Frame>
  );
}

export function SafariToolbarArt() {
  return (
    <Frame label="Safari bottom toolbar with the Share button highlighted" height={128}>
      <rect x="16" y="20" width="120" height="10" rx="5" fill={C.track} />
      <rect x="16" y="40" width="248" height="8" rx="4" fill={C.subtle} />
      <rect x="16" y="54" width="196" height="8" rx="4" fill={C.subtle} />
      <line x1="1" x2={W - 1} y1="78" y2="78" {...HAIRLINE} />
      <g transform="translate(40 103)" stroke={C.ink2} {...GLYPH}><path d="M3.5-7-3.5 0l7 7" /></g>
      <g transform="translate(90 103)" stroke={C.ink3} {...GLYPH}><path d="m-3.5-7 7 7-7 7" /></g>
      <circle cx="140" cy="103" r="19" fill={C.subtle} stroke={C.ink} strokeWidth="1.5" />
      <g transform="translate(140 104)" stroke={C.ink} {...GLYPH}>
        <path d="M-4-2h-3V9H7V-2H4M0-10V3M-4-6l4-4 4 4" />
      </g>
      <g transform="translate(190 103)" stroke={C.ink2} {...GLYPH}>
        <path d="M0-5a2 2 0 0 0-2-2h-6v13h6a2 2 0 0 1 2 2M0-5a2 2 0 0 1 2-2h6v13H2a2 2 0 0 0-2 2V-5Z" />
      </g>
      <g transform="translate(240 103)" stroke={C.ink2} {...GLYPH}>
        <rect x="-7" y="-4" width="11" height="11" rx="2" />
        <path d="M-3-8h7a2 2 0 0 1 2 2v7" />
      </g>
    </Frame>
  );
}

const SHARE_ROWS = [
  { label: 'Find on Page', y: 84, glyph: <><circle cx="-1" cy="-1" r="5" /><path d="m3 3 4 4" /></> },
  { label: 'Add to Home Screen', y: 112, glyph: <><rect x="-7" y="-7" width="14" height="14" rx="3" /><path d="M0-4v8M-4 0h8" /></>, active: true },
  { label: 'Markup', y: 140, glyph: <><circle r="7" /><path d="m-3 3 6-6" /></> },
];

export function ShareSheetArt() {
  return (
    <Frame label="iOS share sheet with Add to Home Screen highlighted" height={168} fill={C.subtle}>
      <rect x="126" y="9" width="28" height="4" rx="2" fill={C.strong} />
      <g transform="translate(16 24)">
        <rect width="32" height="32" rx="9" fill={C.ink} />
        <path d="M7 21.5 12.5 15l4 3.5L25 9.5" fill="none" stroke={C.canvas} strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round" />
        <circle cx="25" cy="9.5" r="2.2" fill={C.canvas} />
      </g>
      <text x="58" y="37" fontSize="12" fontWeight="600" fill={C.ink}>Progress Graph</text>
      <text x="58" y="51" fontSize="10.5" fill={C.ink2}>progress-graph.vercel.app</text>
      <rect x="16" y="70" width="248" height="84" rx="12" fill={C.canvas} />
      <line x1="28" x2="252" y1="98" y2="98" {...HAIRLINE} />
      <line x1="28" x2="252" y1="126" y2="126" {...HAIRLINE} />
      {SHARE_ROWS.map(({ label, y, glyph, active }) => (
        <g key={label}>
          {active ? <rect x="20" y={y - 12} width="240" height="24" rx="8" fill="none" stroke={C.ink} strokeWidth="1.5" /> : null}
          <text x="30" y={y + 4} fontSize="12" fontWeight={active ? 600 : 400} fill={active ? C.ink : C.ink2}>{label}</text>
          <g transform={`translate(244 ${y})`} stroke={active ? C.ink : C.ink2} {...GLYPH}>{glyph}</g>
        </g>
      ))}
    </Frame>
  );
}

const HOME_COLS = [50, 110, 170, 230];

function AppSlot({ cx, y }: { cx: number; y: number }) {
  return (
    <>
      <rect x={cx - 22} y={y} width="44" height="44" rx="11" fill={C.track} />
      <rect x={cx - 14} y={y + 51} width="28" height="5" rx="2.5" fill={C.track} />
    </>
  );
}

export function HomeScreenArt() {
  const cx = HOME_COLS[1];
  return (
    <Frame label="iPhone Home Screen with the Progress Graph icon" height={172} fill={C.subtle}>
      <StatusBar />
      {HOME_COLS.map((col) => <AppSlot key={col} cx={col} y={40} />)}
      <AppSlot cx={HOME_COLS[0]} y={106} />
      <clipPath id="pg-ios-home-icon">
        <rect x={cx - 22} y="106" width="44" height="44" rx="11" />
      </clipPath>
      <image href="/apple-touch-icon.png" x={cx - 22} y="106" width="44" height="44" clipPath="url(#pg-ios-home-icon)" />
      <rect x={cx - 22} y="106" width="44" height="44" rx="11" fill="none" stroke={C.strong} vectorEffect="non-scaling-stroke" />
      <rect x={cx - 26} y="102" width="52" height="52" rx="14" fill="none" stroke={C.ink} strokeWidth="1.5" />
      <text x={cx} y="166" textAnchor="middle" fontSize="9.5" fontWeight="500" fill={C.ink}>Progress Graph</text>
    </Frame>
  );
}

/* ── Expo Go ────────────────────────────────────────────────── */

export function AppStoreArt() {
  return (
    <Frame label="App Store listing for Expo Go with the Get button" height={112}>
      <rect x="20" y="24" width="64" height="64" rx="15" fill={C.ink} />
      <path d="M40 66 52 44l12 22" fill="none" stroke={C.canvas} strokeWidth="5" strokeLinecap="round" strokeLinejoin="round" />
      <text x="98" y="50" fontSize="15" fontWeight="700" fill={C.ink}>Expo Go</text>
      <text x="98" y="66" fontSize="11" fill={C.ink2}>Developer Tools</text>
      <rect x="196" y="38" width="66" height="34" rx="17" fill="none" stroke={C.ink} strokeWidth="1.5" />
      <rect x="199" y="41" width="60" height="28" rx="14" fill={C.subtle} />
      <text x="229" y="59" textAnchor="middle" fontSize="12" fontWeight="800" fill={C.ink}>GET</text>
    </Frame>
  );
}

export function TerminalArt() {
  return (
    <Frame label="Terminal running pnpm dev:mobile with a QR code" height={148} fill={C.subtle}>
      {[22, 34, 46].map((cx) => <circle key={cx} cx={cx} cy="19" r="3.5" fill={C.strong} />)}
      <line x1="1" x2={W - 1} y1="34" y2="34" {...HAIRLINE} />
      <g fontFamily={MONO} fontSize="10.5">
        <text x="18" y="58" fill={C.ink}><tspan fill={C.ink2}>$</tspan><tspan dx="6.5" fontWeight="600">pnpm dev:mobile</tspan></text>
        <text x="18" y="78" fill={C.ink2}>› Metro is ready</text>
        <text x="18" y="94" fill={C.ink2}>› Scan the QR code</text>
        <text x="18" y="128" fontSize="9.5" fill={C.ink3}># other Wi-Fi? --tunnel</text>
      </g>
      <QrCode x={180} y={46} size={84} fg={C.ink} bg={C.canvas} />
    </Frame>
  );
}

export function CameraArt() {
  return (
    <Frame label="iPhone Camera scanning the QR code with an Open in Expo Go banner" height={172} fill="#000000">
      <QrCode x={102} y={24} size={76} fg="#111111" bg="#ffffff" />
      <g fill="none" stroke={IOS_YELLOW} strokeWidth="2.5" strokeLinecap="round">
        <path d="M92 30v-12h12M176 18h12v12M188 98v12h-12M104 110H92V98" />
      </g>
      <rect x="54" y="128" width="172" height="30" rx="15" fill={IOS_YELLOW} />
      <rect x="66" y="136" width="14" height="14" rx="3.5" fill="#111111" />
      <path d="M69.5 146.5 73 140l3.5 6.5" fill="none" stroke={IOS_YELLOW} strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" />
      <text x="148" y="147.5" textAnchor="middle" fontSize="12" fontWeight="600" fill="#111111">Open in Expo Go</text>
    </Frame>
  );
}

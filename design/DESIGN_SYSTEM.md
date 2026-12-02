# Progress Graph: Design System v1.0

> **Airbnb warmth × Uber precision.** A warm, airy canvas for the parts you live with every day, and crisp, monochrome, financial-grade precision for the numbers that tell you the truth.

| File | Purpose |
|---|---|
| `design/tokens.css` | The single source of truth. Import it once at the app root. Light lives on `:root`, dark on `.dark`. |
| `design/preview-light.html` | High-fidelity Overview mockup (light). Self-contained and interactive. |
| `design/preview-dark.html` | The same mockup with `class="dark"` on `<html>`. |

Both previews accept deep-link hashes for review, for example `preview-dark.html#score,90d` or `#weekly,7d`.

---

## 1. Principles

1. **The number is the hero.** Every screen has one figure that matters, set in display type at 40–56px. Everything else steps back.
2. **Color means something or it isn't there.** The UI is monochrome. Emerald, amber and rose are used only for status: Done/Climbing, Semi/Steady, and Miss/Slipping/Over. They never decorate.
3. **Hairlines, not boxes.** Groups are separated by 1px warm borders and whitespace. Cards never nest inside cards.
4. **One tap, zero doubt.** Logging takes one tap, and the result is impossible to misread. It shows a shape (✓ / ◐ / ✕), a label, and a color, so meaning never depends on color alone.
5. **Honest data.** Deltas are signed and named (`+14.0 Climbing`, `−6.0 Slipping`, `0.0 Steady`). The chart always shows its baseline (`100 = start of period`). Dual axes are never used.
6. **No gradients. No glassmorphism. No dashboard bloat.** Area fills are a flat 5–6% ink wash. The only blur is the sticky nav's backdrop.

---

## 2. Tokens

All tokens are CSS custom properties prefixed `--pg-*`. `tokens.css` also exposes shadcn/Tailwind-v4 aliases (`--background`, `--card`, `--primary`, `--border`, `--ring`, `--radius`, …) so `apps/web` can adopt them with no mapping layer.

### 2.1 Color

| Role | Token | Light (Airbnb warm) | Dark (Uber obsidian) |
|---|---|---|---|
| Page canvas | `--pg-canvas` | `#FAF9F7` alabaster | `#0A0A0B` obsidian |
| Card / nav | `--pg-surface` | `#FFFFFF` | `#141416` |
| Tracks, inputs | `--pg-surface-sunken` | `#F3F1EE` | `#1C1C1F` |
| Row hover | `--pg-surface-hover` | `#F7F5F2` | `#19191C` |
| Tooltip / toast | `--pg-surface-inverse` | `#111111` | `#F7F7F5` |
| Hairline | `--pg-border` | `#EAE6E1` | `#232327` |
| Strong hairline | `--pg-border-strong` | `#D9D3CB` | `#34343A` |
| Chart grid | `--pg-grid` | `#F0EDE9` | `#1D1D21` |
| Primary ink | `--pg-ink` | `#111111` (18.9:1) | `#F7F7F5` (17.2:1) |
| Secondary ink | `--pg-ink-2` | `#57524C` (7.7:1) | `#AFAFAA` (8.4:1) |
| Tertiary ink | `--pg-ink-3` | `#716A62` (5.3:1, 4.7:1 on sunken) | `#8E8E87` (5.6:1, 5.2:1 on sunken) |
| Primary action | `--pg-primary` / `-ink` | `#111111` / `#FFFFFF` | `#FFFFFF` / `#0A0A0B` |

**Semantic status.** Each status has four steps, each with a single job:

| Status | Mark `--pg-{s}` | Text `--pg-{s}-ink` | Wash `--pg-{s}-soft` | Hairline `--pg-{s}-line` |
|---|---|---|---|---|
| `done`: Done / Climbing | `#10B981` · dark `#10B981` | `#047857` · `#34D399` | `#E8F6EF` · `#0E2A20` | `#A7E3C8` · `#165C42` |
| `semi`: Semi / Steady | `#F59E0B` · `#F59E0B` | `#A24B05` · `#FBBF24` | `#FDF3E2` · `#2C2210` | `#F6D59B` · `#6A4A0F` |
| `miss`: Miss / Slipping / Over | `#E11D48` · `#F43F5E` | `#BE123C` · `#FB7185` | `#FCEBEE` · `#2E1319` | `#F5B5C3` · `#6E2232` |

Rules:
- **Text never uses the mark color.** Use `-ink` for text. `#10B981` on white is only 2.5:1. Every `-ink` value passes AA on both surface and wash. These ratios were computed, not estimated.
- Status always appears with an icon or a label as well as the color.
- Dark mode uses its own values, chosen for it, rather than inverted light values. Rose is lifted one step so it holds luminance against obsidian.

**Data viz:** `--pg-chart-line` is ink (the hero curve is monochrome), `--pg-chart-area` is a 5–6% ink wash, `--pg-chart-ref` is the dashed 100 base line, `--pg-chart-track` is the unfilled meter track, and `--pg-chart-muted` is for de-emphasised points.

### 2.2 Typography

**Plus Jakarta Sans** (display: numbers and headings) + **Inter** (text: UI and body). All numerals use `font-variant-numeric: tabular-nums` (`.num`).

| Style | Font | Size / LH | Tracking | Weight | Use |
|---|---|---|---|---|---|
| Hero | Jakarta | 56 / 60 | −0.035em | 700 | Momentum / Score hero (48 on mobile) |
| Display | Jakarta | 40 / 44 | −0.03em | 700 | Today's score, Remaining kcal (Nutrition tab) |
| Title | Jakarta | 28 / 34 | −0.02em | 700 | Page title (26 on mobile) |
| Heading | Jakarta | 20 / 28 | −0.012em | 700 | Card titles |
| Tile number | Jakarta | 32 / 36 | −0.03em | 700 | Strip figures |
| Subhead | Inter | 16 / 24 | −0.006em | 600 | Sheet titles |
| Body | Inter | 15 / 22 | 0 | 400 / 600 | Goal titles (600) |
| Small | Inter | 13 / 18 | 0 | 500 / 600 | Controls, labels |
| Caption | Inter | 12 / 16 | 0 | 500 | Meta, legends |
| Overline | Inter | 11 / 14 | +0.08em | 600, UPPER | Date eyebrow only |

Units (`%`, `kcal`, `kg`) are set at roughly half size in `--pg-ink-3` so the digits keep their weight.

### 2.3 Spacing: 4px grid
`2 · 4 · 8 · 12 · 16 · 20 · 24 · 32 · 40 · 48 · 64 · 80` (`--pg-space-0_5 … --pg-space-20`)

- Card padding: 24px desktop / 16px mobile. Hero: 24px 28px.
- Grid gutter: 24px desktop / 16px mobile. Page side gutter: 32px / 16px.
- Content max width: 1120px.

### 2.4 Radii
| Token | px | Use |
|---|---|---|
| `xs` | 6 | Inner chips, mini bars |
| `sm` | 10 | Inputs, small buttons, tooltip |
| `md` | 14 | List rows, meal tiles |
| `lg` | 16 | Cards on mobile |
| `xl` | 20 | Cards on desktop, hero chart |
| `2xl` | 28 | Bottom sheets, Android widgets |
| `pill` | 999 | Tabs, segmented controls, toggles, delta pill, buttons |

### 2.5 Elevation
All shadows are tinted warm (`rgba(41,28,14,…)`) in light mode. Pure-black shadows look grey and dirty on alabaster.

| Token | Use |
|---|---|
| `--pg-shadow-xs` | Pressed states |
| `--pg-shadow-sm` | **Cards** (always paired with the 1px hairline) |
| `--pg-shadow-md` | Hover-lift cards, menus |
| `--pg-shadow-lg` | Tooltip, sheets, dialogs |
| `--pg-shadow-thumb` | Selected segment "thumb" (tactile raised look) |

In dark mode, shadows are black at a higher alpha. The hairline does most of the separating work.

### 2.6 Motion
| Token | Value | Use |
|---|---|---|
| `--pg-ease-standard` | `cubic-bezier(.2,0,0,1)` | Default |
| `--pg-ease-out` | `cubic-bezier(.16,1,.3,1)` | Entrances, chart morph |
| `--pg-ease-in` | `cubic-bezier(.4,0,1,1)` | Exits |
| `--pg-ease-tap` | `cubic-bezier(.34,1.4,.64,1)` | Tri-state selection settle (slight overshoot) |
| `--pg-dur-instant/fast/base/slow/chart` | 90 / 150 / 220 / 360 / 600ms | Press → hover → toggle → sheet → chart |

Press feedback is `transform: scale(.97)` (buttons) or `.95` (selector segments). Initial paint has no transitions (`.preload`), and `prefers-reduced-motion` sets every duration to 0.

---

## 3. Navigation & IA

```
Auth ──► Overview ─┬─ Plans ─┬─ Nutrition ─┬─ Analytics
                   │ goals,  │ day log,     │ momentum history,
  hero chart,      │ weights,│ meals,       │ per-goal breakdown,
  today's goals,   │ cadence │ macros,      │ streaks, weight trend
  nutrition strip  │         │ water, weight│
```

| Tab | Job | Hero figure |
|---|---|---|
| **Overview** | "How am I doing, and what's left today?" | Momentum Index |
| **Plans** | Create and edit goals, weights 1–10, cadence (Daily / Weekly / Monthly) | Count of active goals by cadence |
| **Nutrition** | Log food and water, track body weight | Remaining kcal |
| **Analytics** | Long-range honesty: per-goal contribution, consistency heatmap, weight MA | Period Score |

**Desktop (≥ 641px): minimal top bar** (64px, sticky, `canvas` at 88% opacity with a 16px backdrop blur, hairline bottom).
`[▣ Progress Graph] ··· [ Overview | Plans | Nutrition | Analytics ] ··· [☾] [A]`
The center tabs are a pill track (`surface-sunken`). The active tab is a raised white thumb (`shadow-thumb`). A top bar was chosen over a sidebar because the 4 tabs fit in one glance, and it gives the 1120px content column more width. The primary `+ Log` lives in the page header, right-aligned with the title.

**Mobile (≤ 640px): bottom nav** (64px + `safe-area-inset-bottom`, surface at 92% with blur, hairline top). It has 4 equal targets, each a 22px stroke icon over an 11px/600 label. The active tab shows in ink with a 4px dot beneath. Inactive tabs use `ink-3`. The top bar collapses to brand + avatar.

**Auth screen.** A single centered 400px card on the alabaster canvas (obsidian in dark), containing:
1. Brand mark (48px rounded square, ink) + "Progress Graph" (Title).
2. One line in `ink-2`: "Small wins, weighted honestly."
3. Primary full-width pill button `Continue with Google` (ink), then a secondary ghost pill `Continue with email`.
4. Email path: one 48px input (`radius-sm`, `border-strong`, 2px ink focus ring) → `Send magic link`.
5. A footer caption in `ink-3` with Terms · Privacy.
There are no illustrations or carousels. On mobile the card loses its border and fills the screen with 24px padding.

---

## 4. Components

### 4.1 Momentum & Period Score hero chart

```
┌───────────────────────────────────────────────────────────────────────┐
│ [■ Momentum Index | Period Score]                  [7D |30D| 90D | All]│
│                                                                        │
│ 111.8  (↑ +11.8 Climbing)                     (All) Daily Weekly Monthly│
│ Indexed to 100 on Nov 3 · weighted across 6 goals                      │
│                                         ┌─────────────┐          115   │
│                                         │Nov 24       │     ●──── 110  │
│ ───────── ─ ─ ─ ─ ─ ─ ─ ─ ─ ─ ─ ─ ─ ─ ─ │Momentum 106.1│─ ─ ─ ─ ─  100 │
│      ╲___╱‾‾╲__╱                ●       │● Score   91%│           95   │
│ Nov 3        Nov 10       Nov 18 │      Nov 25       Dec 2            │
│ ── Momentum Index   - - 100 = start of period                          │
└───────────────────────────────────────────────────────────────────────┘
```

- **Metric toggle (top-left):** an `ink` segmented control. The selected segment is solid ink (white ink in dark), which makes it the strongest control on the card.
- **Timeframe (top-right):** `7D / 30D / 90D / All` in a neutral segmented control with a white thumb. `All` aggregates to weekly points (or bars) once N > 90.
- **Cadence filter (right of the figure):** a quiet chip row, `All / Daily / Weekly / Monthly`. The selected chip gets a `border-strong` outline and 600 weight. It filters which goals feed the index.
- **Hero figure:** Hero type. Momentum shows one decimal place. Score shows an integer plus a half-size `%`.
- **Delta pill:** 30px pill with a semantic wash, hairline, `-ink` text, and an 18px solid icon disc (↑ / − / ↓).
  - Momentum: `last − 100`. Score: mean of the latest half of the window minus mean of the prior half, in `pts`.
  - |Δ| < 0.5 → `0.0 Steady` (amber). Δ ≥ 0.5 → `Climbing` (emerald). Δ ≤ −0.5 → `Slipping` (rose).
  - The minus sign is a true `−` (U+2212). The plus sign is always shown.
- **Subtitle:** states the baseline and the scope in `ink-3`.
- **Momentum mode:** 2px ink line with round joins. Flat 5% ink area wash down to the plot floor. The 100 base line is `chart-ref` 1px with a `3 4` dash (the only dashed line in the system). The end dot is r 4 with a 2px surface ring.
- **Score mode:** columns ≤ 18px wide with a 2px surface gap and a 4px rounded top on a square baseline. Each column is colored by threshold: ≥ 80 done, 50–79 semi, < 50 miss. A 3-swatch legend is always visible under the chart.
- **Axes:** y labels on the **right** (financial convention, so the latest value sits next to its label), 11px `ink-3` tabular. 4–6 ticks anchored on 100, with step 2 / 5 / 10 / 20 chosen by span. x labels: every point when N ≤ 8, otherwise 5 labels (3 on mobile), with first and last anchored to the edges. Gridlines are solid 1px `--pg-grid`.
- **Crosshair:** a 1px `border-strong` vertical rule plus an r 4.5 ink dot with a surface ring. In score mode a `surface-sunken` band sits behind the hovered column instead.
- **Tooltip:** `surface-inverse`, radius 10, `shadow-lg`, min-width 148. It shows the date in muted text, `Momentum 106.1`, then `● Score 91%` with the status dot. It sits 16px above the point, flips below if it would clip, and is clamped inside the plot.
- **Interaction:** pointer-move snaps to the nearest point. On mobile, tap-and-drag scrubs and release hides the tooltip. Every series is also available as an accessible table (`role="img"` + `aria-labelledby` title updated with mode and range).
- **Size:** plot height 280 desktop / 210 mobile.

### 4.2 Weighted goal row

```
 ┌────┐  Deep work · 3 hours                    ╭─────────────────────────╮
 │ W9 │  Daily · 12-day streak                  │(✓ Done) ○ Semi  ○ Miss  │
 └────┘                                         ╰─────────────────────────╯
```

- **Grid:** `44px | 1fr | auto`, 12px padding, 14px gap, `radius-md`. Dividers are a 1px hairline inset from the title column (left 70px), so the weight column reads as one clean rail. Hover shows a `surface-hover` fill and hides the neighbouring dividers.
- **Weight pill:** 44×30 pill, `border-strong` outline, Jakarta 700 12px `W{n}` (1–10). Weights **≥ 8 invert to solid ink**, so heavy goals stand out at a glance without adding any color. A tooltip shows "Weight 8 of 10".
- **Title:** Inter 600 15/20. **Meta:** cadence · context (streak, progress, due date) in 12px `ink-3` with a 3px dot separator.
- **Tri-state selector:** a `surface-sunken` pill track with 3px padding and three equal segments of 34px height (min 76px wide desktop, full row width on mobile, a 44px+ tap target including the track).
  - Unselected: `ink-3` label with an empty 18px ring icon (`border-strong`).
  - Selected: semantic `-soft` wash, `-line` hairline, `-ink` label, and `shadow-thumb`. The icon fills with a solid semantic disc and white glyph: **✓ Done · ◐ Semi · ✕ Miss**.
  - Tapping the selected segment again clears it (unlogged). Press uses `scale(.95)`, and the wash settles with `--pg-ease-tap` over 220ms. Haptic on native: light impact.
  - ARIA: `role="radiogroup"` with a label like "Status for Deep work". Arrow keys move between segments.
- **Scoring:** Done = 1.0 × w, Semi = 0.5 × w, Miss = 0. Period Score = Σ credit / Σ weights.
- **Mobile:** the selector moves to a second line spanning the full width.

### 4.3 Today summary card (Overview, right column)
This card shows the Display score `68%`, then a signed trend versus the 6-day average (`▲ 1 pt`, colored by direction). Below that is a **10px segmented weight bar**: done, semi and miss segments with 2px gaps, and the unlogged remainder showing as track. Then come four key/value rows with dots (`20 / 34 wt`). At the bottom of the card is a **last-7-days column chart**, 72px tall, with columns colored by the status thresholds and the "Today" label in ink at 700 weight.

### 4.4 Nutrition (Overview strip + Nutrition tab)

**Overview strip:** one card with a header row (`Nutrition` · ghost pills `Copy yesterday`, `Saved meals`). Below it are 4 tiles separated by hairlines (2×2 under 1040px, stacked on mobile), then 4 meal tiles.

| Tile | Content |
|---|---|
| **Remaining** | `1,240 kcal` tile number, a 6px ink meter (eaten / goal), then the equation row `Goal 2,200 · Food 960 · Exercise 0` |
| **Macros** | Protein / Carbs / Fat. Each is a label + `92 / 160 g` above a 6px meter in **ink**. **Over budget → the meter turns `miss` and fills 100%**. This is the only time color appears here. |
| **Water** | `1.5 / 2.0 L`, eight 10px pill segments (250 ml each, ink when filled), and a full-width ghost `+ 250 ml` (1 tap) |
| **Body weight** | `78.4 kg`, then `7-day avg 78.9 kg`, then a trend (`▼ 0.6 kg / wk`, colored by the user's goal direction). The sparkline shows daily weigh-ins as 1.75px `chart-muted` dots and the 7-day moving average as a 2px ink line with an end dot. |

**Meal cards:** Breakfast / Lunch / Dinner / Snack, `radius-md`, hairline. Each shows the name (600) and `420 kcal · Oats, berries, whey` (the description is hidden on mobile), plus a 32px circular `+`. Empty meals use a **dashed `border-strong`** with "Nothing logged" text, so gaps are obvious without any red.

**Nutrition tab (full dashboard):**
1. **Remaining hero:** a Display number plus the equation row, and a 10px meter that turns rose with `−120 over` once exceeded.
2. **Macro bars:** as above at 8px height, with grams left shown at the right edge.
3. **Meal groups:** four stacked cards. Each has a header (`Breakfast · 420 kcal`, with `+ Add` on the right) and food rows (name, serving in `ink-3`, kcal tabular on the right) with a swipe-to-delete action in rose.
4. **Quick log row** (sticky above the bottom nav on mobile) with three pills: `Saved meals ▾` (opens a sheet of 1-tap meal templates showing kcal and macros), `Copy yesterday` (a confirm toast with Undo), and `Scan`.
5. **Water bar:** the 8-segment pill row, plus a `+250` / `+500` split button. A long press sets a custom amount.
6. **Body weight card:** a 30-day line (7d MA in ink, raw values as dots) with a `+ Weigh in` ghost pill. The headline is `78.4 kg · 7d avg 78.9 · ▼0.6/wk`.

### 4.5 Buttons, controls & feedback
- **Primary:** 44px pill, ink fill, 600/14. **Ghost:** surface with hairline. **Small:** 32px with 13px text. Icons are 14–16px with a 2px stroke.
- **Segmented (neutral):** sunken track, raised white thumb. **Segmented (ink):** solid ink thumb, reserved for the single most important mode switch on a screen.
- **Focus:** a 2px `--pg-focus` outline at 2px offset on every interactive element.
- **Toast:** `surface-inverse`, radius 14, bottom-center, 4s, one action (`Undo`).
- **Empty states:** one line of `ink-2` text plus a ghost action. No illustrations.

---

## 5. Android home-screen widgets

Both widgets are 4×2 cells (≈ 320×150dp), with radius `2xl` (28dp, matching the Material You launcher mask), padding 16dp, `surface` background with no border (the launcher supplies the edge), and dynamic light/dark from system. Numbers use Jakarta 700 tabular. Tapping deep-links into the app.

### 5.1 Momentum widget (4×2)
```
╭──────────────────────────────────────────────╮
│ ▣ Momentum                         7D        │  ← 12sp/600 ink-2 · 11sp ink-3
│                                              │
│ 111.8                     ╱‾‾●               │  ← 34sp hero · sparkline 140×44dp
│ (↑ +11.8 Climbing)   ___╱                    │  ← delta pill 24dp
│                     ─ ─ ─ ─ ─ ─ 100          │
│ Today 68%  ·  5 of 6 logged                  │  ← 12sp ink-3
╰──────────────────────────────────────────────╯
```
- The sparkline shows the 7 daily index values as a 2dp ink line with a dashed 100 baseline and an end dot. There are no axes.
- The delta pill uses the same semantics as the app, at 24dp height.
- Tap → Overview, with the hero set to 7D.
- In the 2×2 fallback, the sparkline is dropped and the number and pill stay.

### 5.2 Today snapshot widget (4×2)
```
╭──────────────────────────────────────────────╮
│ Today · Wed 2                 68%            │
│ ✓ Deep work        W9   ◐ Strength      W6   │  ← 2-col goal grid, max 4,
│ ✓ Read 30 pages    W3   ○ Weekly review W6   │    heaviest unlogged first
│ ─────────────────────────────────────────── │
│ 1,240 kcal left   ▬▬▬▬▬▬▬▬▬▬░░░░░░   💧 6/8 [+]│
╰──────────────────────────────────────────────╯
```
- Goal cells use 14sp text with a 16dp status disc (✓ / ◐ / ✕ / empty ring) and a trailing `W{n}` in ink-3.
- **Tapping a disc cycles Done → Semi → Miss → empty in place**, using an Android 12+ interactive widget action. The app doesn't need to open.
- The footer shows remaining kcal with a 4dp meter (rose when over) and a water count with a 32dp `+` that adds 250 ml in place.
- The order is unlogged goals first, sorted by weight descending, so the most valuable undone goal is always visible.

---

## 6. Responsive breakpoints

| Width | Layout |
|---|---|
| ≥ 1041px | Top bar. Hero full width. Goals (8 cols) + Today (4 cols). Nutrition strip 4-up. Meals 4-up. |
| 901–1040px | Strip goes 2×2. |
| 641–900px | Goals and Today stack. |
| ≤ 640px | Bottom nav. 16px gutter. Hero controls become full-width segmented bars. Tri-state selector wraps to full width. Strip stacks. Meals 2-up without descriptions. Hero plot 210px. |

---

## 7. Implementation notes for `apps/web`

- `@import "../../design/tokens.css";` in the global stylesheet, then toggle `document.documentElement.classList.toggle('dark')`. Persist the choice, and default from `prefers-color-scheme`.
- Load fonts with `Inter:400;500;600;700` and `Plus Jakarta Sans:500;600;700;800` (`display=swap`). Apply `font-feature-settings: "cv11","ss01"` to Inter.
- Read chart colors from CSS variables at render time (`getComputedStyle`) so the chart repaints correctly on theme switch. The preview's `render()` shows the pattern.
- Never hard-code hex values in components. If a needed value is missing, add a token.

## Overview

The Dot/480 system is built like firmware for a physical LED-matrix panel that learned interface design — every widget is a fixed grid of individually-addressable dots, rendered on a near-black surface, framed by a single hairline card border. There is exactly one accent color in the entire system, and it is doing all the work: **Signal Red** (`{colors.dotActive}` — `#FF3B30`), used for every active state, every recording/live indicator, every progress fill, and the one glowing dot that marks a widget as "on." Every other dot in the system sits in a narrow band of cool greys. Nothing else competes for attention.

The system's character comes from **quantization** — no gradients, no soft blends. Every visual (a clock digit, a heartbeat line, a photograph) is first reduced to a scalar field, then resampled onto a fixed dot grid, then posterized into a small number of discrete size/opacity steps (`{grid.quantizeSteps}` — default 5). This is what gives Dot/480 its "hardware, not software" feel: the eye reads dot-density the way it reads an old OLED segment display, not the way it reads a modern photographic UI.

Two surface tones do all the work: `{colors.bg}` (near-black canvas) behind everything, and `{colors.surface}` (a half-step lighter charcoal) for every card. Cards never use shadow for separation — only a 1px `{colors.hairline}` border at low opacity. Corner rounding is a single continuous knob (`{rounded.squircleExponent}`) rather than a fixed radius scale, letting every card interpolate between a sharp square and a soft squircle without a second token.

**Key Characteristics:**
- Single-accent system: `{colors.dotActive}` (Signal Red) carries every live/active/progress state. Everything else is monochrome grey-on-black.
- Field-first rendering: every widget — text, icon, chart, photo — is generated from a sampled scalar field, never hand-drawn per-pixel. This is what makes density, size, and shape globally tunable.
- Quantized dot sizing: `{grid.quantizeSteps}` posterizes continuous field values into discrete dot-radius steps, producing the signature "chunky LED" look rather than smooth photographic gradation.
- Bitmap dot-font at every text role, from `{typography.microDot}` (5×7 grid) up to `{typography.heroDot}` (large multi-line block glyphs) — no serif, no italic, no variable weight.
- Card library leans on a hairline `{colors.hairline}` border and `{colors.surface}` fill; there is no elevation/shadow system.
- Signature decorative element: the small `{component.statusDot}` (~4–6px solid red circle) anchored to the top-right corner of any card reporting a live/active state.
- Uniform 3×3 (or 3×N) card grid as the default composition — every reference board in the system follows this same rhythm.

## Colors

> **Source tokens:** derived from the `dot480` and `deerflowMosaic` theme presets defined in `src/engine/theme/tokens.ts`. Both presets share the same role structure; only the surface warmth and accent hue shift between them.

### Brand & Accent
- **Signal Red** (`{colors.dotActive}` — `#FF3B30`): the entire brand. Every progress fill, every "live/recording/listening" indicator, every active-state dot, every destructive action.
- **Signal Red Dim** (`{colors.dotActiveDim}` — `#B8241A`): pressed/dimmed state for active elements — one step deeper than the accent, used when a red dot needs to read as "was active" rather than "is active."
- **Amber Wash** (`{colors.accentAmber}` — `#D98A3D`): reserved for the `deerflowMosaic` hero-preset only (ambient background lighting behind photoreal mockups); never appears on flat `dot480` chrome.

### Surface
- **Base Canvas** (`{colors.bg}` — `#070809`): the page/app background behind every card. Effectively black.
- **Card Surface** (`{colors.surface}` — `#111315`): every widget card sits on this — one perceptible step lighter than `{colors.bg}`, never a shadow.
- **Surface Raised** (`{colors.surfaceRaised}` — `#1B1E21`): nested elements inside a card (list rows, settings items, chat bubbles).
- **Hairline** (`{colors.hairline}` — `rgba(255,255,255,0.08)`): 1px card border, divider between list rows, table rule.

### Dot Grey Scale (the actual "ink" of the system)
- **Dot Idle** (`{colors.dotIdle}` — `#8A8F98`): default dot color at full field value (1.0) — used for the brightest part of any static widget.
- **Dot Mid** (`{colors.dotMid}` — `#5B5F66`): mid-value field dots — most of a typical widget's dot population lands here.
- **Dot Faint** (`{colors.dotFaint}` — `#2E3033`): lowest non-zero field value — barely-there background texture (e.g. inactive settings icons, unselected list dots).

### Text
- **Label** (`{colors.label}` — `#C7CBD1`): card eyebrow labels ("HOME", "MUSIC", "SYSTEM") — always uppercase, always `{typography.caption}`.
- **Value** (`{colors.value}` — `#F2F3F5`): primary dot-font numerals/short strings (clock time, percentages, scores).
- **Mute** (`{colors.mute}` — `#81858B`): secondary metadata under a primary value (date, sub-label, unit). ≥ 4.5:1 on every surface (T6 lifted it from `#6E7278`, which was 3.46:1 on `{colors.surfaceRaised}`).

### CSS colour roles (chrome)
The page chrome reads these custom properties (`src/tokens.css`), never a hex. Values are today's dark palette (`dark_signal`); the theme CSS (`src/site/theme/themes.css`, generated; see Theme below) sets the same names per scheme and accent, plus the accent family (`--red-text`, `--red-line`, `--red-halo`, ...). An alpha variant is written where it is used, `color-mix(in srgb, var(--role) N%, transparent)`, so it follows the role. `scripts/site/css-tokens.ts` fails on a colour literal anywhere else (the two token files excepted).

| CSS token | Value | Design token | Role |
|---|---|---|---|
| `--red` | `#FF3B30` | `{colors.dotActive}` | the one accent: active, live, selected (the theme's accent, whatever its hue) |
| `--bg` | `#070809` | `{colors.bg}` | the room behind everything |
| `--panel` | `#0D0F11` | — | the bezel: editor chrome, docked bars |
| `--surface` | `#111315` | `{colors.surface}` | the card glass |
| `--raised` | `#1B1E21` | `{colors.surfaceRaised}` | menus, rows, fields |
| `--line` | `rgba(255,255,255,.08)` | `{colors.hairline}` | 1 px borders and rules |
| `--line-strong` | `#3A3D42` | — | solid quiet ink: grab handles, grips, off glyphs |
| `--tint` / `--shade` | `#FFF` / `#000` | — | the light and the dark mixed into washes, lines, scrims, shadows, masks |
| `--well` | `#000` | — | the recess below the surface: code wells (light: the brightest paper) |
| `--scrim` | `rgba(0,0,0,.55)` | — | backdrop behind sheets and dialogs |
| `--value` | `#F2F3F5` | `{colors.value}` | primary text |
| `--label` | `#C7CBD1` | `{colors.label}` | labels, secondary text |
| `--dot-idle` | `#8A8F98` | `{colors.dotIdle}` | native controls (`accent-color`), the essay's meta grey, quiet text (≥ 4.5:1) |
| `--mute` | `#81858B` | `{colors.mute}` | meta, sub-labels, units (≥ 4.5:1) |
| `--dot-mid` | `#5B5F66` | `{colors.dotMid}` | quiet bars |
| `--dim` | `#65696F` | — | **not text**: quiet glyphs and off states (the editor's grip, lock, hidden eye), ≥ 3:1 (WCAG 1.4.11) |
| `--dot-faint` | `#2E3033` | `{colors.dotFaint}` | off switches |

**Chrome materials** (T1, docs/LAYOUT-THEME-PLAN.md §1b). Built from the roles above, so a theme swap carries them.

| CSS token | Built from | Use |
|---|---|---|
| `--line-dot` | `--tint` at 24% | the ink of a dotted hairline |
| `--hair-x` / `--hair-y` | a 1 px `--line-dot` dot every `--hair-pitch` | rules and dividers: `border-bottom: 1px solid var(--line); border-image: var(--hair-x) 1` (`--hair-y` for a vertical divider). Card and panel *edges* stay the solid `--line` |
| `--line-hover` | `--tint` at 28% | the outline of a hovered or focused outlined control |
| `--card-edge` | inset 1 px `--tint` at 4% | the card's top-edge highlight (with its single hairline) |
| `--wash-hover` / `--wash-press` | `--tint` at 5% / 9% | hover is a lightness lift, press one step more; never a colour change |
| `--glow`, `--glow-halo`, `--glow-wash` | `--red`: a 1 px ring + 16 px halo at 30%; the halo alone; a 12% wash | **the one signature effect**, only on active, focus and live selectors (the lint enforces it) |
| `--glass` / `--glass-blur` | `--raised` at 84% / `blur(16px) saturate(140%)`; phones and coarse pointers 92% / `blur(8px)` | the glass layers only: the editor's menus and ⌘K (the site's menus, popovers and sheets are the solid popover, › Chrome components › menu) |
| `--shadow-raised` | `--shade` 40% spread, a .5 px `--shade` ring, an inset .5 px `--tint` top | every raised layer, toasts and tooltips |
| `--shadow-pop` | `--shade`: a 24 px drop at 36% pulled in 6 px, and a 6 px one at 18% | the solid popover (both MORE menus, DISPLAY, THEME, the phone sheets): short and soft, no halo |

## Typography

### Font System
Dot/480 has **no conventional font family** — every text role is a precomputed bitmap dot-grid glyph set (see `bitmapFont.ts`), not a rasterized TTF. Latin letters, digits, and punctuation use a hand-authored 5×7 base grid; larger display sizes reuse the same glyph proportions scaled to 7×9 or 9×13 grids rather than switching typeface. CJK and any glyph outside the curated set fall back to a live-rasterized SDF pass over **Noto Sans SC**, sampled onto the same dot grid so it never visually breaks continuity with the bitmap font.

The bitmap tiers have no italic, no variable weight, and no letter-spacing tuning (the opt-in dot type below has all three) — hierarchy is built entirely from **grid size** (how many dots tall a glyph is) and **color** (`{colors.value}` vs `{colors.label}` vs `{colors.mute}`), never from a second typeface.

### Hierarchy — TILE cards (the reference-fidelity standard)

Cards are `TILE` rasters: **144×144 dots at 2.25px** (`src/widgets/types.ts`), label row included (`chrome: 'dots'`), style `tileStyle`. The references mix dot pitches inside one card — tiny dots for labels and grids, big dots for hero numerals — so every tier above body text sits on its own coarser **lattice** (`Layer.lattice`): a 5×7 pixel is one *bigger* dot, never a cluster of small ones.

| Token | Helper | Lattice | Glyph | Use |
|---|---|---|---|---|
| `{typography.label}` | chrome / `T.text`, `caption()`, `footer()` | 1 | 5×7 (advance 6 cells ≈ 4% of card) | Card label, captions, footers, units, grid ticks |
| `{typography.body}` | `T.big(s, col, row, { lattice: 1.25–1.3 })` | 1.25–1.3 | 5×7 | Sub-lines ("SFO — LHR", "03 AHEAD", "LISTENING") |
| `{typography.value}` | `T.big(..., { lattice: 1.6–2 })` | 1.6–2 | 5×7 | Stat values, units beside heroes ("H", "M", "W") |
| `{typography.hero}` | `T.big(..., { lattice: 2.5–3, smooth: true })` | 2.5–3 | numerals: hero face, 14 dots tall; letters: 10×14 Scale2x | Clock/stat heroes ("7H 42M", "247", "A-07") |
| `{typography.display}` | `T.big(..., { lattice: 3.5–4, smooth: true })` | 3.5–4 | numerals: hero face; letters: 10×14 Scale2x | One-word posters ("14A") |

`smooth` upsamples a glyph 2× with Scale2x: strokes two dots thick, diagonals stepping one dot — the reference numeral weight.

**Hero faces** (`src/engine/fields/heroFaces.ts`, `face` on `T.big`). `smooth` text made only of digits, `. : % - +` and spaces is drawn from hand-drawn bitmaps, one pixel per lattice dot, in place of the Scale2x upscale. Each face keeps one stroke weight and cuts corners on a 45°. A slant is three dots per row in a two-dot face and one in `fine`. Digits are tabular. Three faces:

| Face | Stroke | Digit box | Boards |
|---|---|---|---|
| `twin` (default) | 2 dots, corners cut by two dots | 10×14 | charts, components, henry3, ir, ride, dash-nav and every card that sets no face |
| `fine` | 1 dot, corners cut by one dot | 8×14 | dash except dash-nav, watch, motion |
| `condensed` | 2 dots, flat sides | 8×14 | levels, the HIVE game page, and the departures platform and minute numerals (split-flap, on a 4-cell pitch) |

A hero read as a field (a card mask, the lens) passes `mask: true` and keeps the Scale2x glyphs.

Text rules (`bigText` in `src/engine/layout.ts`, behind `T.big` and the chart labels):
- **No caption tier below lattice 1.** Captions and footers land on card cells, never between them. The old 0.72 caption tier is gone (exceptions below). A caption that does not fit at lattice 1 gets shorter words; the full credit lives on the widget page.
- **`caption(s)` and `footer(left, right, row)`** (`src/widgets/captions.ts`) are the one caption and footer every TILE kit uses. The caption sits top-right on the label's row (row 0) in `{colors.dotMid}`. The footer puts a counter left in `idle` and one stat right in `mid`.
- **`smooth` needs a lattice of 1.5 or more** (`SMOOTH_MIN_LATTICE`), so smooth text is at least 21 rows tall. Below that, `T.big` draws the plain 5×7 glyph at twice the lattice: the same size with one-dot strokes. Hero and display numbers (the charts readout on lattice 2, clocks, speeds, scores) stay smooth. A glyph used as a relief or engraving mask (`mask: true`) keeps Scale2x at any lattice, since it is carved, not drawn as dots. A unit or `%` drawn plain beside a smooth number is a separate label and stays plain.
- **`scale` multiplies the lattice**, so one font pixel is always one dot. A non-uniform scale (`[1, 1.4]`, tall poster type) spaces columns and rows apart on their own pitch and draws round dot sites sized by the narrower pitch.

**Exception: the mosaic board.** Its cards keep the 0.72 caption tier (`CAP` in `mosaic.ts`) as their second type size, as on the reference sheets it is built from. At lattice 1 those labels collide on most of its cards, so moving it off the tier is a relayout of its own (#269, Later). The HIVE game page (`src/game/render.ts`) keeps its 0.72 instruction captions for now too, since they need shorter copy first.

Rings, arcs, rays and dot sliders use **dot sites** (`T.dotRing` / `T.dotLine` / `T.dotDisc` / `T.dotBars` / `T.dots`): evenly spaced dots along the curve, never square-grid rasters. A red marker or status dot is a single site dot (`T.dots([[x, y]], 7–9)`).

Legacy `CARD` (80×74 @ 4px) cards still render, with whole-dot `scale` text (`L.text(..., { scale: [2, 3] })`) and the CSS card header; new cards should be TILE.

### Dot type (variable stroke font, C8)
A second, opt-in face for display and kinetic type: `src/engine/type` (`typeField` / `typeLayers` / `typeFrame`). Glyphs (A–Z, 0–9, punctuation) are hand-authored **centrelines** in a 10-unit cap box; the outline is the signed distance to them, so one field gives every size and four axes: `weight` (stroke 0.7–3.1 units), `width` (×0.6–1.4), `roundness` (curves and stroke ends are superellipses, n = 2 + 10(1 − r)²: 1 round, 0 squarish) and `slant` (shear). Upright static text is **hinted**: cap line, baseline, stems and arc boxes snap to the lattice, strokes round to whole dots, and its field rounds every edge dot to 0 or 1 at one half, so curves and counters carry no grey specks. Moving or slanted text is unhinted, and its edge dots take part values that the sampler quantizes. Spacing is proportional, with kerning from side profiles (AV, LT, TA tuck in). Big type sits on a coarser `lattice` through `typeFrame`, like `T.big`. Kinetic helpers: `typeMorph` (SDF blend, letter-by-letter `sweep`), `typeMigration` (dot flight word to word), `marqueeField` (offset in 1/`sub` cell steps), `waveGlyphs` / `bounceGlyphs` / `weightWave` / `breathe`. CJK and emoji go through an offscreen-canvas luma raster **in the browser only**. Node and goldens skip them. The 5×7 bitmap font stays the label/body face, and `textAt` output is unchanged. Board: `?board=type`.

### Principles
Every size in the hierarchy is a strict multiple of the base grid unit — there is no arbitrary in-between size. Weight is simulated by dot density, not a bold-font variant: a "heavier" numeral is achieved by widening `{grid.pitch}` or increasing `{dotStyle.sizeMax}` for that glyph's field, never by swapping a font file. This keeps every text role rendering through the exact same `Field → Sampler → Renderer` pipeline as every icon, chart, and photo in the system.

### Chrome type (CSS)
The page chrome around the cards (topbar, pickers, editor, sheets, essay) is real text. Sizes are tokens named by **role and size** (`src/tokens.css`, rem on a 16 px root); the family is set separately (`--mono` for UI, labels, numbers and meta; `--sans` = Oxanium for headings and prose). Weights 400 / 500 / 600. Line height and tracking have their own scales below. `scripts/site/css-tokens.ts` fails on a raw px or rem in `font-size` or the `font` shorthand, and on a raw value in `letter-spacing`, `line-height` or the shorthand's line height.

| Token | Size | Use |
|---|---|---|
| `--fs-tag-8` | 8 px | in-card hints only |
| `--fs-tag-9` | 9 px | card labels, keycaps, glyph marks (a caret, the grip: an icon in `.glyph-mark` takes this size), on-canvas badges (the editor's gap readout, a thumbnail label) |
| `--fs-label-10` | 10 px | the card header only |
| `--fs-label-11` | 11 px | the card's action row only |
| `--fs-label-12` | 12 px | **the chrome minimum**: labels, tabs, buttons, menus, the editor, sheets, meta (uppercase mono, `--track-caps`) |
| `--fs-copy-14` | 14 px | short prose in the display face: the intro's link, board and group blurbs, board intros (`.board-intro`, under the grid), changelog summaries |
| `--fs-copy-16` | 16 px | body copy; phone form fields (no iOS focus zoom) |
| `--fs-lead-18` | 18 px | the page's inherited size; essay prose; the home intro (desktop) |
| `--fs-title-20` / `-24` / `-28` | 20 / 24 / 28 px | titles (28: the widget page) |
| `--fs-h1-page` | `clamp(30px, 6vw, 44px)` | legal page title |
| `--fs-h1-hero` | `clamp(38px, 5vw, 72px)` | hero heading |

**Line height.** Unitless, so a child that sets its own size keeps the ratio. `1` (a box one line tall: buttons, tabs, pills) and `0` stay raw; a box sized by a token may use it (`/var(--tap)`).

| Token | Value | Use |
|---|---|---|
| `--lh-tight` | 1.1 | headings |
| `--lh-snug` | 1.35 | short lines: labels that wrap, menus, small headings, code |
| `--lh-body` | 1.5 | copy: blurbs, notes, lists, the X-ray panel |
| `--lh-loose` | 1.65 | long reads: essay prose, the About lede, the blog |

**Tracking.** Four steps, in em, so they follow the size. `--sans` prose and headings carry none (`0`).

| Token | Value | Use |
|---|---|---|
| `--track-snug` | .02em | mixed-case small text: fields, tooltips, list rows, keycaps, the essay's controls |
| `--track-label` | .06em | quiet labels: menu rows, pills, counts, the essay's control labels |
| `--track-caps` | .12em | uppercase mono chrome: buttons, tabs, nav, meta, the topbar |
| `--track-wide` | .16em | eyebrows, kickers, section and sheet heads, the card row |

Allowlisted one-offs (`scripts/site/css-tokens.ts`): the body's base (.18 px tracking, a 145% line that text setting only a size inherits as a length), the hero heading (−.095em, .86), the essay's contents list (1.9), the tooltip bubbles and the code editor (a px line height that is the box's height), and the shell (its dot grid). The editor (MAKE) is not on the scales yet.

**T6 type rules** (docs/LAYOUT-THEME-PLAN.md §5 T6):
- **12 px chrome minimum.** Under 12 px only inside a card (its own small print), keycaps, glyph marks and on-canvas badges. `scripts/site/layout.ts` fails a page where 10% or more of the chrome characters (outside cards; hidden and `aria-hidden` text skipped) are under 12 px, at all six widths.
- **Families by role:** `--mono` for UI, labels, numbers and meta; `--sans` (Oxanium) for prose (the intro, blurbs, the About lede, changelog summaries and entry titles, the widget page's blurb) and text headings. Prose carries no tracking. The legal pages set `--sans` to the same Oxanium file under its own name with `font-display: optional` (`src/legal/legal.css`), so their text never changes face after it paints (#779).
- **Names in dot type** (§1c #3): board names and the widget page's card name are drawn by the engine (`src/components/DotName.tsx`: `textAt` layers on a cell grid at pitch 3 for a board, 4 for a card, through `DotCanvas`), and wrap at word boundaries to their box. A board title `NAME — what it is` splits: the name in dots, the rest as a 12 px mono label on the name's bottom row. ALL, the category pages and ABOUT take the same title (one `.board-title` rule, #788). The canvas is `aria-hidden`; the heading holds the name as screen-reader text.
- **`text-wrap`:** `balance` on h1–h4, `pretty` on p, li, dd, figcaption and blockquote (`src/index.css`).

### Note on Substitutes
There is no substitute typeface — the bitmap dot-font *is* the typography system and ships as static data (`bitmapFont.ts`, ~2KB). Any environment that cannot run the sampler falls back to rendering plain system-monospace text at equivalent sizes, which is treated as a degraded/non-brand state, not a real substitute.

## Layout

### Spacing System
- **Base unit:** `{grid.pitch}` — the px distance between adjacent dot centers, default 4px (matches the reference sheet's "4PX GRID" label).
- **CSS tokens** live in one block, `src/tokens.css` (loaded by the app and the essay). Chrome spacing uses only these; `scripts/site/css-tokens.ts` fails on a raw px in margin, padding or gap (1 px hairline overlaps excepted). Gaps between blocks use only the three rhythm steps; there are no off-scale `calc(var(--space-1) * n)` values left (T2).

| Token | Value | Use |
|---|---|---|
| `--space-1` … `--space-5` | 4 · 8 · 12 · 16 · 24 px | inside controls and groups |
| `--space-6` … `--space-8`, `--space-10` | 32 · 48 · 64 · 128 px | between blocks and sections (there is no `--space-9`) |
| `--gap-group` | `--space-3` (12 px) | rhythm: inside a group |
| `--gap-action` | `--space-6` (32 px); `--space-5` (24 px) ≤ 760 px | rhythm: before actions, and between the top bar and a view |
| `--gap-section` | `clamp(--space-8, 8vw, --space-10)` | rhythm: between sections (the last board and the footer band, ABOUT's bands) |
| `--spacing-cardGap` (`{spacing.cardGap}`) | `--space-4` (16 px) | gutter between cards on a board |
| `--spacing-cardPad` (`{spacing.cardPad}`) | `--space-4` (16 px) | `dot-card` padding |

- **Universal grid rhythm:** every board in the reference set composes as a 3-column card grid with equal `{spacing.cardGap}` gutters — this is the default composition, not one option among many.
- **Card internal padding:** `{spacing.cardPad}` on all sides, with the eyebrow label sitting flush to the top-left and any `{component.statusDot}` flush to the top-right.

### Layout tokens

| Token | Value | Use |
|---|---|---|
| `--frame-max` | 90rem (1440 px) | the frame (`.shell`), its side padding included |
| `--frame-pad` | `clamp(16px, 3vw, 40px)` | the frame's side padding |
| `--frame-inset` | `max(0, (100cqi − --frame-max) / 2) + --frame-pad` | the frame's content edge from the viewport edge, for fixed or full-bleed things (the editor bar, the widget page's pinned toolbar). `body` is an inline-size container, so `100cqi` is the page width without the scrollbar; full-bleed widths use it, never `100vw` (which counts the scrollbar and overflows) |
| `--card-max` | `min(62svh, 520px)` | the widest (so, for square cards, the tallest) a board card gets; a wider column centres it |
| `--card-min` | 240 px | the narrowest a card gets, on every board, before the grid drops a column (› Board grid) |
| `--card-max-wide` | (62svh − 2 × card pad) × 16 / 9 + 2 × card pad | the widest a `wide` board's 16:9 card gets (› Board grid). A card showing its phone form sets it from that form's shape (`--narrow-shape`, cols / rows) |
| `--board-cols-max` | 3; 4 under `html[data-cards="m"]`; 99 (no cap) under `"s"` | the most columns every board shows at the visitor's CARD SIZE (› Board grid) |
| `--board-cols-min` | 1; 2 under `html[data-cards="s"]` | the fewest columns a board shows: COMPACT keeps 2 on a phone (› Board grid) |
| `--measure` | 68ch | longest line of body text |
| `--measure-essay` | 680 px | the column of the blog, its posts, the lab and the legal pages (`src/essay/essay.css`): prose and figures line up on it. The site bar's content sits on the frame's edge instead, like the app's top bar (› Layout › Header) |
| `--cols` | set where it is used | a column count read by a grid's track math: the board grid's cap (`--board-cols-max`; `src/components/Board.css`, BROWSE's grid) and the shell screen's dot columns (set inline by `Shell.tsx`, `--d` = one dot) |
| `--gutter` | `(100cqi − 100%) / 2` | phone: the frame's side margin, from `src/site/mobile/shell.css`; full-bleed strips and the top bar pull out by it and pad back in |
| `--dot-target-min` / `--dot-hit-min` | `--tap-min`; `--dot-hit-min` is `--tap` on a coarse pointer | an interactive card's accessibility overlay (`src/site/app/input.css`, the essay): the smallest focus box and hit box around a control drawn in dots (`ControlOverlay.tsx`) |
| `--hair-dot` / `--hair-pitch` | 1 px / 4 px | dotted hairline: a 1 px dot every 4 px |
| `--tap` / `--tap-min` | 44 px / 24 px | tap target on a coarse pointer / the WCAG 2.2 floor on a fine one. Every 44 px target size in CSS is `var(--tap)`; the fine-pointer hit floors (`--dot-hit-min`, `--ed-hit`, and the header's links and tabs, the tool dock, the group tabs and the intro's × through `src/site/app/tap.css`) are `var(--tap-min)`; the box grows around the type, which keeps its size (`scripts/site/layout.ts` `targets`) |
| `--app-top` | `52px + safe-area-inset-top`; `--tap + inset` in short landscape | phone: the sticky top bar's height |
| `--tabbar-h` | `58px + safe-area-inset-bottom`; `--tap + inset` in short landscape | phone: the tab bar's height, home indicator included |
| `--topbar-h` | 48 px | desktop: the sticky header's height; `html` scroll padding is this plus `--gap-group`, so a focused or scrolled-to target lands clear of it |
| `--pillbar-h` | 30 px; `--tap` + 2 px on a coarse pointer | widget page: a toolbar group's height (28 px buttons, `--tap` on touch, in one 1 px hairline); a phone's page starts a group step under its pinned card row with it |

### Stacking (z-index)

One scale in `src/tokens.css`. A layer one step over its neighbour is `calc(var(--z-x) + n)`; `scripts/site/css-tokens.ts` fails any other z-index except `auto`, `0` and `-1`.

| Token | Value | Use |
|---|---|---|
| `--z-raise` | 3 | inside a component, over its canvas: card action bar, X-RAY overlay; the editor banner (+2) and context menu (+5) |
| `--z-menu` | 20 | the editor's toolbar menus |
| `--z-sticky` | 30 | the sticky header (desktop and phone) and the legal pages' nav |
| `--z-dock` | 35 | the floating dock and the FPS meter |
| `--z-pinned` | 40 | pinned page controls: the widget page's toolbar, X-RAY panel; the widget page's more menu (+1), the X-RAY timeline (+5) |
| `--z-bar` | 50 | phone: the tab bar; the full-screen game sits level with it |
| `--z-app` | 60 | the full-screen phone editor; header popovers (theme picker, skin menu) |
| `--z-sheet` | 70 | sheets and their backdrop: editor sheet, palette backdrop, boss screen; the ⌘K palette (+2) |
| `--z-toast` | 80 | toasts |
| `--z-modal` | 90 | dialogs and tooltips; the tooltip's keycap (+1) |

### Frame and rhythm (T2, docs/LAYOUT-THEME-PLAN.md §3)
- **One frame, one left edge.** Every page is one centred column (`.shell`: `--frame-max` wide with `--frame-pad` inside it), with a dotted hairline down each side from 768 px. The top bar, the intro, the board picker, the board title, the grid, ABOUT's bands, the widget page's card, the footer band and the editor's first tool all start on its content edge, and the widget page's close button ends on its right edge (`scripts/site/layout.ts` checks ±1 px at six widths).
- **Rhythm.** Each block owns its top margin only, and every vertical gap between blocks is one of the three steps: top bar → view `--gap-action`; intro → picker → board title → grid `--gap-group` each; last block → footer band `--gap-section`. The probe fails on any other gap.
- **Measure.** Prose keeps `--measure` (the intro line, the ABOUT lede, the changelog); the intro's link and close sit beside the measured text, not under it.
- **Cards.** Every board shows its cards at one size, set by the visitor's CARD SIZE (› Board grid): 3 big cards a row by default, a card is square and never taller than 62svh.
- **Home hero.** The touchable card (`src/components/hero/`) floats right of the header from 1280 px (it is no taller than the header, so the grid does not move) and comes after the board below that: on a phone the cards come first.
- **Header.** The top bar is sticky and edge to edge (its content stays on the frame's edge) with the glass background. On desktop it hides while the page scrolls down and comes back on any scroll up or when focus enters it: a `scroll-state(scrolled)` container query on the root, no script, so a browser without it keeps the bar pinned. The phone bar stays pinned. Its dotted hairline shows only once the page has scrolled (`scroll-state(scrollable: top)`; the 1 px border stays, so nothing moves). The legal pages' nav works the same way. A card's page shows the same top bar in the same place (EXPLORE marked, the tool dock in it), so opening or closing a card moves nothing in the bar; its desktop frame doesn't scroll, so the bar never hides there. On a phone the card's own pinned row stands in for it. The app's top bar and the site bar of the blog, the lab and the legal pages share one layout (`src/site/bar/bar-layout.css`, #577): their content sits on the frame's edge (`--frame-inset`), and from 1100 px (where the app's controls fit their half of the bar) they are three columns, the brand at the start, the nav in the middle of the bar and the controls at the end, so the brand, the links and the end sit at the same x on every page. Narrower, each bar keeps its own row. LIVE DATA sits beside the brand on a live board at every width above the phone layout (761 px up); on a phone it keeps its place after the board name. The root keeps its scrollbar's room (`scrollbar-gutter: stable`, `src/site/scroll.css`), so a page with or without a scrollbar, or under an open sheet, doesn't move sideways. Layers that stop the page scrolling (sheets, the phone editor, the HIVE game) take the one lock in `src/site/scroll-lock.ts` (#576); where a browser drops the gutter under `overflow: hidden`, the lock pads the root by the width the page gained. The kept room shows the root's background colour above any layer, so while a sheet holds the lock the root takes the scrim laid over the page's colour, and no undimmed strip shows beside the sheet. `scripts/site/header-steady.ts` checks both.
- **Footer and board end.** The shell is at least a screen tall and `<main>` takes the slack, so on a short page the footer meets the bottom of the screen. A board ends with two toolbar groups, right-aligned: HOW IT WORKS (the blog's post on the engine) and NEXT BOARD. A category page ends the same way, with NEXT CATEGORY.
- **Footer band.** One band a section below the last block: the live number (dots drawn this visit, in dot type) over the site line: one identity line and the links, which wrap as whole links into balanced lines. No dead strip under it: the tool dock lives in the top bar on desktop and in TOOLS on a phone.
- **Figure legends.** One mono meta line under a figure: `FIG 03 · <subject> · <grid> · <pitch>` (`.fig-cap`, and the essay's `figcaption[data-fig]`).

### Categories and the board picker (#724)
Every board sits in exactly one of seven categories, listed once in `src/widgets/categories.ts` (id, label, blurb, search title and description, boards in order). A board's category is derived from that list (`categoryOf`), and `scripts/verify/categories.ts` fails when a board is in none or two, or a category is empty.

- **URLs.** A category page is `/<category>/`: `/ui-kit/`, `/dashboards/`, `/devices/`, `/live-data/`, `/play/`, `/art/`, `/experiments/`. `/live/` was already the LIVE board and `/lab/` the Lab page, so those two categories read LIVE and LAB but live at `/live-data/` and `/experiments/`. Boards stay at `/<board>/` and cards at `/widget/<slug>/`.
- **Picker.** One row of tabs: `ALL · UI KIT · DASHBOARDS · DEVICES · LIVE · PLAY · ART · LAB` (`.board-group-tabs`, real links with `role=tab`). Inside a category (its page or one of its boards) a second, quieter row lists its boards as chips (`.board-tabs`, the tab panel); ALL has no second row. On a phone each row is one sideways strip. The tabs use manual activation: ← → move focus, Enter or Space opens, because each tab is a page.
- **Category page.** The title counts cards and boards, then each board is a section: its name as a heading linking to the board, its card count, its blurb and its cards in the ALL grid (`src/components/browse/Category.tsx`, windowed like ALL, no paging). The chunk loads on demand.
- **Board page.** The category tab stays open and the board's chip is marked, which is the visible breadcrumb; NEXT BOARD goes to the next board in the same category. A card opened from a category page names it on its close button, and Back returns to the category at the same scroll.
- **Search.** Each category page has its own title, description, canonical, static HTML block, sitemap entry and a `BreadcrumbList` (Matrix › category); board and card pages add the category to their trail.

### Board grid (T3, docs/LAYOUT-THEME-PLAN.md §3)
Every board shows its cards at the same size, and only the visitor's CARD SIZE changes it (the owner's rule, 2026-12-27). A board can't ask for more or fewer columns, whatever it holds. The grid (`.board-grid`, `src/components/Board.css`, loaded with the board view; the orphan rules ALL shares stay in `src/site/app/grid.css`) is `repeat(auto-fill, minmax(--card-min, 1fr))`, so the column count follows the frame's width, held between the CARD SIZE bounds: at most `--board-cols-max` columns and at least `--board-cols-min`. The track's minimum is `clamp(width of the cap's columns, --card-min, width of the floor's columns)`. `columns` in the manifest is the reference sheet's count: snapshots and the entry stagger use it, the site grid does not.

**The one exception** is a board of wide cards, `density: 'wide'` in `src/widgets/manifest.ts` (FRAMES): one 16:9 card a row at every width and CARD SIZE. The card keeps its grid's shape (not square) and is `--card-max-wide` at most, the widest a card no taller than 62svh can be, centred in the frame. On a phone (under 600 px) the FRAMES cards switch to a 4:3 crop of the same scene (› Phone form).

**CARD SIZE** (owner feedback on round 3: T3's 5 a row at 1440 lost the cards' impact and detail; 3 a row is the default again, and the visitor can choose). Three sizes, set as `html[data-cards]` (`src/site/cards.ts`): only CSS custom properties change, so nothing re-renders. The pick is kept in localStorage `dot480:cards`, and the theme boot script sets the attribute before first paint, so a reload does not reflow. The control is a segmented radio group (LARGE / MEDIUM / COMPACT) under the theme in the THEME popover, under TOOLS › DISPLAY on a phone, and in ⌘K as "Card size: large / medium / compact". A missing attribute reads as LARGE.

| CARD SIZE | `data-cards` | Columns at 1440 / 1280 / 1024 / 768 / 390, on every board | Card at 1440 |
|---|---|---|---|
| LARGE (default) | `l` | 3/3/3/2/1 | ~440 px |
| MEDIUM | `m` | 4/4/3/2/1 | ~330 px |
| COMPACT (T3's grid) | `s` | 5/4/3/2/2 | ~260 px |

- **Square, capped.** Cards are square at every width (phones too) and at most `--card-max`; on a wide, short screen the card stops and centres in its column. A `wide` board is the one exception: its 16:9 cards keep their grid's shape.
- **Card internals** follow the card, not the viewport: each board card is a size container (`card`). Under 240 px the hint verb goes and the label sits tighter.
- **Orphans.** A last row less than half full is centred under the row above; a fuller one stays on the columns. A board's only card (WORLD TREE) is always centred. It is never stretched. The column count per width comes from container queries on the grid (`board-grid`) that mirror auto-fill: n columns when the grid is at least n·`--card-min` + (n−1)·`{spacing.cardGap}` wide, up to the CARD SIZE cap (the queries are keyed by `html[data-cards]` too). Change the tokens and these queries together.
- **Grid style** (owner decision 10). The default is separated cards: a `{spacing.cardGap}` gutter, a radius-12 card, a hairline. The alternative, `html[data-grid="ruled"]`, is edge-to-edge cells with dotted rules: each cell draws its rules and the quarter of a 5×5 dot cross at each corner (in `--mute`, ≥ 3:1). Cells overlap by the 1 px rule, so a cross is whole only where four cells meet, a T on an outer edge and an L at a corner, and nothing is drawn where there is no cell. Ruled orphans stay on the columns.
- **Checks.** `scripts/site/layout.ts` (6 widths) gates one full row above the fold at 1440 (≥ 3 whole cards) and the LARGE columns per width of home, components, deerflow12, lock, heal and tree, which must all be the same. It also runs each CARD SIZE at 1440, 1280 and 390, and checks that no board gains a column as the width shrinks, that orphans sit right, and that cards are square. `--grid ruled` runs it on the alternative. `scripts/site/theme-boot.ts` checks that a stored size is on `<html>` when `<body>` starts and that the grid's first layout already has its columns; `scripts/site/theme-picker.ts` checks the control (radio semantics, keyboard, persistence, the phone sheet, ⌘K).

### Grid & Container
- **Default board size:** 3×3 card grid at 1:1 aspect per card (matches every reference board). A 3×4 variant is supported for taller compositions (DeerFlow Mosaic hero board).
- **Card aspect:** square by default; wide cards (2 columns) permitted for content that needs horizontal room (waveforms, message lists, chat input).
- **Widget internal grid:** each widget declares its own `{grid.cols} × {grid.rows}` independent of card px size — density (`{grid.pitch}`) is what reconciles "how many dots" with "how many pixels," so the same widget config renders correctly at any card size.

### Whitespace Philosophy
Whitespace in Dot/480 is *dot absence*, not empty px. A "quiet" card (e.g. the `home-quiet` occupancy widget) achieves visual calm by having most grid cells return a near-zero field value — sparse dots on black — rather than by adding padding. Card-to-card spacing stays fixed at `{spacing.cardGap}` regardless of a widget's internal density; the grid rhythm never adapts to content.

## Elevation & Depth

| Level | Treatment | Use |
|---|---|---|
| 0 — Flat | No border | Base canvas, full-bleed photoreal hero backgrounds (`deerflowMosaic` preset only) |
| 1 — Hairline | 1px `{colors.hairline}` | Every standard card, list-row divider, table rule |
| 2 · Accent line | 1px `--red-line` | Selected/focused card or settings row (e.g. "BRIGHTNESS" highlighted red outline) |
| 3 — Ambient Glow | Soft radial `{colors.dotActive}` blur, 12px, 15% opacity | Reserved for the `deerflowMosaic` hero preset's ambient lighting behind cards — never used in flat `dot480` |

Dot/480 has effectively no drop-shadow elevation. Depth, where it exists at all, comes from the **halftone/photo field** (real depth-of-field photography rasterized into dots) rather than from CSS effects — see `haltoneField.ts`. Cards are flat rectangles with a hairline border; nothing lifts, nothing casts a shadow.

### Decorative Depth
- **Halftone photography:** real photos (thermal mug, portrait, silhouette, album art) run through the halftone generator become the system's only source of "photographic" depth — everything else is flat vector/field.
- **Status dot:** the `{component.statusDot}` (4–6px solid red circle, top-right of a card) is the system's one consistent ornamental/state marker — equivalent role to a corner-square motif in other systems.
- **Radial rings:** concentric polar-field rings (activity rings, breathing circles, gauges) are the closest thing Dot/480 has to a "hero" decorative device — used prominently but always in the same grey/red palette, never a separate accent.

### Light (Raster light stack, P3)
Relief and light are fields too: a signed distance becomes a cached height and normal raster (`heightRaster`, `normalRaster`), and per frame only the light moves (`lambert`, `phong`, `illuminate`). Rules:
- Lit surfaces sit on a coarser lattice (2× on the `light` board) and are split into tone bands (`faint` → `mid` → `idle`), never one grey ramp.
- **Gloss** = the specular highlight drawn two quantize steps (+0.5) above the diffuse dot under it, in `value`.
- **Torch** = the primary pointer as a point light (`torch(x, y)`); without a pointer the light drifts slowly.
- **Emissive** = the accent shape plus a `bloom` halo in `{colors.dotActiveDim}`, with a one-dot moat between the two. The halo is never `dotActive`.

#### Materials
A material is a dot vocabulary, not a shader: given one normal raster and one light it decides which dots exist, how many quantize steps they take and which tone carries them (`src/engine/light/material.ts`, each returns `Layer[]`). No new color tokens; materials only use the existing tones.

| Material | Function | Dot rule |
|---|---|---|
| Matte | `matte` | Lambert split into `faint` → `mid` → `idle` bands |
| Gloss | `gloss` | Body capped at 1 − 2 steps (`faint`/`mid`/`idle`); highlight exactly +1 step on its rim, +2 at its core, in `value` |
| Glass | `glass` | The layer behind, offset toward the centre by the normal in whole cells; a one-band fresnel rim in `mid`; highlight in `value` |
| Emissive | `emissive` | The shape plus its `bloom` halo behind a one-dot moat; `active` + `activeDim` by default, white (`value` + `mid`/`faint`) when the board's red is taken |
| Metal | `metal` | No diffuse: hard studio stripes read off the normal (sky, glow strip, black horizon, ground, lit floor) plus the light's own reflection |
| Fabric | `fabric` | Lambert ordered-dithered between adjacent size steps (Bayer 4×4), capped at 3 steps, one tone per step |
| Brushed / spun | `anisoSpec` + `anisoLayers` (`src/engine/matter`) | Body capped at 1 − 2 steps; the Kajiya–Kay streak +1 step at `rim`, +2 at `core` in `value`; tangent presets linear / radial / SDF |
| Matcap | `matcap` | Environment read off the normal through a 64² LUT, hard stops; rotates with the light azimuth, tips ≤ 25° with the tilt offset (`tx`, `ty`), none at rest |
| Woven | `weave` drafts + `weaveRelief` | Threads ≥ 3 cells with a 1-cell void gap; warp one band above weft; sheen along the thread |
| Stitched | `stitch` / `stitchField` | Hard dashes on card pitch; unsewn stitches are needle holes; the needle may be the accent |
| Stone | `marble`, `terrazzo` | Veins ≥ 2 cells drop one band; engraving is a V-groove, lit wall / dark wall under raking light (`rake(L)`, ≤ 18°) |
| Liquid glass | `liquidGlass` (`snellLUT`, `BEZEL`, `frost`) | Dots stay on the grid, the sampled value moves (sub-cell); Snell LUT (127 samples, n 1.5) on a squircle bezel; the flat top magnifies 1.06; Fresnel +1 step on the bezel's outer 1.5 cells; the specular rim (−60°, toward a hovering pointer) in `value`. The screen behind is the one GPU layer (`gpuValues`, density 2); its lattice-1 field is what Canvas, goldens and SVG draw |
| Caustics | `causticSplat`, `refractFloor` | Forward photon splat (2×2 stratified photons per cell, tent + [1 2 1]² binomial: a 1.5-cell B-spline footprint), mean 1 on flat water; net ≥ 1.6 → +1 step in `value`, < .7 → `faint`; the floor read through the water at p − depth·(1 − 1/n)·∇h |
| Stained glass | `voronoiSites` (exact bisectors, the rose) + F0 `voronoi2` ((F2 − F1)/2, the lancet) | Panes in three transmittances (.35 / .6 / .85) × the sky's gain, on the 1.5 lattice; lead came is void with `mid` glints only, a 1-cell moat between came and panes; the live pane is red at its own transmittance size |
| Rust, wax | `fbm2` + AO thresholds (rust), wrap diffuse + e^(−σ·thickness) transmission (wax) | Rust kills the sheen: it replaces the brushed bands (fresh `mid`, deep `faint` pitted on 2×2 blocks), crevices first; only the advancing edge is red. Wax glows near the flame through its thin rim; the flame is the accent |
| Snow crystal | `reiter` (`src/engine/matter/reiter.ts`, 1/12 wedge) on `hexSites` | One flake a day from a vetted (β, γ) table; the rim `value`, spines `idle`, plates `mid`, the glass round it clear; the cells freezing now are red |
| Frost fern | `dla` | Frost grains are DLA sites with a Kajiya–Kay glint along each branch; the grains sticking now are red |
| Ferrofluid | a card height field (`workshop-ferro-model.ts`), no engine generator | A black liquid mirror: each cell is what its reflection sees (a low softbox toward the board light, a rim strip opposite, a round lamp overhead, a dim wall), so the body is near black and the highlights carry the shape; spikes on a hexagonal lattice past the critical field; the field meter is red while the magnet is on |

Material comes from relief, never from hue (no colour tokens). Every material card is CPU by dot count, and the workshop's live and physics cards sample on the main thread. "Was active" is size contrast in the one `active` layer: `{colors.dotActiveDim}` is not used on material boards until the owner rules (M-materials §10.6). `src/engine/matter` is not in the engine barrel: import it by path.

| Material token | Value |
|---|---|
| `{material.minPeriod}` | 2 cells of the layer's lattice (3 with a cross-profile) |
| `{material.rakeElevation}` | 8°–18° |
| `{material.aniso.exponent}` | brushed 40–48 · spun 80 · weave 32 · satin thread 24 |
| `{material.ao}` | radius 1.5–3 cells, strength .5–.8 |
| `{material.bake.cold}` | ≤ 30 ms |
| `{material.bake.rebake}` | ≤ 10 ms |
| `{material.frame}` | ≤ 4 ms |
| `{material.glass.ior}` | 1.5 |
| `{material.glass.lutSamples}` | 127 |
| `{material.glass.bezel}` | `squircle` |
| `{material.water.ior}` | 1.33 |
| `{material.caustic.net}` | 1.6 |

On the workshop board every card is CPU by dot count; the ice and the kintsugi plate keep a tap world and sample on the main thread (worker stubs keep their sims out of the worker). The ferrofluid's magnet is main-thread state too, but its loop is a pure function of t, so the worker draws it until the visitor takes the magnet (`localState`).

**Board-wide light:** a board shares one light direction, the sun of the wall-clock hour (`sunAt(hourOf(date))`: rises on the left at 6, highest at noon, sets on the right at 18, a lower moon at night). Over a card the pointer replaces it as a torch.

#### Light and tilt input
The phone's orientation reaches cards as plain numbers from the light hub (`src/site/light.ts`, a `Source`); the engine half is `src/engine/light/input.ts`, imported by path (not through `engine/light`). There is no `data.light` object: card data is numbers only.

| Key | Range | Meaning | Read by |
|---|---|---|---|
| `lightSrc` | 0, 1 | 0 = the clock's sun, 1 = tilt (`lightAz` / `lightEl` valid) | lit cards, via `sceneLight()` |
| `lightAz` | 0..63 | azimuth bucket, clockwise from 12 o'clock | `sceneLight()` / `lightOfBucket` |
| `lightEl` | 0..7 | elevation band over 10°..80° | `sceneLight()` / `lightOfBucket` |
| `gx`, `gy` | unit vector, 1/32 steps | gravity direction on the screen; exactly (0, 1) when the phone is held normally (roll < 8°) or lies flat | physics worlds |
| `tx`, `ty` | −1..1, 1/16 steps | tilt from the rest pose: (0, 0) at rest and inside 2°, ±1 at 24°; `tx` > 0 when the right edge tips down | parallax, sloshing, highlights (never derived from `gx`/`gy`) |
| `tilt` | 0..4 | tilt state: unsupported, prompt, granted, denied, insecure | UI hints only |

Fixture (goldens, snapshots, no sensor): `{ lightSrc: 0, lightAz: 0, lightEl: 7, gx: 0, gy: 1, tx: 0, ty: 0, tilt: 0 }`.
- **Precedence** (`sceneLight`): a pointer inside the card (torch) → tilt (`lightSrc` 1) → the sun of the hour.
- **Opt-in:** a card declares every key it reads in `defaults`, with the fixture values (undeclared keys never arrive), and its board lists `sources: [lightSource]` both in the manifest entry's `load()` and in the eager registry (`src/widgets/index.ts`). The physics board is the first consumer.
- **The pond (`pond-koi`, L3):** declares `lightSrc`, `lightAz`, `lightEl`, `tx`, `ty` (`pondSources`). Tilt is water, not gravity: `(tx, ty)` tips the pond's wave field (`rippleTilt`), so the water piles up downhill and sloshes, pellets drift downhill and lily pads 3 cells per unit; any tilt forks the live world, rest is the pristine loop. `lightSrc` 1 shades the koi by the tilt light; otherwise a fixed light, never the clock's sun, so default frames don't move with the hour. The pond reads the hour only for day and night (render-only: night from 21:00 to 05:00, dithered ramps at dusk and dawn; the koi's red never changes).
- **Glyph style switch (`pond-koi`, `glyphs`):** a two-stop segmented control in the label row (`labelSwitch`, `[90, 0, 54, 8]`): DOTS (0, default) draws 3×3 dot micro-glyphs on 4-cell tiles with lattice-4 dots for koi interiors; TYPE (1) draws the same scene in 5×7 font glyphs on 6×8 tiles, with no lattice dots. The switch shows (DOTS · TYPE, the chosen one in `value`, the other `mid`) while hovered, focused or pressed, or while TYPE is on; otherwise that corner keeps the time-of-day caption.
- **The day and the age (X1, `pond-koi` and `pond-marble`, the board's `pondDaySource`):** `day` = days since 2025-10-27 of the pond's date (a link's `?day=YYYY-MM-DD`, else the local date; rolls over at midnight), `age` = days of visits − 1 from the opt-in pond memory (0 while it is off). Fixture `{ day: 0, age: 0 }`: day 0 is the canonical pond the goldens pin. A day re-seeds the koi (varieties, pads, paths) and the marble's ink, and sets the weather (`calm`, `wind` ×3 drift, `rain` 2.5 drops/s), smooth from day to day; age hatches a fry every 10 days of visits (≤ 3, von Bertalanffy growth to 34 cells). Pond links (⌘K copy, the card's LINK, TOOLS › SHARE, the widget page's LINK / SHORT / SHARE) carry `?day=`; the app drops it off other boards.
- **Pond memory (X1, opt-in):** TOOLS › POND MEMORY on `/pond/` (and ⌘K "Pond memory: on / off"). Off by default and nothing is stored until it is turned on; on writes one record, localStorage `dot480:pond` = `{ v, born, last, visits }` (≈ 60 B), counted once a day after idle; off deletes it. Only `src/site/pondMemory.ts` touches it.
- **Calm by default:** a still phone emits nothing; at most 15 updates/s (4 under reduced motion); listeners only while a consumer board is mounted and the tab is visible.
- **TILT button:** in the phone TOOLS sheet, shown only where tilt can work (orientation events, a coarse pointer, a secure context); `aria-pressed` while tilt is on. It is the one place that asks iOS for permission (`requestTilt()`, first thing in the tap); cards never ask. Tilt never starts by itself under reduced motion.
- **Not a touch:** tilt never engages a card, sets pointers or blocks scroll (UX-PLAN §10).

## Shapes

### Dot Roundness Scale

`DotStyle.cornerRoundness` (0..1) maps to the superellipse exponent with `n = 2 + 30·r²` (`squircleExponent()` in `shapePath.ts`).

| Token | `cornerRoundness` | Exponent (`n`) | Use |
|---|---|---|---|
| `{rounded.sharp}` | 1 | 32 (visually square) | Dense data grids (sleep-stage blocks) — or `shape: 'square'`. Join-capable when square-like, i.e. when the site cover `hides` treats it as a square (n ≥ 8, or `square`) |
| `{rounded.default}` | 0.25 | ≈3.9 | Standard dot shape across nearly every widget — `baseStyle` |
| `{rounded.soft}` | 0.12 | 2.4 | Slightly softened dots for photo halftones |
| `{rounded.circle}` | 0 | 2 (true circle) | Status dots, avatar circles, radial-ring markers, PIN dots |

**Big dots ease toward a circle.** The exponent is the card's for any dot up to a pitch in radius. A bigger dot (a knob, a ball, a status dot, a hero on a lattice of 3 or more) draws with n' = 2 + (n − 2) / (r / P), r its radius and P the card pitch, so its flat sides fade as it grows and it reads round. One rule, `easedRoundness()` in `shapePath.ts`: the sampler stamps it on each dot, and the buffer renderer and `toDots` apply it per dot. Joined square cells and `shape: 'square'` keep their shape. There is no per-layer shape preset.

Individual dot shape is controlled by one continuous parameter (the superellipse exponent) rather than a discrete shape enum — sliding from `{rounded.sharp}` to `{rounded.circle}` smoothly passes through every intermediate "squircle" state. Card container corners are the chrome radius `{rounded.cardCorner}` (`--radius-card`, 12 px) so card chrome and dot chrome always read as the same geometric family. The engine token `cornerRadiusCard` is the same 12 px (`scripts/site/theme.ts` checks they match), and the card exports (PNG, SVG, HTML) and the registry's card host draw the site's frame from one helper, `cardFrame(theme)` in `src/engine/theme/tokens.ts`: the card surface, a 1 px hairline and this radius.

### Outlines, rows and markers (dot sites)
Outlines, separators and markers are evenly spaced **sites**, never a signed-distance band on the card pitch (a band is two cells wide at 45° and doubles where two shapes meet). The helpers live in `src/engine/layout.ts` and on `layoutFor` (`T`):

| Helper | Draws | Rule |
|---|---|---|
| `T.rrect(x, y, w, h, r, { spacing, size })` / `rrect()` | Rounded-rectangle outline, sites evenly spaced round the curve | Default 3.3 / 1.5 (the components board's outline); fine frames use 2.2 / 1.05. Keep a cell clear of the card edge |
| `T.stadium(x, y, w, h, …)` / `stadium()` | Pill outline | Toggles, chips, pills |
| `T.rows(x, y, w, rowH, n, { r, pick, … })` / `stackedRows()` | `n` stacked rows in one outline with **one** separator between neighbours | Returns `[rest, picked]`: row `pick`'s borders as their own layer (the selected row in `active`). Never stack per-row outlines one cell apart |
| `T.knockout(track, over, r)` / `knockSites()` | `track` without the sites within `r` of `over` | A needle, knot, playhead or marker over a dotted track sits in clear air |
| `T.knock(lf, boxes, pad)` / `knockBoxes()` | Sites outside text boxes | Text over a site fill |
| `T.marker(pt, size, { lattice, origin, gap, snap })` | `{ at, dot, cut }`: a marker site snapped to the cell or lattice site under it, and `cut(field)`, which clears that layer within `size / 2 + gap` of it | An accent dot on a sampled field: no grey dot shows half under the red. `snap: false` for a centre between sites |
| `stack(top, heights, gap = 1)` | Row tops with at least `gap` empty rows between neighbours | Bands, rules and captions stacked under each other |

A knob or status dot is one big site (`T.dots([c], size)`), as on `ui-toggle`; an outlined pill is `T.stadium`, and a filled button or pill is `T.fillOn` (see the sites table below). `pnpm verify` reports site layers whose dots touch (`scripts/touching.ts`, warn only): two dots of one layer closer than the sum of their radii fuse into a bar at zoom.

### Square cells (squares, `src/engine/squares`)
Square dots can keep a gutter and fuse with their equal neighbours into one shape (docs/living-matter/Q-squares.md). A joined cell is four quarter tiles chosen from its eight neighbours (47 masks); cells join only with the same tone, join group and quantized level.

| Token | Default | Use |
|---|---|---|
| `{grid.gap}` (`DotStyle.gap`) | unset (no clamp); squares cards .16 | Gutter between square cells as a fraction of pitch: s = min(r, (1 − gap)·P/2) |
| `{grid.shapeSteps}` | 8 | `Layer.shapeOf` roundness snaps to 1/8 (quantized, like sizes) |
| `{join.at}` | 0 | Minimum quantized value that joins (`Layer.join.at`) |
| `{join.group}` | 0 | Join id, a number or `(u, v) => id`; cells join only within one id (pieces, quads) |
| `{join.outer}` | from the squircle (`cornerFraction(n)`), 0 for `square` | Convex corner radius of joined blobs, fraction of the half side |
| `{join.inner}` | 0 | Concave fillet at notches, fraction of the half pitch (visible with a gutter) |
| `{join.seam}` | 0 | Seam left inside joined blobs, fraction of the pitch |
| `Layer.rotation` (Q3) | unset (0) | Radians, per layer or `(value, u, v) => θ`; snapped to π/4 and, by the square's 90° symmetry, stored as 0 or π/4 (`DotInstance.rot`, a diamond). Rotated dots never join; a rotated site hides cells through `hides(…, rot)` |
| `Layer.motif` (Q3) | unset | A cut in the cell's own colour: `bead` (round hole, radius .4 s), `stud` (ring at .6 s, width .14 s), `stitch` (the cell as an X, arms .4 s across the axis). Roundness stays on the exponent; motif dots never join |

**Exception: `sq-gameboy`.** The LCD card keeps its clock as 3 × 3 blocks of LCD pixels, the way a Game Boy (DMG-01) screen draws big digits. It is the one card where a big element is a cluster of small cells, on purpose: the card emulates that screen. Its date, walker and clouds stay single LCD pixels, with one empty LCD row between the date and the sky.

Ink: a square holds 4/π the ink of a circle of the same r, and a joined interior cell is P², so joined fills go one grey band lower (`idle`, not `value`; `value` stays for type and small marks). `squareStyle` (src/widgets/boards/squares.ts) is `square`, sizes .25–1.125, gap .16, five levels. A `shapeOf` dot keeps the frame style's ink: its half side scales by √(A(n_style) / A(n)) (A the drawn area), so a dot ↔ square morph (`squareMorph`, src/engine/squares/morph.ts) holds its tone until the passed cells join.

**Rect cells** (Q2): `Layer.lattice: [kx, ky]` samples on kx × ky cells (fractional allowed); the dot's half width is the ramp × kx and its half height the ramp × ky, each clamped to its own gutter, and `DotInstance.aspect` = ry / rx carries the shape (absent = 1). Cover keeps the centre-inside rule per axis. `Layer.sizeAxis` picks the side the value drives:

| `sizeAxis` | Half sides | Opacity | Joins (with `join`) | Use |
|---|---|---|---|---|
| `'both'` (default) | ramp·kx × ramp·ky | from the value | as square cells (same tone, group, level) | rect pixels, teletext sextants on non-2:3 cells |
| `'y'` | full (1 − gap)·kx·P/2 × ramp·ky | 1 (solid: the weight is the tone) | along x only, across levels: a line is one stroke | line screens |
| `'x'` | ramp·kx × full (1 − gap)·ky·P/2 | 1 | along y only, across levels | solid bars |

A plain rect cell is the box (`square`), the rounded rect with corner min(rx, ry)·cornerFraction(n) (squircles, n > 8), or the superellipse stretched to rx × ry (n ≤ 8). Teletext (`src/engine/squares/teletext.ts`): sextant mosaics on `[cell / 2, cell / 3]` sub-cells, contiguous = joined per tone, separated = spaced squares (the gutter shows); backgrounds are joined panels at level .5 under the foreground.

### Chrome radius (CSS)
Dots and in-card shapes use the squircle exponent above. The HTML chrome around them (card containers, controls, menus) uses a short radius scale in `src/tokens.css`; `scripts/site/css-tokens.ts` fails on a raw px radius (percentages, for circles and CRT glass, are fine).

| Token | Value | Use |
|---|---|---|
| `--radius-sm` | 4 px | small marks: kbd, chips, swatches, inline code |
| `--radius-ctl` | 8 px | controls: fields, buttons, tiles |
| `--radius-panel` | 12 px | raised surfaces: menus, popovers, dialogs |
| `--radius-card` | 12 px | `dot-card`, sheets (`{rounded.cardCorner}`). Cards 12, controls 8, pills full: nothing else |
| `--radius-pill` | 999 px | pills, round buttons |

A surface that wraps a rounded child with padding takes the child's radius plus the padding (`calc(var(--radius-panel) + var(--space-2))`), so the corners stay concentric.

### Photography / Field Geometry
- **Halftone photo grid:** default 48×48 to 96×96 cells depending on card size; below ~32 cells, detail recognizability drops sharply (see Caveats in the engineering plan).
- **Full colour pictures (#715, provisional):** a copied pixel-art picture may draw in its own colours. The layer brings them (`Layer.inks`, with one `inkOf` index per dot), they come after the theme's tones in the frame palette, and every theme draws them as they are. This is the one exception to the single accent, on the same footing as photo halftones skipping quantization, and it covers the picture only: the card's label, caption and chrome stay on the tones. Keep a picture to 48 inks so a frame fits WebGL's 64-colour palette (Canvas draws any number). `pond-maple` is the only such card. Its grey twin `pond-maple-mono` shows the same picture on the tones with the accent on the koi and the maple, and the owner picks which ships.
- **Icon SDF canvas:** icons rasterize at 4× target grid resolution before distance-transform, then downsample — keeps edges clean at any density.
- **Status dot:** one site dot about 7 card dots across, top-right of the label row — drawn by `cardChrome()` for `live` TILE cards.
- **Card number:** a card marked `numbered: true` shows its place among the numbered cards on its board, from 01, in board order. `numberBoard()` (`src/widgets/numbered.ts`) sets it where the board array is exported, so a removed card leaves no gap. Never type the number. It joins an authored label with two spaces (`03  FLIP-DISC`) and a label taken from the name with one (`02 MUSIC`). CINEMA draws it on the poster and MOSAIC in red over the label, both from `number`. `scripts/verify/numbers.ts` checks every board.
- **No doubled title (#699):** a card whose own drawn text already says its header's word (STEPS over the count, the ON AIR sign) drops the label row with `label: ''`. On a `numbered` card that drops the number too. A repeat that means something else (a state word, a verb hint, a counter) stays and is listed with its reason in `scripts/verify/doubled-titles.ts`, which fails on any other repeat.
- **Filtered fields (footprint):** a pattern finer than about two cells (stripes, checkers, fine noise) aliases when it is sampled once per dot, and it shimmers as it moves. A field can opt in to its footprint by setting `footprint` (`withFootprint` / `patternField` in `src/engine/filter`). The sampler then calls it as `f(u, v, du, dv)`, where `du` / `dv` is one cell of the grid it is sampled on: 1 / (cols − 1) on the card or on a layer's `lattice`, and a site dot's `size` in card cells. The field returns its mean over that cell: box or triangle-filtered checkers, `fcos`, the band-limited `ffbm2`, or `supersampled` as the generic fallback. Fields without the flag are called as `f(u, v)` and draw exactly as before. Prefer the triangle filter on animated boards. The GPU value pass (`gpuValues`) samples without a footprint.

### Dot spacing and fills (`src/widgets/sites.ts`)
Two dots in one layer never touch. A site dot of `size` s is about 0.84·s card cells across at full value, so the helpers keep s at most 0.8 of the distance between centres (`GAP`), which always leaves a gap.

| Helper (`layoutFor`) | Rule |
|---|---|
| `T.dots(points, size, text?, gap)` | Drops a point closer than `gap` cells (default 0.8 × size) to one kept before it, so joined arcs and stacked corners draw one dot. `gap: 0` keeps every point, for photo and simulation layers that size their own dots. |
| `T.dotLine`, `T.dotRing`, `T.dotDisc` | `size` is capped at 0.8 of the spacing (a ring uses the chord between its sites). |
| `T.dotPath(points, spacing, size, closed?)` | Resamples a polyline by arc length, so the spacing carries across vertices and the joins between arcs stay even. Same size cap. Replaces the per-board `dotPath` and `trace` copies. |
| `T.fillOn(k, inside, box, size?)` | A filled shape (button, node, stop square, toggle pill, legend block) as a few big dots `k` cells apart, on a lattice centred on `box`. `k` = 2 up to about 16 cells across, 3 above. Two fills with the same `k` and `box` share sites, and the later layer wins, so a glyph on a button (the send arrow, the done check) is its own fill in another tone. `fillOn` keeps every lattice site the shape test passes: a stop square is `T.fillOn(2, () => true, box)`, a full N × N grid with its corners, so it reads as stop. Trim corners only on shapes meant to read round (a record button, a node). Never fill a big shape on the card's fine grid (`T.rect`, `T.disc`, overlapping fine sites). |
| `T.dotTri(x, y, n, { k, dir, bar })` | A play, prev or next triangle as hex-packed dots `k` apart: tip at (x, y), `n` dots on the base, every neighbour exactly `k` away. `bar` adds the skip bar beyond the tip. |
| `T.peak(k, origin, field, { from, top })` | A highlight's bright core as one dot: the cells of `field` on the `k` lattice at `top` (default 0.8) of its peak or more become one site sized to their area, and `cut(f)` clears the lattice dots under it. The light board's `gloss` draws its specular as this one `value` dot over the diffuse bands, and the lacquer spot as one dot in an `idle` ring: never a cluster of small bright dots. |

A knob, a single status dot or a masked password character is one site (`T.dots([c], size)`), never a cluster. Site layers whose points come from a simulation or a stipple size each dot to its nearest neighbour (`nearest()`, algorithms `siteLayers`): 0.8 of that distance, in 0.15 steps, so dense areas get smaller dots instead of touching ones.

## Components

> **Interactive states.** Hover, press, focus, drag and long-press follow the grammar and tokens in [Interaction](#interaction); the variants below cover Default, Active/Selected and Disabled.

### Brand mark

**`mark`** (`src/site/brand/mark.svg`, the one source)
- The M of the dot font on a 5 × 5 grid of `{rounded.circle}` dots at pitch 3 in a 16-unit box; the M's centre vertex is the accent. Radii are quantized steps 2 / 4 / 5 of 5: off dots `{colors.dotFaint}`, the M `{colors.value}`, the accent `{colors.dotActive}`.
- Header and site nav: 16 px (`--space-4`) beside the MATRIX wordmark, `--space-2` apart, in theme roles (`--dot-faint`, `--value`, `--red`), so it follows every scheme and accent. Drawn by CSS (`mark.css`), with no image request.
- Icons: `favicon.svg` follows the browser's light or dark scheme; the ICO, app and touch icons put the mark at 2/3 size on a `{colors.bg}` tile. `scripts/site/favicon.ts` writes them all and `--check` keeps them in step.

### Buttons & Controls

**`toggle-switch`**
- Off: track `{colors.surfaceRaised}`, thumb `{colors.dotIdle}`, `{rounded.circle}` thumb, pill track `{rounded.default}`.
- On: track `{colors.dotActive}` at 30% fill, thumb `{colors.dotActive}` solid.
- The universal on/off control across every settings-style card (Wi-Fi, Bluetooth, Sound).

**`pill-button`** + **`pill-button-destructive`**
- Default: transparent fill, 1px `{colors.hairline}` border, text `{colors.value}`, `{typography.bodyDot}`, `{rounded.default}` pill radius.
- Destructive: border and text both `{colors.dotActive}` — the only case where the accent color appears as an outline rather than a fill.
- Used for "ACTION" / "DESTRUCTIVE" affordances in the primitives row and for in-widget action buttons (recorder stop, timer stop).

**`icon-button`**
- Circle container (`{rounded.circle}`), 1px `{colors.hairline}` border, centered Font-Awesome-equivalent dot-rasterized icon at `{typography.bodyDot}` scale.
- Used for compact actions (+, heart, more) in list rows and toolbars.

**`slider`**
- Track: horizontal dotted line, `{colors.dotFaint}` for the unfilled segment, `{colors.dotIdle}` or `{colors.dotActive}` for the filled segment depending on context.
- Thumb: solid circle, `{colors.dotIdle}` default / `{colors.dotActive}` when the value represents a "live" quantity (e.g. mic level).

**Shared dot controls** (TILE cards, #357). Draw these through the helpers and pass the board's own sizes and tones. Since #360 each control has one look on every board, set by the COMPONENTS board: a board keeps its own look only where its reference sheet clearly shows it, and says so in a comment.

| Helper | File | Draws |
|---|---|---|
| `switchTrack(spec, k, tone, v?)` / `switchKnob(spec, k)` / `switchKnobSize(h)` | `src/widgets/dot-controls.ts` | A stadium track of outline sites and one knob dot at `k` (0 left, 1 right, a fraction for a segmented stop or a glide). The knob is the components toggle's 30 on 46, scaled to the track's height; off is `mid`. `spec.outline` picks the `stadium` or `rrect` site order. Returns `[track, knob]`; `v` presses the knob |
| `scrubber(spec, v, [filled, rest, knob], p?)` | `src/widgets/dot-controls.ts` | A dotted slider: sites on a fitted pitch, the knob on the nearest site, `gap` cells clear round it |
| `labelSwitch(names)` / `LABEL_SWITCH` | `src/widgets/dot-controls.ts` | A two-name switch in the label row: the names right-aligned, 6 cells apart, the chosen one `value`; its hit box starts 2 cells left of the first name; its underline (hover, focus) runs on row 10 |
| `transportGlyph('prev' \| 'next' \| 'play' \| 'stop', x, y, n, k?)` | `src/widgets/dot-controls.ts` | `T.dotTri` triangles (prev and next with the skip bar), stop as an n × n `T.fillOn` square |
| `Dial`, `dialArc`, `dialTicks`, `dialLabels`, `needle`, `dialMap`, `polar` | `src/widgets/dials.ts` | A dial's dotted track and lit stretch, ticks, scale numbers, the needle, the knob's pointer map. `polar` is the one clock-angle point. The lit stretch's sites are `LIT` (2.2); `Dial.lit` sets a board's own size (type's small knobs: 1.8) |
| `railFooter(k, left, right, { rail, foot, live?, rightTone? })` | `src/widgets/captions.ts` | `footer()` under a progress rail, a site every 3 cells, `faint` ahead and `mid` behind; `live` makes the fill point a red knob |
| `divider(x0, x1, y)` | `src/widgets/captions.ts` | The faint dotted rule (spacing 3.3, size 1) between card sections |
| `liveDot(grid)` / `LIVE_DOT` | `src/widgets/types.ts` | The chrome's red live dot; a card that switches it on itself draws this |
| `tileCircleStyle` | `src/widgets/types.ts` | `tileStyle` with roundness 0, for boards whose knobs and status dots are true circles |
| `ui(ctx, key)`, `states(s, t, hover, focus?, d?)`, `glow`, `marching`, `PRESS` | `src/widgets/dot-controls.ts` | The one hover, press and focus grammar (#358, the Interaction tokens). A card passes its outline as a `Shape` (`rr`, `circle`, or its own sites) and the ring's distance; `clear` drops halo sites a neighbour sits on, and `clear(shape, onCard)` the ones the card's edge would cut (#736). A control's box covers the outline its halo is drawn round, so the halo stays within 6 cells of the box (`scripts/verify/halo-fit.ts`). A card keeps its own shape only where its layout leaves no room, and says so in a comment |
| `surfaceFocus(ctx, key, w?)` / `labelLine(x0, w)` | `src/widgets/boards/pond/shared.ts` | A pond card's touch surface fills the card, so its focus marches a dotted line on row 10 under the label (every other cell, from column 1, the whole row unless a label row control sits at its right). Hover draws nothing: the scene answers the pointer (#393) |

### Status & Indicators

**`statusDot`**
- 4–6px solid `{colors.dotActive}` circle, fixed top-right corner offset of `{spacing.dot}` × 2.
- Present on any card reporting a live state: recording, boarding, listening, alert, unread — Dot/480's single most-repeated component after the dot-font itself.
- In the HTML chrome it is one class, `.status-dot` (`src/site/controls.css`): 6 px, `--red`. `.status-dot--live` adds `--glow-halo` for a live state (LIVE DATA, the live band, a live card's header, TOOLS while X-ray or the time machine is on). Without it the dot only marks the accent (THEME, a legal page's kicker).

**`progress-ring`**
- Polar field, `rInner`/`rOuter` sweep from 0 to `progress × 2π`, unfilled arc in `{colors.dotFaint}`, filled arc in `{colors.dotActive}` or `{colors.dotIdle}` depending on whether the metric is "urgent" (timer countdown → red) or "informational" (battery, speed → grey).
- Powers: timer, battery %, gauge speedometer, fitness activity rings, oxygen/moisture rings.

**`waveform`**
- Vertical dot-bars sampled from an amplitude field, scrub-position marked by a single `{colors.dotActive}` dot along a baseline.
- Powers: audio player, voice recorder, "listening" agent state, interpreter dual-waveform, EKG monitor (Gaussian-composite variant).

**Agent presence** (`src/widgets/boards/heartbeat.ts`, board `heartbeat`)
- One organism (a lobed metaball cluster on a 3-cell lattice: mid body, highlight up-left) whose behaviour is a closed token set. Agents write `data.state` and never draw; `heartbeatState(name)` returns the parameters, and `blendStates` mixes two of them while a sprung `data.state` (`springKeys`) moves between stops (~0.4 s).
- Cards carry an eyebrow label naming the state plus a 1× status line (`mid` text, `value` metric); the organism is the hero, so the state is never spelled out twice.

| State | Motion | Accent |
|---|---|---|
| `thinking` | big, lobed, slow breath (0.2 Hz), lobes drift and the body wanders | none |
| `tool-running` | condensed; ring of sites with a comet sweeping (8 s/rev), the highlight turns to face it | none |
| `awaiting-approval` | lub-dub pulse at 0.85 Hz with a neutral ripple ring | the organism in `{colors.dotActive}`; text stays neutral |
| `error` | still body; 0.5 s bursts of whole-lattice-cell row offsets and band dropouts at 12 steps/s | none |
| `done` | condenses into a dot check mark | none |

- Red is spent once per board: a card that can switch into `awaiting-approval` (the `hb-agent` demo) pulses in `value` instead.

### Cards

**`dot-card`** (base container for every widget)
- Container: `{colors.surface}` fill, 1px `{colors.hairline}` border, `{rounded.cardCorner}`, padding `{spacing.cardPad}`.
- Header: `{typography.caption}` eyebrow label top-left, optional `{component.statusDot}` top-right.
- Body: any single generator output (text/ring/waveform/halftone/etc.), vertically centered.
- Footer (optional): `{typography.micro}` secondary metadata.

**`list-card`**
- Container: `{component.dot-card}` base with stacked `{colors.surfaceRaised}` rows inside, 1px `{colors.hairline}` row dividers.
- Row content: avatar-circle (initial letter, dot-rasterized), `{typography.bodyDot}` primary text, `{typography.micro}` timestamp/meta at row end.
- Powers: messages list, settings list, shopping-list checklist, AI-assistant suggestion list.

**`settings-row`** + **`settings-row-selected`**
- Default: icon + label in `{colors.value}`, chevron or toggle at row end.
- Selected: full row outlined in `--red-line`, label recolored to `{colors.dotActive}` (the "BRIGHTNESS" reference state).

**`chat-bubble`**
- AI/system message: left-aligned, `{colors.surfaceRaised}` fill, `{rounded.cardCorner}` at n=3 (slightly softer than standard cards).
- Suggestion chip row: pill-shaped tappable rows beneath the greeting, same treatment as `{component.pill-button}` but full-width.

**Credit line** (`credit` on a preset)
- `credit?: { by: string[]; title: string; source: string; note?: string }` names the people whose work a card is built on (a port, a remix, a published model, a data source). A card built on several gives a list of them; read it through `creditsOf(preset)`. One card never credits the same `source` twice.
- Credit what the card is about: the paper, artwork or game its idea comes from. A generic building block (plain noise, a dither matrix) stays in its engine module's source comment and in `THIRD-PARTY-NOTICES.md`.
- The widget page shows each credit under the blurb as one small line: `by A, B · <title>` with the title linking to `source`, then the note if there is one. `{colors.label}` text, the link in `{colors.value}`.
- The board card does not show it yet (that would add to first load). X-ray and the inspector come later.
- `docs/CREDITS.md` lists every credit grouped by source, then the code ports. It is generated: `npx tsx scripts/site/credits.ts` writes it and `--check` (in `pnpm check`) fails when it is stale. `loadCredits()` (`src/widgets/credits.ts`) returns the same grouped list for the site through the manifest's lazy loaders.

### Tixy programs (`src/widgets/tixy.ts`)

`tixy(program, opts?)` turns a typed `(t, i, x, y) => number | boolean` program into card layers. Import it by path; it is not in the engine barrel.
- Lattice: 16 × 16 dots, `x` and `y` in 0..15, `i = y * 16 + x`. On a TILE card the lattice is 8 cells per dot, centred below the label row (`pitch` and `origin` move it).
- `t` is the card clock in seconds (`ctx.t`), so goldens see their fixed t like any other card.
- Coercion: `true` → 1, `false` and `NaN` → 0, then clamp to [-1, 1].
- Two layers: `max(v, 0)` in the default (`value`) tone and `max(-v, 0)` in `{colors.dotActive}`. Values are quantized to `{grid.quantizeSteps}` (5) before the sampler sees them, so dot sizes step even under an unquantized style.
- State: `opts.state` gives a card its own Float32Array (one float per cell, or `channels` floats), filled by `init` and advanced by `step` at a fixed `dt` on the engine's SimField. The state at t is a pure function of the step index, so t = 0 is the known initial state and any t replays.
- Programs are compiled TypeScript. No string is ever evaluated: the site CSP has no `unsafe-eval`.
- Checks: `npx tsx scripts/tixy.ts`. Test programs there are original; tixy.land expressions wait on #52.

### Grids & Charts

**`heatmap-grid`**
- Fixed matrix of square dots (`{rounded.sharp}`), each cell's opacity/color driven directly by a data value — no interpolation between cells.
- Powers: sleep-stage chart, floor-plan occupancy, notification-count grid, CPU/system usage bars.

**`spline-chart`**
- Catmull-Rom curve sampled to dots, `{colors.dotIdle}` line with a single `{colors.dotActive}` marker at the current/peak data point.
- Powers: lap-time delta, retail analytics line, sales sparkline.

**`icon-grid`**
- Uniform NxN grid of icon-SDF glyphs, each cell a `{component.icon-button}`-equivalent without the border — the home-screen "APPS" launcher pattern.

### Photo / Camera

**`halftone-photo`**
- Any uploaded or source image run through `haltoneField.ts`, rendered at card-appropriate density.
- Powers: portrait/silhouette art cards, album art, thermal-style stylized photos.

**`camera-viewfinder`**
- Four corner-bracket glyphs (`⌐ ¬ L J` style, dot-rasterized) framing a live/static photo field, optional bounding-box labels (`{typography.micro}` in a bordered pill) for vision-AI object detection.
- `REC`/status text pairs with `{component.statusDot}` when actively capturing.

**Halftone ladder (live media)**
- Camera and video go through `halftone` / `halftoneStream` (`src/engine/halftone/`), never a raw threshold: step 1 = ordered multi-level threshold, step 2 = structure-aware (edge-preserving, local contrast, crisp edges) for faces.
- Live input uses the stream (STBN slices + hysteresis): a still scene must not shimmer (verify: ≤ 10% of plain thresholding's dot changes per frame).
- 6 levels; level → size (.3–1 of `sizeMax`) and tone (`faint` → `mid` → `idle` → `value`). Photo exemption: `quantizeSteps: 0`.
- Before the user starts the camera (and in snapshots), show a deterministic stand-in (test portrait) and a prompt; the camera is requested only from a control. Red only for `REC` while live.

## Interaction

Interaction is a state the card's *data* is in, not a CSS layer on top. The input layer (pointer, touch, keyboard) edits `data[key]` for each declared `Control` and fills `hover` / `pressed` / `focus` in the frame context; the card redraws through the same `Field → Sampler → Renderer` pipeline. Feedback is therefore always made of dots: a glow is a field, a press is a size step, a focus ring is a row of sites. No state introduces a new colour.

### Interaction tokens

| Token | Value | Applies to |
|---|---|---|
| `{interaction.hoverGlowRadius}` | Two halo outlines, 2.6 and 5.2 cells out from the control's outline (`glow`, `src/widgets/dot-controls.ts`) | Hover glow round the hovered control |
| `{interaction.hoverGlowTone}` | `value` at 0.5, then 0.25, in outline sites (spacing 3.3, size 1.5). **Never `{colors.dotActive}`** | Hover glow layer tone |
| `{interaction.pressStep}` | 1 `{grid.quantizeSteps}` step down (`1 / quantizeSteps`: 0.2 at the default 5); **0.25** on unquantized styles | Dot size (radius value) of a pressed control, relative to its resting value |
| `{interaction.springHalfLife.data}` | 0.12 s, critically damped | Data keys that glide to a new value (`springKeys`): sliders, knobs, scrub position |
| `{interaction.springHalfLife.release}` | 0.08 s, under-damped (damping ratio 0.5, one visible overshoot) | Press release: the dot size springs back past rest once, then settles |
| `{interaction.focusDash}` | 3 dots lit, 2 dots dark (one 5-site period) on an outline of sites 2.4 cells apart, size 1.3, 7 cells out by default (`marching`) | Keyboard focus ring (marching dots) |
| `{interaction.focusSpeed}` | 10 sites per second, stepped by time, not by frame | Marching speed of the focus dash; held still under reduced motion (`ctx.reducedMotion`) |
| `{interaction.focusTone}` | `idle` on every board: at least 5.1:1 on the dark cards and 8.6:1 on paper | Focus ring tone |
| `{interaction.hitPad}` | Pad each target by whole cells until it is at least 24 px square (`ceil(24 / pxPerCell)` cells per axis); **44 px** when the pointer is touch | Hit-test rectangle around every control; never changes what is drawn |
| `{interaction.touchSlop}` | 10 px of finger travel | Below it a touch can still be a tap or a hold; past it, a vertical move is the page's scroll and a horizontal one claims a drag control (`TOUCH.slop`, `src/engine/interaction/gesture.ts`) |
| `{interaction.pressDelay}` | 110 ms still | A touched tap control shows its press (a button goes down) only after this, so a swipe that starts on it never flashes it |
| `{interaction.holdEngage}` | 300 ms still | Press-and-hold on a drag control grabs it in any direction and engages the card (hairline-active border, DONE in the bar) until a touch elsewhere, Escape, DONE or 8 s idle |

### Chrome motion tokens (CSS)
The HTML chrome (sheets, menus, pills, tabs) animates with these durations and curves only (`src/tokens.css`); `scripts/site/css-tokens.ts` fails on a raw duration, an easing keyword or function, and a transition or animation part that moves without a `--ease*` curve. Card motion stays the engine's own (masks, dissolves, springs above).

| Token | Value | Use |
|---|---|---|
| `--dur-in` | 0 ms | hover and press in: instant (the resting state carries the transition) |
| `--dur-out` | 150 ms | hover out, press, small fades |
| `--dur-move` | 220 ms | a sheet or panel following a drag or snapping to a stop |
| `--dur-enter` | 280 ms | a sheet arriving; a display powering off; the header coming back on a scroll up |
| `--dur-exit` | 200 ms | the header leaving as the page scrolls down: leaving is quicker than arriving |
| `--ease` | `cubic-bezier(.2, .8, .2, 1)` | chrome easing: every transition and animation that moves (quick start, long settle) |
| `--ease-in` | `cubic-bezier(.3, 0, .8, .15)` | a thing switching off for good: starts slow, leaves fast (a skin's display powering off) |
| `--dur-tip` | 400 ms | the first tooltip in a group waits this long; the next ones show at once |
| `--dur-wipe` | 720 ms | the theme switch: the halftone front crossing the screen from the pressed control (Theme › Picker); one cycle of the busy dots while a pick applies |

Allowlisted exceptions (effects, not chrome): the X-RAY flash (1.2 s), the nixie flicker loop (5.3 s, `steps(1)`), the 1 ms reduced-motion end-state trick, and the two scroll-driven fades (`linear`: progress follows the scroll). The editor's transitions are not checked yet.

### Chrome states (CSS)
Every HTML control in the chrome has the same four states plus disabled, from the same tokens (`src/site/app/chrome.css` › chrome states). `scripts/site/css-tokens.ts` checks that every `:hover` selector has its `:active` and `:focus-visible` twin, that `--glow*` appears only on active / focus / live selectors, that no `outline: none` lacks a replacement, and that nothing uses `transition: all`.

| State | Look | Motion |
|---|---|---|
| rest | neutral text (`--mute` / `--label`) on its surface | carries the transition: `color, background-color, border-color, box-shadow, opacity, transform` over `--dur-out` |
| hover | `--wash-hover` or `--line-hover`, text one step up | in at once (`--dur-in`), out over `--dur-out` |
| press (`:active`) | `--wash-press` | in at once, and the control sinks, out over `--dur-out` on `--ease`. On touch the press-sink list (one selector list in `src/site/mobile/touch.css`) sinks to `scale(var(--press-sink))`. On a mouse (`hover: hover` and `pointer: fine`) the pills sink to `scale(var(--press-sink-fine))`: `.btn`, `.lk-btn`, the header pills (`.skin-menu-btn`: DISPLAY, THEME), the board picker and the intro line's buttons. A toolbar group (`.pill`) that holds one button (NEXT BOARD, ‹ BOARD, MORE) sinks whole on either token (`:has()`), so its hairline frame moves with the fill; a button in a group of several only takes `--wash-press`, since sinking it alone opens a band inside the frame. A key press never sinks a control on a mouse (`:not(:focus-visible)`), and nothing sinks under reduced motion |
| focus (`:focus-visible`) | the accent ring: `outline: 1px solid --red`, offset `--focus-out` (inside, `--focus-in`, for rows, fields and strip buttons that fill their container), plus `--glow-halo`. One rule in `src/site/controls.css`; a component sets only the offset | none |
| active / selected / on / live | the accent at full strength with `--glow-wash` or `--glow-halo` | none |
| disabled | 40% opacity, no pointer | — |

| Token | Value | Use |
|---|---|---|
| `--focus-out` | 2 px | the ring's offset outside a control |
| `--focus-in` | -2 px | the ring drawn inside a row, field or strip button that fills its container |
| `--press-sink` | .96 (1 under reduced motion) | the scale a touched chrome control sinks to |
| `--press-sink-fine` | .97 (1 under reduced motion) | the scale a pill sinks to under a mouse press: a step less than under a finger |

No state changes a size, so nothing shifts. On coarse pointers every chrome target is at least 40 px (44 px on phones). Menus, popovers and ⌘K open with no animation; only sheets slide in (`--dur-enter`). Reduced motion removes all of it: the OS setting, or the ⌘K override (on, off, system; kept in localStorage `dot480:motion`), which wins both ways. One helper answers for JS (`reducedMotion()`, `scrollBehavior()` in `src/site/motion.ts`) and writes `<html data-motion="reduce|full">`, which every CSS reduced-motion rule keys off. In-card controls are different: they draw hover, press and focus in dots (below).

**Scrollbar** (#681). One style for every page, the app, the essay, the blog, the lab and the legal pages (`src/site/scroll.css`): `scrollbar-width: thin` with the thumb in `--dim` on a clear track, swapped to `--mute` while its scroll area is hovered, pressed or keyboard-focused (the root's bar stays `--dim`, since the page is always hovered). No new token: `--dim` is at least 3:1 and `--mute` at least 4.5:1 on all four surfaces and the ⌘K glass in every theme, and both rise under `prefers-contrast: more`. Safari before 26.2 (no `scrollbar-color`) gets the same bar from `::-webkit-scrollbar` parts, a 10 px bar with a 6 px pill thumb and no arrow buttons. `forced-colors: active` keeps the system bar. A focusable scroll area shows the normal focus ring. Four bars stay hidden on purpose: the shell log, the phone's board tabs and category chips, and the sheet. `scripts/verify/scrollbar.ts` checks the contrast, the forced-colors guard and that list.

### Grammar rules

- **Hover glow** is `value`/`mid`, never the accent. Red keeps its meaning (live, hot, primary); hover and focus inside a card never use it. (The HTML chrome's keyboard focus ring is the accent, per Chrome states above: it marks "here", outside the card's dots.)
- **Press** is one quantize step *down* in dot size, so the control visibly sinks. On release it springs back with `{interaction.springHalfLife.release}`. It is never a colour change.
- **Data motion** uses `{interaction.springHalfLife.data}`: the value glides on a critically damped spring and snaps to the next integer cell or lattice step each frame.
- **Focus** is marching dots: the control's own outline sites light in the `{interaction.focusDash}` pattern and travel at `{interaction.focusSpeed}`. It replaces the `--red-line` card border for in-card controls; the hairline treatment stays for whole-card selection.
- **Drag scrubs whole dot columns.** A horizontal drag moves a value one whole column (or lattice step) at a time, never a fractional position. Bars, sliders and playheads quantize to site columns, so the control always sits exactly on dots.
- **Long-press is a radial-reveal progress.** Holding a control reveals a ring of sites clockwise from 12 o'clock around the press point; the action fires when the ring closes. Releasing early un-reveals it on the release spring.
- **Hit pad** is invisible. Targets below 24 px (44 px on touch) grow their hit rectangle, not their dots.
- **Hand-over.** A card with an idle demo loop names its on/off key in `handover` (`WidgetPreset`): the first control edit also sets that key to 0, so the visitor takes over on first touch. Shared on a board, one touch stops every card (the dash board's drive loop).
- **Touch is scroll-first.** A vertical swipe over any card scrolls the page and leaves the card untouched. Taps act on lift. A drag control is taken by a horizontal drag or by `{interaction.holdEngage}`; a card you push around in every direction marks its control `gesture: 'surface'`. Details: docs/UX-PLAN.md › Touch policy.

## Do's and Don'ts

### Do
- Reserve `{colors.dotActive}` for genuinely live/active/urgent states — recording, live progress, alerts, destructive actions. Treat it as a scarce resource, exactly one accent per card.
- Route every visual (text, icon, chart, photo) through the `Field → Sampler → Renderer` pipeline. If a new widget can't be expressed as a field, reconsider the widget before adding a one-off rendering path.
- Default to `{grid.quantizeSteps} = 5` for UI widgets to preserve the chunky LED look; only disable quantization for photo halftones and raster scenes, where smooth gradation reads better. A raster scene is a lit or rendered picture that carries its own tone bands: the levels board, `ev-charge` and `vision-camera`. Their text and chrome stay on the quantized tones.
- Anchor a `{component.statusDot}` to any card reporting a live state. It is the system's identity tag, equivalent in role to a signature ornamental motif in any other design system.
- Keep card composition to a 3-column grid with equal `{spacing.cardGap}` gutters as the default — deviate only for genuinely wide content (waveforms, chat).
- Build all hierarchy from **grid size** and **color role**, never from a second typeface or italic/bold variant — there isn't one.
- Fuse cells with `Layer.join`, never with rects drawn outside the pipeline. The accent joins only with `join.accent`.
- Auto-select Canvas rendering for any widget exceeding ~2,000 dots or requiring animation; keep SVG for static, sparse, copy-paste-friendly widgets.
- Animate on the shared clock at 12 fps by default (30 while a card is engaged or under reduced motion). A card that needs more declares `fps` on its preset; on a phone (coarse pointer, save-data, or ≤ 4 cores) it runs at max(12, round(fps / 2)) and never above its own rate (`cardFps`, `src/widgets/fps.ts`). Step motion by time, not by frame, so it reads the same at any rate; goldens sample fixed t and never see `fps`.
- Under reduced motion an animated card holds one still frame (`ctx.reducedMotion`, t = 0). One exception: a game that keeps time declares `playing` on its preset (ARCADE's KNOCK, HOPLINE and PINBALL; CREST, LOCK-ON, STACK and LANDER on LEVELS). So does FRAMES' SUMMER CROSSING for a train the visitor calls (#458), MOSAIC's X-RAY BELT for the one bag a press runs on (#461), OPTICS' VIEWFINDER for its shutter's wipe (#459), KINETIC's CROWD for a wave the visitor sends across the stand (#460), DESK's PRINTER for a receipt the visitor asks for (#464), DEPARTURES' LIFT while the car answers a call the visitor made (#534), CHARTS' GALTON for a ball the visitor drops (#531), and PHYSICS' WIND TUNNEL for a puff of smoke until its front has crossed the card (#530). Once a press starts or resumes a game, its card runs the clock until the game ends, the card leaves view or the page is hidden, with `ctx.playing` set beside `ctx.reducedMotion` so the rest of the card (focus rings, decoration) still holds still. Then it is a still again (#495).
  Cards that declare a rate:

  | Card | `fps` | Why |
  |---|---|---|
  | `pond-koi` | 30 | swimming koi stutter at 12 (docs/living-matter/L-pond.md D7); 15 on a phone |
  | `pond-jelly` | 20 | bell pulses of 1.8–2.4 s and trailing tentacles (L-pond.md D7); 12 on a phone |
  | `pond-slime` | 15 | the network re-routes slowly, the sim steps at 15 Hz; 12 on a phone |
  | `pond-fireflies` | 20 | a flash peaks for .07 s and fades by .2 s; 12 on a phone |
  | `pond-murmur` | 24 | birds fly 22–38 cells/s, about 1.5 cells a frame at 24, so the sheet turns smoothly; 12 on a phone |
  | `pond-terrarium` | 12 | the creeper and the ants are slow; the default rate, declared for the record |
  | `pond-marble` | 20 | koi comb the ink at ~11 cells/s, about half a cell a frame; 12 on a phone |
  | `pond-plankton` | 18 | the Lenia world steps at 90 Hz, so 5 steps a frame; a burst opens at ~20 cells/s; 12 on a phone |
  | `pond-turing` | 18 | the hatchling swims in and the grown fish swims off at up to ~35 cells/s, about 2 cells a frame; the skin steps at 36 Hz, so 2 steps a frame; 12 on a phone |
  | `pond-flow` | 18 | the Flow-Lenia tank steps at 36 Hz, so 2 steps a frame; creatures drift about 4 cells a second and fuse within one; 12 on a phone |
  | `pond-waterfall` | 10 | the loop steps every 100 ms (8 frames, #634): at 10 (phones too) each frame gets exactly one tick, so the beat stays even, and about 14,350 dots a frame cost half of 20 |
  | `mirror-pond` | 30 | the koi pond scene: swimming koi stutter at 12, and camera ripples follow a moving hand; 15 on a phone |
  | `sc-lathe` | 12 | each frame sphere-traces the scene on the CPU; the sun moves slowly, so 12 is smooth and keeps the cost down; declared for the record |
  | `sc-twist` | 12 | the twist and the ring move slowly; capped at the default rate because every frame is sphere-traced on the CPU |
  | `sc-posts` | 12 | the walk is slow and foggy; capped at the default rate because every frame is sphere-traced on the CPU |
  | `sc-chain` | 12 | a slow pendulum swing; capped at the default rate because every frame is sphere-traced on the CPU |
  | `dash-speed` | 24 | the needle eases on a 0.12 s spring and sweeps up to 270° in a pull-away; at 12 it ticks; 12 on a phone |
  | `dash-power` | 24 | the needle swings from regen to full power within a second; 12 on a phone |
  | `dash-road` | 24 | near lane dashes pass at up to 17 m/s, about 3 rows a frame at 24; 12 on a phone |
  | `face-calm` | 24 | a blink lasts about .25 s, 6 frames at 24 and 3 at 12; the 90 ms saccades and the reactions need the extra frames; 12 on a phone |
  | `face-curious` | 24 | a blink lasts about .25 s, 6 frames at 24 and 3 at 12; the 90 ms saccades and the reactions need the extra frames; 12 on a phone |
  | `face-sleepy` | 24 | a blink lasts about .25 s, 6 frames at 24 and 3 at 12; the 90 ms saccades and the reactions need the extra frames; 12 on a phone |
  | `face-pip` | 24 | a blink lasts about .25 s, 6 frames at 24 and 3 at 12; the 90 ms saccades and the reactions need the extra frames; 12 on a phone |
  | `face-grump` | 24 | a blink lasts about .25 s, 6 frames at 24 and 3 at 12; the 90 ms saccades and the reactions need the extra frames; 12 on a phone |
  | `face-bobble` | 24 | a blink lasts about .25 s, 6 frames at 24 and 3 at 12; the head's 1.5 Hz spring and the eye roll need the extra frames; 12 on a phone |
  | `frames-rain` | 15 | a sliding drop moves up to ~48 cells/s, about 3 cells a frame at 15; every frame repaints the glass on the CPU, so 15 keeps the cost down; 12 on a phone |
  | `frames-city` | 15 | the fastest thing is the westbound traffic at ~33 cells/s, about 2 cells a frame at 15; every frame repaints the city on the CPU, so 15 keeps the cost down; 12 on a phone |
  | `frames-snow` | 15 | the near snow falls ~17 rows/s and drifts up to ~40 cells/s in the strongest wind, under 3 cells a frame at 15; its light is baked in 3D one layer per light and toned once per lamp level and headlight key, so 15 keeps the cost down; 12 on a phone |
  | `frames-crossing` | 15 | the train passes at ~120 cells/s and strobes its windows frame by frame; the still part of the frame is cached per step of the light, so 15 keeps the cost down; 12 on a phone |
  | `mo-bounce` | 24 | the dots hop 26 cells in a quarter second; at 12 the arc reads as three jumps; 12 on a phone |
  | `mo-scan` | 24 | the head crosses 114 cells in 1.2 s, about 4 cells a frame at 24, so the trail stays connected; 12 on a phone |
  | `mo-wait` | 24 | the bars cross the rail in under a second; at 12 they skip sites; 12 on a phone |
  | `mo-toast` | 24 | a toast rises 12 cells in .35 s and the error shakes for .35 s; at 12 the shake is two frames; 12 on a phone |
  | `mo-pull` | 24 | the release springs back with one overshoot in about .3 s; at 12 the overshoot is lost; 12 on a phone |
  | `mo-typing` | 24 | the typing dots wave at 1.6 Hz on 3-cell lifts; at 12 the wave stutters; 12 on a phone |
  | `mo-voice` | 24 | icon dots fly up to ~13 cells in about half a second; at 12 a flight is six frames and the paths read as jumps; 12 on a phone |
  | `arc-knock` | 30 | the game steps at 60 Hz and judges a knock to the step; at 12 a beat's swell lasts one frame; 15 on a phone |
  | `lv-crest` | 60 | a driving game: the rover crosses up to ~135 cells/s at top speed, over 2 cells a frame even at 60; the sim steps at 60 Hz, so each frame draws one step; a frame costs under 2 ms; 30 on a phone |
  | `chart-galton` | 30 | a ball hops a peg row in 0.12 s and falls into its bin at up to ~150 cells/s; at 12 a hop is under two frames and the bounce is lost; 15 on a phone |
  | `lv-lock` | 30 | the reticle rides a spring and the lock clicks every 0.3 s; at 12 a click can fall between frames; 15 on a phone |
  | `lv-stack` | 30 | the red row slides up to 16 lattice columns (96 cells) a second; at 12 it skips 8 cells a frame and a drop looks early or late; 15 on a phone |
  | `lv-lander` | 30 | a burn lasts 14 sim steps (0.23 s); at 12 the flame shows on two or three frames; 15 on a phone |
  | `phys-tunnel` | 30 | the smoke marches about 22 cells a second and the eddies turn; at 12 a dot jumps 2 cells a frame and the lines flicker; 15 on a phone |
  | `arc-hopline` | 30 | the track scrolls up to 24 lattice cells a second, under one cell a frame at 30; 15 on a phone |
  | `arc-pinball` | 60 | a pinball table: the ball moves up to ~440 cells/s, about 7 cells a frame even at 60; the sim steps at 60 Hz with swept substeps, so each frame draws one step; 30 on a phone |
  | `arc-poise` | 24 | a weight drops onto its pan in 10 steps and the beam eases after it; 12 on a phone |
  | `lift` | 24 | the car travels up to ~19 cells/s and the arrow scrolls ~26 cells/s, about one cell a frame at 24; a walker's legs swap every .14 s; 12 on a phone |
  | `light-sector` | 24 | the lens turns 18° a second and its cones sweep the sky; at 12 it jumps 1.5° a frame and the flash's bloom lasts two frames; 12 on a phone |
  | `world-stars` | 24 | the opening spin turns the disc up to 180° in 2.4 s, up to 19° a frame at 12, and the ease back to now after a drag runs off the shared clock; at rest a frame repeats until the time shown moves (5 s); 12 on a phone |
  | `mat-ferro` | 24 | the slosh ring runs out at 40 cells/s and a dragged crown follows the finger; at 12 the ring jumps over 3 cells a frame and the spikes rise in steps; 12 on a phone |
- Choose WebGL2 only by content, never by convenience: a card gets it when a layer is tagged for the GPU (`gpuIR` for a Field IR program evaluated per dot on the GPU, `gpuValues` for a CPU field sampled straight into a value texture) and WebGL2 works; `renderer: 'webgl'` forces it. Tag a layer only when its fine dot count is out of Canvas reach (≳ 100k dots, or a pitch below ~1 card px). The tagged field is still an ordinary `Field` at the card's lattice, which is what goldens, SVG export, `describe()` and the Canvas fallback (no WebGL2, context lost, shader failure, or a GPU too slow for the frame budget) draw. A card frame has a budget of 250 ms on the main thread (`GPU_FRAME_MS`, `engine/renderer/webgl/budget.ts`): before the first big frame the renderer times two small draws, and a page whose GPU would go past the budget draws its GPU cards on the CPU at their own pitch. A software rasterizer (SwiftShader, llvmpipe; `softwareGL` reads the renderer name) skips the timing and draws them on the CPU straight away, and the frame that finds the GPU too slow draws nothing, so the next frame comes from the worker instead of a whole-card sample on the main thread. Live GPU frames that still run long are spaced out to a third of the main thread. A GPU card's still frame (reduced motion, paused) draws its passes on WebGL2 like a live frame, and OG images and `snap --gpu` draw them at their density (`passToDots`), so a shared image shows what visitors see. One WebGL2 context per page, which is shared by every card and copied into each card's own canvas. Squircles are exact superellipses (n = 2 + 30r²) with analytic AA, so WebGL ink matches the true dot area. Canvas (Skia) under-covers sub-pixel dots: it draws 79% of a 0.6 px dot. A card of sub-2px dots therefore reads up to ~7% heavier on WebGL (parity gate: mean Δ ≤ 2/255, ≤ 2.5% of pixels off by > 16, PSNR ≥ 32 dB; `scripts/webgl.ts`). The GPU path does not do `sizeCurve`, `jitter`, `sites`, `join`, `shapeOf`, rect cells (`lattice: [kx, ky]`, `sizeAxis`) or `{grid.gap}`; such layers stay CPU instances. Don't GPU-tag a `rotation` or `motif` layer: `layerPass` doesn't test them (first-load bytes), and a tagged one would draw plain. Joined and rect cells draw with no cracks on all three renderers: Canvas fills joined neighbours in one path, WebGL cuts quads on integer cell edges, SVG bleeds joined sides and fades the group with `opacity` (`scripts/squares-browser.ts` gates). A GPU layer does not suppress CPU card cells under its dots, so keep chrome outside its window.

### Don't
- Don't draw text in `{colors.dotFaint}`: on `{colors.surface}` it is about 1.4:1 and can't be read in either scheme. Header tags, captions and footer stats start at `{colors.dotMid}`. A tag that only prints a formula is dropped, not dimmed.
- Don't introduce a second accent hue (a full colour picture is not an accent: see "Full colour pictures" under Photography). `{colors.accentAmber}` exists only inside the `deerflowMosaic` hero preset's ambient lighting — never on flat `dot480` chrome, never on a CTA.
- Don't add drop shadows to cards. The only allowed depth effect is the ambient glow reserved for hero presets, and even that is a soft blur, not a directional shadow.
- Don't render text with a rasterized TTF when the bitmap dot-font covers the glyph — the CJK/SDF fallback exists only for characters outside the curated set.
- Don't skip quantization on UI widgets "for smoothness." Smooth gradients read as a bug in this system, not a feature — the chunkiness is the brand. The only exceptions are photo halftones and raster scenes (the levels board, `ev-charge`, `vision-camera`).
- Don't force SVG rendering on a widget with thousands of animated dots (waveforms, games, dense photos) — this is the single most likely performance foot-gun in the system.
- Don't use a fixed border-radius token where the squircle exponent can be used instead — the continuous roundness slider is a deliberate replacement for a discrete radius scale.
- Don't let card-to-card spacing shrink to fit denser widget content — `{spacing.cardGap}` stays constant; density is absorbed inside the card via `{grid.pitch}`, never at the layout level.

### Chrome components (one per job)
The HTML chrome has one component per job; a new control reuses one of these instead of adding a look.

| Component | Class(es) | Used by |
|---|---|---|
| **button** | `.btn` (`src/site/controls.css`, loaded by every page): a rectangular button, no fill, a 1 px `--line-strong` edge, `--radius-ctl`, `--value` 12 px mono at +.1em; `--wash-hover` and `--line-hover` on hover, `--wash-press` on press, the accent ring outside. 36 px tall on a mouse, `--tap` on touch. Its text keeps its case (`Remember`, `RELOAD`) | RELOAD and GO HOME (the page recovery screen, a load-failed board or card), the consent banner's ALLOW and NO THANKS, the likes question's choices, the boss screen's FLEE |
| **field** | `.field` (`src/site/controls.css`): a one-line `input` or `select` on `--raised`, 1 px `--line`, `--radius-ctl`, 36 px (`--tap` on touch), `--value` 12 px mono, `--mute` placeholder; a wash over the fill on hover and press, the accent border plus the halo on focus. The label beside it is its own component's | BROWSE's SEARCH and TAG, a typing card's words |
| **menu row** | `.menu-row` (`src/site/controls.css`): a row of the solid popover (› menu below). 30 px (`--tap` on touch), `--label` 12 px mono, `--track-label`, uppercase, `--radius-sm`; the label left, a short `--mute` meta right (`<small>`); `--wash-hover` / `--wash-press` and `--value`, the ring inside (`--focus-in`); checked (`aria-checked`) is `--value` on the dot-matrix fill (4 px pitch, `--tint` at 16%). DISPLAY lays its rows out as a grid of dot, name and note (`.skin-menu .menu-row`) | both MORE menus, DISPLAY |
| **icon** | `src/components/icons.tsx`: Lucide paths as inline SVG, 16 px, 1.5 stroke, `currentColor`, class `.icon`, plus 16 px dotted icons (`CommandMenuIcon`, `KeyboardHelpIcon`) on the 5×5 dot grid for the top bar's command menu (with a compact `Ctrl K` / `⌘K` keycap hint `.dock-kbd`) and keyboard help buttons (#683); one export per icon, so a chunk carries only the ones it draws. Small actions take an icon, never an arrow character or a bare word, and stay muted with their control. Where a glyph used to sit (the header carets, the like heart, the time machine's frame steps, close buttons, a link's trailing arrow, the editor's twist, lock, grip, eye and steppers) the icon goes in a `.glyph-mark` span (`controls.css`): the size of the text around it, 10 px at least, with a 1 px stroke, so it centres the same in every font; the liked heart fills with `currentColor`. `scripts/verify/chrome-glyphs.ts` fails on ▾ ▸ ▶ ◀ ■ ● ○ ◆ ◇ ⋮ ♥ ♡ ⌘ in JSX outside a keycap, × as a button's only text and → ending a link (#410) | the toolbar, the card row, NEXT BOARD, the header, the dock, LIKE, the time machine, the editor |
| **status dot** | `.status-dot` (+ `.status-dot--live`), › Status & Indicators | LIVE DATA, the live band, a live card, THEME, TOOLS, the legal pages |
| **pill** | outlined pill: `.board-tabs button`, `.skin-menu-btn`, `.intro-line button`, `.ed-textbtn`, `.ed-row-btns button`; dotted pill `.dot-ring` (DISPLAY, THEME, the CONTRAST: MORE and shared-link switches): a stadium of 1 px dots on the pixel grid, every other pixel of the rasterised outline (`src/components/dotRing.ts`, `ring.css`; the header's pills get it from the idle command layer (`ringHeader`): until then they show text and caret only, then the ring fades in over `--dur-out`, at once under reduced motion), in `--ring-c`, a step up on hover and focus; on and off differ only in the ON / OFF word | board picker, DISPLAY, THEME, the theme switches, editor actions |
| **toolbar** | `.pill-bar` (`PillBar`, `role=toolbar`, ← → Home End) › `.pill` groups › `.pill-btn` (the class names are the old capsule's): a group is one opaque `--surface` box with a 1 px `--line` edge, `--radius-sm` corners and a 1 px `--line` between its buttons; no blur, no shadow. Buttons are 28 px tall on a mouse and `--tap` on touch (padding, not a bigger look), `--label` 12 px mono at `--track-label`, 8 px side padding, the icon 4 px from its label, `--wash-hover` / `--wash-press` (a group of one button also sinks whole on press, › Chrome states), the accent ring inside (`--focus-in`), `--glow-wash` on a switch that is on (X-RAY, `on` → `role="switch"`, `aria-checked`). The `icon` prop takes an icon from `icons.tsx` (› icon); an icon stands alone with its `[data-tip]` tooltip where the label adds nothing (LINK, SHARE, PREV, NEXT, MORE), and a short uppercase label stays where it carries the meaning (PNG, SVG, REMIX, X-RAY, a board's name). Primary actions in the left group, secondary (X-RAY, MORE) in a right group; a narrow panel wraps whole groups. SHARE shows only on a coarse pointer (where Web Share exists), so the desktop row holds X-RAY | the widget page's actions (PNG, SVG, LINK, SHARE, REMIX, PLAY; X-RAY, MORE) and top row (‹ BOARD; ← n/N →), the missing-card BOARDS, HOW IT WORKS and NEXT BOARD under a board, the editor's two-tab note |
| **segmented** | `.ed-seg` (`role=radio` items; the editor's), `.theme-seg` (the THEME picker's, same look); text tabs `.view-tabs`, `.board-group-tabs`, `.ed-tabs` | editor options; views, categories and panels |
| **sheet** | `Sheet` (`.sheet` › `.sheet-rest` + `.sheet-panel` › `.sheet-grab`, `.sheet-head`, `.sheet-body`): a scroll-snap sheet; the five-dot grab handle is shared with `.pal-grab`, `.ed-sheet-grab`, `.xr-grip` | BOARDS, TOOLS; the phone ⌘K, the editor and X-ray sheets reuse its handle and surface |
| **menu** | the solid popover, one look in `raised.css` (each file places its own): the two MORE menus, the widget page's (`.wp-more`, `MoreMenu.tsx`) and a card's (`.dot-card-menu`, `CardRow.tsx`), the header's DISPLAY (`.skin-menu`, `SkinSwitcher.tsx`; its rows keep their dot, name and one-line note as a grid that may wrap) and THEME (`.theme-pop`, `ThemePicker.tsx`; its scheme and size segments and its two switches are its 30 px rows, and a hairline edge to edge sets CARD SIZE apart), and the phone sheets that hold them (`.sheet-panel`, keeping its own top corners and 44 px+ rows). The glass layer (`.ed-menu`, `.pal`: `--glass`, `--glass-blur`, `--radius-panel` outside, `--radius-ctl` rows) is left to the editor's menus and ⌘K. ⌘K's rows (#682) sit under a quiet heading per group (Boards, Pages, Actions, Cards; `--mute`, `--track-wide`), the groups in the order of their best hit, with weak matches (under half the top score) last under More matches: one name each, the one visitors see (a board's `boardLabel`, never its internal title), a board's blurb as a `--mute` second line, `--mute` meta at the right (a count, a card's board) and a row's own key as a keycap. The active row is a `--wash-hover` fill with a 1 px `--line-hover` ring; the accent is only the caret, the field's rule and the matched letters. The keys are one quiet line of words under the list, and the grab handle shows on the phone sheet only. The popover: solid `--raised`, 1 px `--line`, `--radius-ctl` outside and `--radius-sm` rows inside a 4 px pad, `--shadow-pop`, no blur. Rows are `.menu-row` (› menu row), one line each: the label left, a short `--mute` mono meta right (`/x7k2`, `static SVG`); a 1 px `--line` edge to edge starts a group (before BACK TO <BOARD>; before a card's X-ray toggle). On a narrow card (COMPACT on a phone) a card menu's label wraps inside the card's width. The widget MORE sits under its trigger with their right edges lined up, flips above when there is no room and stays on screen; it is measured once on open, then placed by one transform | DISPLAY, THEME, editor menus, widget MORE, a card's MORE, ⌘K, sheets |
| **note bar** | `.ed-other` (`OtherTabNote.tsx`): a slim opaque `--raised` bar across the top of the editor canvas with a 1 px `--line` under it, never the accent; the text left in 12 px mono, the actions right as one toolbar group with no fill. On a narrow canvas the group wraps under the text with both buttons together. A link-import banner or prompt moves down under it | the editor's "Changed in another tab." with RELOAD and KEEP MINE |
| **floating bar** | `.ed-selbar`, `.ed-qbar`: a `--surface` bar over the canvas (1 px `--line`, `--radius-card` / `--radius-ctl`), grey buttons, the accent edge and `--glow-wash` only on a pressed one | the editor's phone selection bar; the quick bar over a selected layer (tone, lattice, size, EDIT, INK, PICK) |
| **card row** | `.dot-card-row` (`CardRow`, in a `.dot-slot` with its card): one quiet line under the card, `--mute` at rest and `--label` while the slot is hovered or focused. On ALL the name and its board (a link) on the left in `--fs-tag-8` mono; on a board no name (the card's header shows it). On the right three 16 px icons (`icons.tsx`, › icon): open (a link to `/widget/<id>/`), copy link, more; no border, no fill, each with a `[data-tip]` tooltip left of the icon, 20 px tall inside the icon's 24 px band (so it clears its card and the card below), and a name with the card's ("Open Timer"). Copy link says "Copied" while the site's polite toast does. 20 px under a card (28 on touch); 24 px targets, 44 on touch, through padding and hit areas. More opens `.dot-card-menu` under the row | every board and ALL |
| **link** | `.wp-link` (inline text links): `--value` text with a 1 px dotted underline in `--line-hover` (offset 3 px) at rest, a solid `--value` underline on hover and press, the accent ring on `:focus-visible` | the widget page's info table (BOARD) and credit line, the board intro's links (`.board-intro a`) |
| **tag** | `.wp-chips li`: a static label, `--mute` mono with a small `--dot-mid` dot before it; no outline, no pill, no hover, so it never reads as a control | the widget page's ANIMATED, LIVE DATA, CAMERA, ... |
| **tooltip** | `[data-tip]` (+ `[data-kbd]` for the keycap) inside a group (`.pal-dock`, `.pill-bar`) | the dock; the widget page toolbars |
| **keycap** | `kbd` in `.pal`, `.pal-shell`, `.pal-boss`, `.xr-time`, `.dock-kbd`, and the tooltip keycap: a dotted edge on a dot-matrix fill (or plain dotted border in the top bar) | a ⌘K row's own key (its footer writes keys as words), the top-bar command menu hint, the shell, the time machine |
| **terminal** | `.pal-shell`: a dot-matrix screen (`textAt` rows on one grid, `tileStyle`) under its own text, a `role="log"` list (`.pal-shell-log`) and the line (`.pal-shell-input`), both transparent on the same 6 × 9 dot cell (`--d` = one dot), so output selects, copies and links while the dots stay what you see; tones: input `value`, output `idle`, notes `faint`, errors `mid`, prompt and cursor `active` | the dot shell (backtick) |
| **loading sign** | `[data-sign]` (`src/components/waitSign.ts`, `waitSign.css`): a grid of unlit dots in `--dot-mid` on a 10 px pitch over a card's drawing area while its first dots are late, slowly pulsing between hidden and .55 opacity. It starts 300 ms after the card comes on screen (200 ms counted in frames before its box exists, the rest as the animation's delay), so a card that draws sooner never shows it or pays for it, and it is gone at the first frame with dots. One composited opacity animation, no mask, held still under reduced motion, never the accent | a card on a board, ALL, a category or its own page; ALL's empty slots; a board or card page whose chunk is loading |

**Tooltip rules.** A tooltip is `[data-tip]`, never a native `title`. One at a time (the hovered control). The first in a group waits `--dur-tip`; moving to a neighbour shows its tooltip at once, until the pointer leaves the group (a registered `--tip-on` custom property that switches on after the delay and off at once, no JS). Keyboard focus shows it without the wait; a press hides it. On touch (`hover: none` or a coarse pointer) hover tips don't show, so a tap never leaves one behind; keyboard focus and a copy's "Copied" (`.copied`) still show theirs (`tips.css`). No motion.

**Hover intent.** DISPLAY and THEME open after the mouse rests on them for 100 ms (without taking focus) and close 150 ms after the mouse leaves; a click or the keyboard opens them with focus inside. THEME fetches its popover chunk during those 100 ms. Touch never opens them by hover (`pointerType` must be `mouse`).

**Keyboard (#352).** Three shared pieces, so the keys work the same everywhere. A menu button is `useMenuButton` (`src/hooks/`): ↑ or ↓ on the button opens the menu on its last or first item (a radio menu on its checked one), ↑ ↓ Home End and a first letter move, Escape closes with focus back on the button, Tab and a press outside close, the button carries `aria-controls`, and one rule places the menu: under its button with the right edges lined up, above when there is no room, 8 px inside the viewport (the two MORE menus, DISPLAY). A group with one tab stop is `useRoving`: arrows wrap, Home and End jump, and tabs and radios pick as they move (the toolbars, the view tabs, the X-ray tabs, the skin list, the theme radios and swatches). An overlay is a modal `<dialog>` through `useModal` (`Modal.tsx`): the page behind is inert and focus goes back to the opener without scrolling (sheets, ⌘K, the shell, the boss card, the likes question). A busy or paused control is `aria-disabled` and ignores presses, so it keeps focus. **On/off:** a control that turns something on or off keeps one name and is a switch, `role="switch"` with `aria-checked` (the TOOLS tiles, the dock's X-RAY and TIME, the X-RAY pill, the X-ray panel's solo and mute, the THEME switches, the essay's toggles); its on look keys off `[aria-checked="true"]`. `aria-pressed` stays for a press that marks a thing rather than a setting (a like, the board tab on show). **Keyboard hints (#411)** are written the Windows way ("Ctrl K", "Ctrl+Shift+L") and shown through `forPlatform` (`src/site/keys.ts`): ⌘ and ⇧ joined to the key on a Mac, iPhone or iPad, as written elsewhere (the dock keycap, the ⌘K prompt, ABOUT's KEYBOARD, the editor). A keycap written in symbols (← →, ⇧X, the code) keeps them on screen and gives readers words through `KeyWords` ("Left Right", "Shift X"). Footers write keys as words: ENTER, ESC, TAB.

## Responsive Behavior

### Breakpoints

| Name | Grid Behavior | Key Changes |
|---|---|---|
| desktop-wide / desktop | columns per CARD SIZE, the same on every board (› Board grid), `{grid.pitch}` = 4px | The frame caps the grid at 1360 px of content: every board shows 3 columns at the default CARD SIZE (LARGE), 4 at MEDIUM and 5 at COMPACT |
| tablet | one or two columns fewer, by the same rule | The grid drops a column whenever a card would get narrower than `--card-min`. There is no fixed breakpoint |
| mobile | 1-column board (2 at COMPACT), square cards | Full stack; `{typography.displayDot}` steps down one tier to `{typography.headingDot}` to preserve legibility at narrow width |
| led-panel (physical) | Fixed native resolution | `{grid.pitch}` locked to the panel's real dot pitch; `{grid.quantizeSteps}` reduced to match the panel's actual bit-depth per LED |

### Density Scaling
Unlike a typical responsive system that reflows layout, Dot/480's primary responsive lever is **`{grid.pitch}`** — the same widget config renders at native fidelity on a physical LED panel and at high dot-density on a retina display simply by changing one number. Card *composition* (3-column, 2-column, 1-column) follows standard breakpoints; dot *density within* a card is decoupled from viewport size entirely.

### Collapsing Strategy
- **Board grid:** auto-fill, the same on every board, between the CARD SIZE bounds (› Board grid). Gutters (`{spacing.cardGap}`) hold constant, and cards stay square down to the single-column stack.
- **Phone header (T3):** the intro is one line (a short sentence, the essay link and ×; the targets overhang the line), and the two picker strips sit under it: intro + picker ≤ 120 px. ALL leads the group strip and scrolls with it. Each strip fades at an edge only while there is more to scroll that way: a scroll-driven `mask-image`, `animation-timeline: scroll(self inline)`; a strip that fits has no timeline, so it has no fade.
- **Phone form (#467):** a card can declare a second, taller grid for narrow screens (`WidgetPreset.narrow`: a breakpoint in px of viewport width, the grid, its layers and controls). Below the breakpoint the site draws that form instead (`DotWidget`, read through `atWidth`); a card without one keeps its grid at every width, so its goldens never see a phone. The FRAMES cards use it: under 600 px each is 144 × 108 cells, a 4:3 crop of its 192 × 108 scene, so a 390 px phone shows it about 270 px tall instead of 200. Goldens pin the wide form; `scripts/frames-phone.ts` checks the crop.
- **Wide widgets:** waveform, chat, and message-list cards span 2 columns at desktop/tablet, collapse to full-width single-column at mobile without changing internal dot density.
- **Widget page (#183):** above 760 px wide and 560 px tall the page is an app that fits the viewport, with no page scroll: the site's top bar (› Layout › Header), then the card at the top of a stage that scales it to fit (a size container; the card keeps its aspect and never passes its native size) beside a 280–340 px side panel. The panel opens with the card's own row, level with the card's top edge: previous / count / next, then close (a × icon, `CloseIcon`) on the frame's right edge. Under it the panel (name, blurb, the toolbar: PNG, SVG, LINK, REMIX (and SHARE on touch) left, X-RAY and MORE right; then the tags and the facts) scrolls on its own, and the footer is one slim line. Close is a real link to where the card was opened (ALL with its filters and scroll, a category, a board), else the card's board; its name and tooltip say where ("Back to all cards"). Escape does the same when nothing else takes the key (an open menu, sheet or dialog, the palette, a card's own controls, a text field or slider; `escapeClose.ts`), and ← → walk the board. Phones and short windows stack the card over the panel and scroll; a phone pins the card's row under the status bar in place of the top bar, close at its right end, with the tab bar at the bottom. MORE is a menu button (`MoreMenu.tsx`): the opaque popover sits under its button, right edges lined up, flips above when there is no room, and stays inside the viewport (› Chrome components › menu).
- **Phone shell (≤ 760 px, `src/site/mobile/`):** the site chrome becomes an app shell. A compact sticky top bar names the place (on EXPLORE it opens the board sheet) and holds search; a bottom tab bar (EXPLORE / MAKE / ABOUT / TOOLS) sits over the home indicator; the board groups and boards are sideways thumb strips; the dock, the DISPLAY menu and the ⌘K palette become bottom sheets (grab handle, swipe down, backdrop, Escape). Every chrome target is ≥ 44 px (`--tap`); the accent marks only the active tab, board and live state. The layout tokens `--app-top` and `--tabbar-h` (both include the safe-area insets; › Layout tokens) let fixed or pinned UI sit clear of the bars.
- **Renderer fallback:** below a device-performance threshold (detected via a quick canvas-fill-rate probe), all widgets fall back to Canvas rendering regardless of dot count, trading copy-paste-ability for guaranteed frame rate.

### Image Behavior
- Halftone photo cards resample at the target grid resolution on load — there is no "responsive crop," since the dot grid itself is the resolution; a smaller card simply requests fewer grid cells from the same source image.
- Camera-viewfinder and vision-AI cards keep a fixed aspect ratio (4:3) and letterbox rather than crop, so corner-bracket and bounding-box overlays stay geometrically correct at any card size.

## Iteration Guide

1. Focus on ONE generator or widget preset at a time. Pull its config object from `widgets/index.ts` and verify every field/style/theme reference resolves against the token tables above.
2. Reference tokens directly (`{colors.dotActive}`, `{component.progress-ring}`, `{rounded.default}`) — do not paraphrase or invent parallel names.
3. Run `pnpm verify` after edits — it checks sampler/squircle/text geometry and smoke-renders every preset (dot count, finite radii, unique ids).
4. Add new interactive states as separate component entries (`-selected`, `-disabled`, `-active`) — do not bury them inside a single widget's prose description.
5. Default text to `{typography.bodyDot}`; reach for `{typography.displayDot}` only for a card's single primary value; reserve `{typography.heroDot}` strictly for splash/marketing boards.
6. Keep `{colors.dotActive}` scarce per board — if more than one card shows a solid red fill/ring in the same 3×3 grid, ask whether one of them is actually "informational" rather than "live," and recolor it to `{colors.dotIdle}`.
7. Before adding a new generator type, check whether the need can be expressed as a new `Field` function feeding the existing sampler/renderer/theme pipeline — new generators should be rare; new widget *presets* (a new config on top of existing generators) should be common.

## Devices

One card, many physical surfaces (P5, `src/engine/device/`). `toDevice(spec, profile, { ctx })` samples the card (or its curated `variants['CxR']` when the device grid has one), splats each dot's light (area × opacity × colour luminance; `{colors.dotActive}` = full light, monochrome panels have no red) onto the device grid area-weighted, then applies the profile's tone map. Simulators are pure in t: `createEinkSim`, `createFlipSim`, `ledGlow`, `plotPaths` / `plotAt` / `penPlanSVG`. Board `surfaces` shows the same timer on all five.

| Profile | Grid | Mask | Bits / tone map | Pitch | Dot | Refresh (demo) | Physics |
|---|---|---|---|---|---|---|---|
| `browser` | 144×144 | — | 8 / linear | .6 mm | circle | 60 Hz | — (the card itself) |
| `glyph-matrix-25` | 25×25 | round, 489 LEDs | 8 / linear (PWM), γ 2.2 | 1.5 mm | circle | 60 Hz | LED bloom .14 to 8 neighbours, off-lens glow .05 |
| `trmnl-800x480` | 800×480 | — | 1 / blue-noise dither (STBN slice 0, static) | .2 mm | square | 1 Hz | e-ink: full refresh every 10 (.9 s flash), partial .32 s, ghost .3 × .8 per partial |
| `flipdisc-28x14` | 28×14 | — | 1 / threshold .5 | 10 mm | disc | 1 Hz | column scan 20 ms, rotation ω 60 rad/s, ζ .32 (overshoot 1.35, settle .24 s) |
| `plotter` | 48×48 | — | 2 / blue-noise | 2 mm | pen | — | level k = k loops (r .42 cells), draw 90 / travel 260 cells/s, NN travel order |

- **Variants vs resampling:** grids under ~32 cells (`25x25`, `28x14`) get a curated layout (MASTER-PLAN §3.9); bigger ones resample the authored TILE card. Previews of big panels use `previewProfile(p, k)` (the TRMNL card shows 1/6: 133×80, one pixel per card cell).
- **Card look:** e-ink paper = `{colors.dotIdle}` dots, ink = no dot, ghost = one tone step down; LEDs and discs are dot sites in size/tone bands; flip-disc black faces stay visible in `faint`.
- **Time:** device cards read board time `t + data.clockOffset`; `createClockSync` (`src/engine/clockSync.ts`) keeps tabs on one epoch over BroadcastChannel. The flip-disc card is silent: its clack sound and the `clack` flag were removed.

## Display skins

One global switch (header control, `?skin=`, localStorage `dot480:skin`, `setSkin(name)`) shows every board on a different physical display (C7, `src/engine/display/`, `src/components/skins/`). There are four, in this order everywhere (DISPLAY, the phone TOOLS list, ⌘K, the arrow keys): **OLED, NIXIE, VFD, CRT** (#345). A `?skin=` link or a saved `dot480:skin` that names anything else (LED, INK, FLIP, LCD and GROUT were removed) opens on OLED with no error; a link decides over a saved skin (`pickSkin`, `scripts/verify/skins.ts`). A skin is a **post-raster stage**: the card is sampled and rasterized exactly as on OLED, then an overlay canvas redraws that raster with the display's physics. Skins change physics, never palette roles: neutrals may take a phosphor's colour, the board's one `{colors.dotActive}` stays the only hue. **VFD takes the theme accent** (owner decision 4): the app passes the card theme's `dotActive` into the stage (`StageOptions.accent`), neutrals glow in the accent's hue at full drive lifted towards white (`white` .3), and the colour matrix `[accent phosphor]·pinv([accent 1])` passes the accent itself unchanged; a theme switch rebuilds the VFD stage live. The CRT's phosphor stays white (every colour passes) and Nixie's neon stays orange (its matrix passes only the red column, so under a non-red accent the tube is all neon). Every dark accent × VFD stays inside sRGB with lit dots ≥ 3:1 on the stage (`scripts/display.ts`). Goldens are untouched (browser only).

| Skin | Physics | Refresh drawn on switch |
|---|---|---|
| `oled` | none: the card as sampled (default, no overlay, `display: contents` wrapper) | overlay wipes off top → bottom |
| `nixie` | neutrals → warm neon, 3-level glow, hex anode mesh, slow flicker | ignition stutter |
| `vfd` | neutrals → the accent's phosphor (accent kept), glow, diamond wire mesh + filament wires | filament warm-up stutter |
| `crt` | afterglow v′ = max(v, old·e^(−Δt/τ)), τ .085 s; 2-level mip bloom; scanlines; barrel glass k .05; rounded vignette | beam line, then the raster opens vertically |

- **Cost:** every skin is GPU-side 2D ops (drawImage, composites, mips, one SVG colour-matrix filter; no readback). A static card is re-skinned from its existing frame (no re-sample); a running card's canvas is copied once per its own tick. Every stage on the page draws from one frame loop (`src/components/skins/schedule.ts`, #583). While the page keeps the display's frame rate, every stage that asked renders every frame; once frames run long, the stages take turns inside half a display frame (one always renders) until they fit again. A stage out of view stops after its first frame, its card is not copied, and it picks up as it comes back. `scripts/site/theme-speed.ts` gates a full board at rest under a skin on the cards in view: no dropped frame in 500 ms, and their stages show the card frames they copy (at most a tenth overwritten before a render).
- **Reduced motion:** no power-on animation, no nixie flicker.
- **Not skins:** the SURFACES cards (`surface-glyph`, `surface-flipdisc`), `sq-gameboy` and the device profiles in `src/engine/device/` draw e-ink, flip-disc, LCD and LED panels as cards, inside the pipeline.
- Not yet: split-flap skin (the split-flap text motion already exists per card), real-hardware calibration.

## Theme

A theme is **scheme × accent** (docs/LAYOUT-THEME-PLAN.md §4), named `${scheme}_${accent}` (`dark_signal`, `light_cobalt`). `dark_signal` is the canonical theme: goldens, OG images and the no-JS fallback use it, and it equals the colours above exactly. A visitor picks *which* hue is the accent; a board still shows only one (`{colors.dotActive}` = the theme's `--red`).

- **Schemes:** `dark` (today's neutrals, `dot480`) and `light` (the warm `paper` preset: room `#F1F0EC`, card `#F8F8F5`, ink dots). `system` resolves to one of them from `prefers-color-scheme`. Default: `system` + `signal`, so a visitor whose OS is light gets `light_signal`.
- **Accents (7 + custom):** `signal` (h 29, today's red), `amber` (75), `phosphor` (145), `cyan` (210), `cobalt` (260), `vite` (vite.dev's purple, hand-pinned), `magenta` (350). Hues ≥ 25° apart. `custom`: any hue 0–359, generated in the browser (see Custom hue below).
- **Source:** `src/site/theme/accents.ts` (generator, pure) → `npx tsx scripts/site/theme.ts --write` → `table.ts` (all roles), `dots.ts` (engine tokens), `themes.css` (CSS variables). The site runs no colour math. `scripts/site/theme.ts` checks the table (also in `pnpm verify`).

### Roles
Components and cards read roles, never hues. Same keys in every theme. **One set of names:** the roles are the CSS custom properties of `src/tokens.css` (the table under "CSS colour roles" above); `src/tokens.css` keeps their `dark_signal` values (the no-attribute fallback of every page) and `themes.css` sets them per theme. `--red` is `{colors.dotActive}` whatever hue the theme gives it: the name is kept, never aliased (`--accent`, `--primary` do not exist).

| Group | Roles (CSS `--name`) |
|---|---|
| Neutral | `bg`, `panel`, `surface`, `raised`, `line`, `line-strong`, `tint`, `shade`, `well`, `scrim`, `value`, `label`, `mute`, `dim` |
| Dot tones | `dot-faint`, `dot-mid`, `dot-idle`, plus `value` (the brightest tone) |
| Accent | `red` ({colors.dotActive}), `red-dim` ({colors.dotActiveDim}), `red-text` (the accent as text, ≥ 4.5:1), `red-line` (active border, focus ring, ≥ 3:1), `red-halo` (chrome halos only), `selection` (`::selection`, the accent at 30%) |

The 12% wash and the glow are built from `--red` in `src/tokens.css` (`--glow-wash`, `--glow-halo`, `--glow`); they and the other chrome materials (`--line-dot`, `--hair-x`/`-y`, `--wash-*`, `--glass`, `--shadow-raised`) are declared on `:root, [data-scheme]`, so a pinned subtree draws its own lines and glow.

In `light`, `--tint` is the ink (washes and dotted lines darken the paper) and `--shade` a deep ink (shadows, scrims). Text roles in light: `value` ≈ L .22, `label` .38, `mute` .50; the glyph grey `dim` .60.

| Theme | `--red` | `--red-text` | `--red-dim` |
|---|---|---|---|
| `dark_signal` | `#FF3B30` | `#FFA193` | `#B8241A` |
| `light_signal` | `#E43226` | `#B42219` | `#FF9687` |
| `dark_vite` | `#B39AFF` | `#C2AEFF` | `#6C3BFF` |
| `light_cobalt` | `#105FD9` | `#0145A7` | `#8DB8FF` |

The other ten are in `src/site/theme/table.ts` (`npx tsx scripts/site/theme.ts` prints them all).

Engine side: `themeTokens(scheme, accent)` (`src/site/theme/theme.ts`) returns a `ThemeTokens`: `dot480` (dark) or `PAPER` (light) with the theme's accent, dim, value and surfaces. On the site it reads them from the theme CSS (so the first load carries no colour table); `tokensOf()` (`src/site/theme/tokens.ts`) gives the same from the generated table for scripts. Both return `dot480` itself for `dark_signal`, and memoise per name. The browser probe checks they agree in all 14 themes.

### Generator rules
Each accent is one OKLCH hue with a 12-step ramp per scheme (1–2 washes, 3–5 fills, 6–8 lines, 9–10 solid, 11–12 text). The generator clamps or nudges until every rule passes, and hand-pinned values must pass them too.
- **Gamut:** every colour is inside sRGB. Chroma is binary-searched at fixed L and h. Cut today: dark cobalt −11%, dark magenta −34% (its L rose to stay clear of the idle grey for protans), light amber −16%, light cyan −14%.
- **Dots:** `red` and `red-line` are ≥ 3:1 on `surface` and `bg`.
- **Text:** `value`, `label`, `mute`, `dot-idle` and `red-text` are ≥ 4.5:1 on all four surfaces, in every theme, with no waiver. `red-text` is also ≥ APCA Lc 60 on `surface`. `dim` is not text and is ≥ 3:1. Every `color:` in the site CSS must be one of these roles (or `bg` / `tint` on their fills, `dim` on the editor's glyphs): accent text is always `--red-text`, never `--red` (`scripts/site/theme.ts`).
- **Only what the site reads:** the generator makes no role that no CSS reads. Hover, press, text on a solid fill and the hero inset pair went in #356; a future one comes back with its first reader and its contrast check.
- **Colour-blind safety:** in normal vision and under simulated protanopia, deuteranopia and tritanopia (Machado 2009), `red` differs from `value`, `dot-idle` and `dot-mid` by ΔL ≥ .08 or ΔE_OK ≥ .10. If needed, the solid's L is searched ±.3 (nearest first) to get there, then at .85, .7 and .55 of the chroma (a few custom pink-reds on paper need it).
- **Tone order:** APCA on `surface` gives faint < mid < idle < value, and `red-dim` < `red`.
- **`red-dim`:** dark uses step 7 (a dimmer accent). Light uses step 7 too, a lighter tint (less ink), which matches vite's pinned `#B39AFF`.
- **Tinted neutrals:** surfaces lean toward the hue by C .005 (vite .014), `line`, `line-strong`, `mute` and `dim` by .010, `label` by .006, and `value` by .003. Light gets 70% of these. L is kept. Neutral dot tones stay untinted, and `dark_signal` is not tinted at all.
- **Pins:** `dark_signal` keeps `#FF3B30` / `#B8241A`. `vite` dark is `#B39AFF` (line and dim `#6C3BFF`). `vite` light is `#6C3BFF` (text `#6B1EB9`, line `#8A63FE`, dim `#B39AFF`). Dark vite's `red-text` is `#C2AEFF`, because `#B39AFF` reaches only Lc 55.
- **No waivers (T6):** the `dark_signal` exception is gone: `mute` is `#81858B` (was `#6E7278`, 3.46:1 on `raised`). It is not an engine token, so no card moved.
- **Gradient rule:** `red-halo` (vite: electric `#6C3BFF` → vite `#B39AFF`) is for chrome halos only: glow, focus and live ring, swatch ring. Never use it on dots, text or lines.

### Contrast (`prefers-contrast: more`, T6)
- `themes.css` has a `@media (prefers-contrast: more)` block per theme: `label`, `mute` and `red-text` at ≥ 7:1 (AAA) on every surface, `dim` at ≥ 4.5:1, the hairline alpha doubled (dark .16, light .24). Only lightness moves, so each theme keeps its look (`moreRoles()` in `accents.ts`; checked in all 14 themes and on every custom hue).
- `src/tokens.css` follows with the materials: dotted rules at 44% ink, hover outlines at 50%, firmer washes, and opaque raised layers (no glass, no blur).
- The custom hue's CSS carries the same block.
- **CONTRAST: MORE** (the switch in THEME and TOOLS › THEME; ⌘K "Contrast: more" and "Contrast: follow the system"): the same roles and materials without the OS setting. The store puts `data-contrast="more"` on `<html>` and keeps `contrast: "more"` in `dot480:theme`; `themes.css` repeats each theme's contrast block under `:where([data-contrast="more"], [data-contrast="more"] *)` (same specificity as the theme rule, so it wins by order), and the chrome materials of the `src/tokens.css` contrast block are copied after them under `[data-contrast="more"]` (by `scripts/site/theme.ts --write`). The OS setting still applies by itself; while it does, the switch reads ON · SYSTEM and can't be turned off. The boot script sets the attribute too (`?contrast=`, then the stored choice), so it is there before first paint, and the legal pages, which run no bundle, keep the choice.

### Custom hue (T6)
- The 8th swatch in the picker. The visitor picks only the hue (a slider, 0–359°); chroma and lightness are interpolated around the hue circle between the two neighbouring presets and then clamped by the generator's rules, so no pick can be illegible: `scripts/site/theme.ts` sweeps all 360 hues × 2 schemes through the text, dot, line, colour-blind, tone-order and gamut rules.
- `src/site/theme/custom.ts` (lazy, with the generator) turns a hue into CSS for both schemes, scoped like the presets (`[data-scheme][data-accent="custom"]`, plus its contrast block). The store keeps `{ accent: "custom", hue, css }` in `dot480:theme` and writes the CSS into `<style id="theme-custom">`; the boot script writes the stored style before first paint, so a custom hue doesn't flash either. The store reads back only the hue: once the bundle runs it makes the CSS again from the hue and replaces the boot copy, rewrites a stored copy that isn't the generator's, and drops one with no valid hue (so a tampered entry gives nothing but a valid hue). `custom` resolves only while a valid hue and its CSS are stored; a picked preset keeps the stored hue for the swatch. The console's `dot480.setTheme` takes `scheme`, `accent`, `contrast` and `hue`, never CSS.
- Neutrals are tinted toward the custom hue like a preset's. Share links of a custom theme carry `?scheme=<scheme>&hue=<0–359>`; the recipient's store makes the same CSS from the hue (with the lazy generator once it loads, so the scheme paints first and the hue a moment later) and stores nothing. `?hue=` takes a number of degrees, rounded and wrapped into 0–359; anything else is ignored, and a preset `?accent=` / `?theme=` in the same URL wins. The essay figure that shows a deliberate second accent treats custom hues 180–300° as blue.

### Runtime
- `<html data-scheme data-accent>` is set before first paint by the inline boot script in the `<head>` of every HTML entry (`index.html`, `blog.html`, `privacy.html`, `terms.html`; `src/site/theme/boot.ts`, byte-identical everywhere so the one sha256 in the CSP in `vercel.json` covers them). It also rewrites the `color-scheme` meta and the `theme-color` meta (the scheme's `bg`), which sit above it.
- **Themed pages:** the app, the blog (the essay is one of its posts) and the privacy and terms pages. The blog and legal pages load `themes.css` through `src/essay/essay.css`; their meta grey is the idle dot grey on dark, the theme's `mute` on paper (all text ≥ 4.5:1 in all 14 themes, checked by `scripts/site/theme.ts`). The legal pages run no bundle, so their `theme-color` stays the scheme's `bg`. Essay figures read `useThemeTokens()`; the halftoned portrait (FIG flicker), the photo cards and the torch-in-the-dark corridor stay dark insets on paper.
- After that, `theme.ts` maintains the attributes and the metas (`theme-color` = the theme's exact `--bg`). Resolution, per field: `?scheme=` / `?accent=`, then `?theme=<scheme>_<accent>`, then localStorage `dot480:theme`, then the defaults; `?hue=` asks for a custom hue and `?contrast=more` for CONTRAST: MORE, both read by the store after boot. URL params are never persisted; `setTheme()` persists.
- `src/index.css` imports `themes.css` right after `tokens.css`: `[data-scheme]` has the same specificity as `:root`, so the later file wins. `color-scheme` comes from `themes.css` (dark when there is no attribute).
- `.no-transition` is on `<html>` for the frame of a switch. Cards re-sample once per switch (their tokens object changes); switching back is a cache hit.
- **Scoping:** a subtree pins a theme by carrying **both** attributes (`data-scheme` and `data-accent`); its descendants inherit. (A subtree with only one attribute is not supported: the CSS has one compound selector per theme, which keeps nested scopes unambiguous.)
- **Switching:** the THEME popover (desktop header) and TOOLS › THEME (phones), below; outside the app, the site bar's THEME button (a muted icon at the bar's end on the blog, its posts, the lab and the legal pages, `src/site/bar/ThemeShell.tsx`, #34), a native popover under the bar (a bottom sheet on phones) with the same controls minus CARD SIZE, loaded on first use; ⌘K "Theme: system / light / dark", "Accent: `<name>`" (7) and "Accent: next"; `?theme=light_cobalt` (or `?scheme=` + `?accent=`) in the URL; `dot480.setTheme({ scheme, accent })` in the console (instant, no wipe).

### Picker (T5)
- **Where:** the header's THEME button sits right after DISPLAY (its dot is the current `--red`), and opens a popover (`src/components/theme/`; the popover's content is a lazy chunk, fetched during the hover intent). Phones hide it; TOOLS has a THEME section with the same controls above DISPLAY. Nothing in it measures the header, so a header that hides on scroll keeps working.
- **Controls** (`ThemeControls`, shared): the shown theme's name (in `red-text`) and its tone ramp (faint, mid, idle, value, accent: five dots); scheme as a segmented SYSTEM / LIGHT / DARK (`role=radio`, arrows pick); the 7 accents and `custom` as swatches (custom is a rim of dots until a hue is set; picking it opens the hue slider, a native range over 36 dots, each the generated accent of its hue on the shown scheme; dragging applies at once, without the wipe), each a 7×7 dot disc in its own colour on the shown scheme (a horizontal `listbox`: arrows, Home and End move focus, Enter, Space or a click picks; the picked one has its `red-halo` behind it and a `red-line` ring); a line on the accent; the CONTRAST: MORE switch; the share-link switch. Targets: 32 px in the popover, 44 px in the sheet.
- **Live preview:** hovering (mouse) or focusing a swatch or a scheme puts that theme's `data-scheme` + `data-accent` on the popover's root, so the popover itself (surface, text, ring, ramp) shows it; the page changes only on a pick. Each swatch is its own scope (both attributes), so its disc is `var(--red)` of that theme: no colour table in JS.
- **The switch moment** (`src/site/theme/moment.ts`, `switchTheme`): a pick runs `document.startViewTransition`; the new page shows through a mask whose halftone front spreads from the pressed control's centre (solid inside, then dots of .5, .32 and .16 of a 10 px lattice: a fold of disc and dot masks with `mask-composite`), so what is near the control turns first and the far corner last, over `--dur-wipe`. The band is 8% of the distance to the farthest corner (≥ 40 px). The old page is a still underneath; the cards re-sample once, live under the mask. Palette commands wipe from the middle of the screen. **Instant**, with no transition, under reduced motion (the OS setting or the ⌘K override), without the API, or in a hidden tab.
- **The pick shows first (#578):** the picked option shows as picked on the next frame (`usePickedTheme`, from `src/site/switching.ts`), and the wipe starts on the frame after, so the still of the old page already has it. While the page applies a theme or DISPLAY pick, three busy dots (`.switch-busy`, in the text's colour, never the accent; still under reduced motion) take the caret's place on the pressed header button and sit in the theme controls' head, and a polite live region says "Applying theme" or "Applying display". They go a frame after the cards have committed the change, or after 800 ms at most. The cards read the theme and the skin through `useTransitionStore` (`src/hooks/`), so they re-sample in a React transition after the first paint, a few frames after the chrome. Picks made inside one frame merge into one and the last pick wins; a pick back to the shown theme cancels the waiting one. `scripts/site/theme-speed.ts` (a probe) times it on full boards: a painted frame shows the pick within 100 ms of the click, and the last of several quick picks wins.
- **URL params** still apply to the visit and are never stored; an explicit pick (popover, sheet, ⌘K) drops `theme` / `scheme` / `accent` / `hue` (the contrast switch: `contrast`) from the address bar, so a reload keeps the pick.
- **Share links (opt-in, off by default):** "Shared links keep my theme" (`src/site/theme/share.ts`, localStorage `dot480:share-theme`). On, the links the site copies or shares (⌘K "Copy deep link", the card's LINK, TOOLS › SHARE, the widget page's LINK, SHORT and SHARE) carry `?theme=<scheme>_<accent>` of what the visitor sees (`system` resolved), or `?scheme=` + `?hue=` for a custom hue, plus `&contrast=more` when the visitor turned CONTRAST: MORE on. Card HTML and SVG exports keep the canonical link.
- **Probe:** `scripts/site/theme-picker.ts` (after a build): hover intent, the preview, the wipe's origin and its mask (held at 20% and 45% and captured to `.snapshots/t5/`), the popover staying open through the wipe, the keyboard, share links, ⌘K, URL params, reduced motion (instant), and the touch sheet (44 px, no overflow, taps switch with the sheet open).
- **Hover during the wipe:** a view transition moves hit-testing off the page, which reads as the mouse leaving; a hover-opened THEME waits for the wipe to end and re-hit-tests the mouse's last position before it closes.
- **Board ⇄ widget page (X1):** a card's OPEN (the card strip: OPEN, LINK, …), Back and Forward, and the widget page's BOARD run `document.startViewTransition` (`src/site/viewTransition.ts`): the card's frame (`view-transition-name: dm-card`) flies between its board slot and the page's stage over `--dur-enter` with `--ease`; its canvas is hidden in flight (`.vt-fly`), so no scaled raster of the dot grid ever shows, and the real canvas draws the dots once it lands. The rest of the page cross-fades. Instant under reduced motion, without the API, or in a hidden tab.

### Theme readers and the display skin
- **Cards** (`DotWidget`): without a `theme` prop they take the site theme (`useTheme()` + `themeTokens()`), so the boards, the widget page and the ⌘K preview follow it. Exports (PNG, SVG, the card's actions) use the card's tokens at that moment: what the visitor sees. OG images (`scripts/site/postbuild.ts`) and goldens stay on `dark_signal`.
- **Polarity insets** (`src/site/theme/polarity.ts`): on a light page a card renders as a dark inset (`data-scheme="dark"` + the page's accent on `.dot-card`, dark tokens) when it is a photo or halftone (`group: 'photo'`), the live camera (`media: 'camera'`), a card that sets `inset: 'dark'` (light is its picture: the light board, lit materials such as the knob, window and candle, halftone squares such as `sq-quads` and `sq-lines`, the faces, `watch-moon`, `ev-charge`, `vision-camera`), or when the display skin is emissive (every skin but OLED: CRT, VFD and Nixie are dark glass). Every other card follows the page. On that dark glass VFD glows in the accent (`DotCanvas` passes `theme.dotActive` to the stage); Nixie's neon stays orange (skin physics).
- **Editor:** the asset thumbnails and dot icons are chrome and follow the site theme; the frames on the canvas keep their own theme (`dot480` / `deerflowMosaic`), which belongs to the artwork.
- **Theme parity:** `pnpm golden --theme-parity` samples all 177 presets in all 14 themes and maps every dot's colour back to its tone role through `paletteOf`: the `(x, y, r, opacity, role)` hashes must equal `dark_signal`'s, so a theme only recolours. It reads and writes nothing (the goldens in `goldens/<board>.json` stay `dark_signal`).
- **X-ray:** the guide lines are the scheme's `--tint` at a few alphas (`.xr-grid { color }`; light on dark, ink on paper); the HUD and tip use `panel`, `label`, `value`, `mute`, and the HUD's figures `red-text`.
- **The live number band** (footer) follows the skin like a card: under an emissive skin on a light page it is a small dark inset with the dark scheme's tones, not dark ink on dark glass.

## Known Gaps

- **Physical LED-panel calibration not yet measured** — the `led-panel` breakpoint's pitch-locking behavior is specified but not validated against real hardware bit-depth/gamma response.
- **Interaction tokens are specified, not yet measured** — `{interaction.*}` values (glow radius, spring half-lives, focus dash, hit pad) are design targets until tuned against real pointer/touch latency.
- **Square joins** connect through edges only: diagonal `conn: 8` bridges (quadrant code 5) are not built; rotation is limited to the two square states (0, π/4) and rotated or motif cells never join; SVG joins rely on a seam bleed, so an SVG export of a joined card overlaps neighbours by ≤ 0.5 px. `rotation` and `motif` don't travel in a spec yet (`presetToSpec` refuses them).
- **Rect cells** travel in a spec only as baked `raster` layers (`lattice: [kx, ky]`, `sizeAxis`); an IR, text or generator layer on a rect lattice is baked. Without `installSquares()` a rect cell draws as a plain dot of half side rx.
- **Superformula (N-fold decorative dot shapes)** deferred per the engineering plan — only the squircle exponent range is currently implemented.
- **Low-density halftone legibility** below ~32×32 grid cells is a known hard limit, not yet mitigated beyond the gamma-boost + pre-blur tweaks documented in the engineering plan.
- **Modal / dialog styling** not present in any captured reference board — no `dot-modal` component exists yet.
- **Full multi-language dot-font coverage** beyond the curated Latin set + system CJK font fallback (`cjkFallback.ts`, no web font is fetched) is unverified for right-to-left scripts.

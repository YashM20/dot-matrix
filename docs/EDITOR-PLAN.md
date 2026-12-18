# EDITOR-PLAN: one editor for MAKE

> **Status (2026-10-30):** E0 (the vertical slice, §8), E1 (tests + cleanup, §8.1), E2 (selection, §8.2), E3 (editing on
> canvas, §4.2, §8.3), E5 (share, §7.4, §8.4) and E6 (phone polish, §4.3, §8.5) are built. MAKE is one
> editor in `src/components/editor/`. The four old tabs (TUNE · COMPOSE · CODE · DRAW) are gone, and so are
> their screens. Their URLs still work and open the editor on the matching tool. What the editor still uses
> from the old code is listed in §7.3.
>
> **Since then (2026-11-06):** E5 and E6 shipped in 0.13 (PR #78), and the editor's imports were hardened in 0.16 (#143: links ask first, documents are validated, visitor programs run in a sandbox worker). MAKE is behind the `make` flag, off by default since #192, so visitors don't see it; `docs/DEPLOY.md` › Feature flags says how to turn it on in one browser. In 0.23 the layout fits the screen (#186), the first slice of E4 is in (§8.6, #18), and so are the E7 worker frames, zoom cache and WebGL frames (#19, done). Since then E4 gained bindings with sources and a phone pass of prototype mode (§8.7), then the timeline strip under the canvas (§8.8). The E4 extras are planned.
>
> **Why:** the owner's verdict on the four-tab MAKE: "changing layout/workspace and draw tabs isn't the proper
> way — make it a full Figma-like editor, not the current experience." It must also work natively on a phone.

## 1. Research, short

| Editor | What we take | What we leave |
|---|---|---|
| **Figma** (desktop) | A tool bar of a few modal tools: Move V, Frame F, Pen P, Text T, Hand H / hold Space. Pages and layers on the left (with Assets as a second tab), an infinite canvas, and a contextual right panel: Design / Prototype / Dev Mode. Frames are top-level containers. Clicking a child of a top-level frame selects the child. Enter goes into a frame, ⇧Enter back out. ⇧1 fits, ⇧2 zooms to the selection, ⇧0 is 100 %. Ctrl/⌘+wheel and pinch zoom, the wheel pans. Undo is one step per gesture. | Components and instances, constraints, auto layout: our cards are fields, not boxes (§9). |
| **Penpot** | The same frame / layer / inspector split, and the document as open data (SVG / JSON). The inspector has a code view of the selection. | — |
| **tldraw / Excalidraw** | Only a few tools, each with a single-letter key. A floating tool bar. One finger uses the tool and two fingers pan or zoom. The camera is a plain `{x, y, z}` with zoom about the pointer. Tools return to Select after one use. | Freehand vector strokes: our "pen" paints whole dots on a lattice. |
| **Framer** | Code as a first-class layer: the code panel sits beside the canvas and you share a link to it. | — |
| **Figma for iOS / Android**, iPad editors (Procreate, Linearity) | A full-screen canvas. A small top bar (back, title, undo / redo, share). A floating bottom tool bar. Panels are bottom sheets with detents (peek / half / full) and a drag handle. Every target is 44 px, nothing works only on hover, and pinch-zoom applies to the canvas only. Long-press menus on objects and the system share sheet (E6, §4.3). | Haptics (the snap cue is visual). |

**Synthesis:** a few modal tools, a canvas of frames, a selection-driven inspector. On a phone the same model
becomes a full-bleed canvas, a dock and sheets. Each old MAKE tab becomes a *tool* or a *panel* of the one
editor, not a separate place.

## 2. Wireframes

Desktop (1440×900), under the site bar:

```
┌ DOT/480 · EXPLORE  MAKE  ABOUT ··························· DISPLAY ▾ ┐
├──────────────────────────────────────────────────────────────────────┤
│ [▶V][✋H][#F][✎B][T T][</>C] │ [↶][↷] │     UNTITLED     │ ? │ − 69% + │ SHARE │ EXPORT │
├───────────────┬──────────────────────────────────────┬───────────────┤
│ LAYERS│ASSETS │ · · · · · · · · · · · · · · · · · ·  │ DESIGN ANIMATE CODE EXPORT
│ ▾ # level 03  │ · level 03 ·  afterlight ·  ripple · │ FRAME         │
│   REF #11 …●  │ ·┌────────┐ ┌────────┐ ┌────────┐ · │  NAME  X  Y   │
│   REF #10 …●  │ ·│ dots   │ │ dots   │ │ dots   │ · │  SIZE COLS ROWS
│ ▸ # afterlight│ ·│ (engine│ │        │ │        │ · │ DOTS          │
│ ▸ # ripple    │ ·└────────┘ └────────┘ └────────┘ · │  roundness ─○─│
│               │ · · · · (pasteboard: a dot field) · │  size, density│
│               │ · ┌──────┐◉ selection: 1px red 60% │ DATA (sliders)│
│               │ · │frame │  corner handles = dots   │ LAYERS · ARRANGE
│               │ · └──────┘◉                         │               │
└───────────────┴──────────────────────────────────────┴───────────────┘
```

Phone (390×844, touch), full screen over the site:

```
┌──────────────────────────────┐
│ ← UNTITLED    ↶ ↷  31% ⇪  +  │  top bar: leave, undo/redo, zoom menu, share, assets
│ · · · · · · · · · · · · · ·  │
│ ·  level 03                  │
│ · ┌──────────────┐ ·  ·  · · │  full-bleed canvas
│ · │  frame       │           │  1 finger: tool / pan empty canvas / tap selects
│ · └──────────────┘ ·  ·  · · │  2 fingers: pinch zoom + pan
│ · · · · · · · · · · · · · ·  │
│  ╭──────────────────────────╮│
│  │ ≡ │ ▶  #  ✎  T  </> │ ☰  ││  floating dock: layers │ tools │ inspector
│  ╰──────────────────────────╯│
└──────────────────────────────┘
        ┌──────── ═══ ────────┐   bottom sheet (drag handle; detents 36 / 60 / 90 %)
        │ DESIGN ANIMATE CODE EXPORT  × │  the selection is kept in view above it
        │ …the same inspector…          │
        └───────────────────────────────┘
```

Phone on its side (844×390, E6): the same top bar; the dock bottom-left and the selection bar bottom-right on one
row; the panels open as a side sheet at the right, under the top bar, with the selection kept in view beside it.

## 3. Document model

```ts
EditorDoc  { kind: 'dot480.editor', v: 4, name, frames: EditorFrame[] }          // src/components/editor/doc.ts
EditorFrame { id, x, y /* world px at 100 % */, theme: 'dot480' | 'deerflowMosaic', hidden?, source?, card: StudioCard,
              locked?, locks?: layerId[], groups?: LayerGroup[] }                   // v2 (E2)
LayerGroup { id, name, layers: layerId[] /* adjacent in the stack, top → bottom */ }
StudioCard  (src/components/studio/doc.ts): grid, style, layers, data, controls, bindings,
            states, machine, transitions, timeline, reference?, animated
MachineEdge { from /* a state or '*' */, to, on: 'press' | 'release' | 'after' | 'manual', after? /* ms */, mask, ease, ms }  // v3 (E4)
Binding    { key /* data key, or '@<layer id>.<param>' */, kind: 'slider' | 'source', min, max, step, source?, lfo? }  // v4 (E4)
Lfo        { shape: 'sine' | 'triangle' | 'saw' | 'square', rate /* Hz */, depth /* 0..1 */ }
StudioLayer = ir | text | sites | preset-layer | spec | paint (new)
PaintLayer  { kind: 'paint', lattice, cols, rows, cells /* base64 u8, one per lattice cell */ }
```

- **A frame is a Studio card.** The layered document from COMPOSE is the frame model unchanged. Its compile,
  playback, adapters (spec v1 / v0), validation and library all work as before, and every frame renders through
  `compileCard → sampleLayers → renderCanvas` (Field → Sampler → Renderer).
- **`paint` is the one new layer kind.** It holds DRAW's matrix as a layer: whole cells on the layer's lattice.
  A resized frame crops or pads the cells and never stretches them. While a stroke is in progress the field reads
  `PAINT_LIVE` (a module map), and the finished stroke becomes one undo step.
- **History** is the Studio's `commit / undo / redo`, now generic (`History<T>`), over the whole document.
  Typing and sliders coalesce by tag. Gestures (drag, resize, stroke) use `begin / live / end`, so each gesture
  is one undo step.
- **Groups and locks (v2)** live on the frame, not in the card: a card stays a flat stack of fields, so compile,
  export and the adapters never see them. A layer is in one group at most (no nesting). `tidyGroups` runs after
  every card edit: members stay adjacent at the place of the topmost one, ids of removed layers go, empty
  groups go.
- **Machines (v3, E4)** live in the card: `states` are named data presets (the first is where a prototype starts) and
  `machine` the edges between them. So Studio JSON, frame and document links and the sample worker carry them with
  no new field. v3 keeps an edge's `on` to the four triggers; `normMachine` (`editor/machine.ts`) turns a v2 edge's
  free word into one (an unknown word becomes `manual`), gives an `after` edge a wait and drops edges to missing
  states. `validateDoc` runs it on every frame, so links and clips, which carry no version, open the same way.
- **Bindings (v4, E4)** live in the card too (`bindings`, beside the sliders). A source binding drives its key each
  frame from LFO, CLOCK (seconds, minutes, hours of the local day), POINTER (x, y, pressed) or a fixture (the live
  board's weather and GitHub sample data), mapped onto MIN..MAX. The key is a data key or a layer parameter,
  `@<layer id>.<param>` (`studio/params.ts`): a sites layer's cx, cy, r, start, sweep and a text layer's col, row.
  Positions bind in whole cells. v3 kept an LFO without its wave; `normBindings` (`editor/bindings.ts`) gives it the
  v3 sine (rate .5, depth 1, so it draws as before), drops a wave on any other source and a binding of a layer the
  card no longer has. `validateDoc` runs it on every frame, like `normMachine`.
- **Persistence:** autosave to `localStorage['dot480.editor.v1']` (the slot keeps its name; it now holds v4).
  `migrateDoc` loads a v1 document (a file, the autosave) as v2: v1 frames have no groups or locks, so only
  the version changes. A newer version, or malformed groups / locks, are rejected with a reason. The first visit is seeded with level-03,
  afterlight and the ripple program, plus the last Studio card if there was one. DOWNLOAD JSON and OPEN FILE
  read and write documents. OPEN FILE also takes a Studio card or a card spec v1, and adds it as a frame.
  Ctrl+S saves the selected frame to the Studio library (ASSETS · SAVED).

## 4. Tools

| Tool | Key | Does |
|---|---|---|
| Move | V | Click selects the layer under the pointer (its lit dots, sampled alone). Empty frame area selects the frame. Drag moves the frame, or a text / sites layer in whole cells. Corner handles resize the frame in cells (text, sites and paint stay put). A mouse drag on empty canvas draws a marquee (touch: pans; see §4.1). |
| Hand | H, hold Space, middle button | Pan. |
| Frame | F | Drag out a new card (cells at 2.25 px, the TILE pitch). A click makes a 144² tile. |
| Draw | B (E = eraser, `[` `]` = size, I = eyedropper) | Paints into the selected or topmost paint layer. Makes one if needed (lattice 2 on TILE frames), or makes a drawing frame on empty canvas. Right-drag erases. INK sets the dot value; I (or Alt-click, or PICK) takes it from a painted dot. |
| Text | T | Click a frame: a text layer at that cell (5×7 on a 2× lattice), typed into on the canvas at once (§4.2). |
| Code | C | Click a frame: a Field IR layer, and the CODE tab opens. Empty canvas: a new code frame from the first example. |

Also: Enter / ⇧Enter (into the frame's layers / back up), Esc (back to Move, then up, then deselect),
Delete, Ctrl+D, Ctrl+] / [ (layer order), Ctrl+⇧H (hide), arrows (nudge, ⇧ ×10), ⇧1 / ⇧2 / ⇧0, Ctrl+± / wheel,
and `?` for the list (§4.1 has the E2 keys). The editor's keys are caught in the capture phase so they don't also trigger the board's
global keys (hold T = time machine). `X`, `` ` `` and ⌘K still reach the command layer.

### 4.1 Selecting many (E2)

- **The selection** is frames, or layers of one frame, never both (`Sel { frame, layer?, more? }`: the primary
  is what the inspector shows; `more` holds the rest at the same level). ⇧-click (LAYERS: ⇧ / ⌘ / Ctrl-click)
  adds or takes out. A layer of another frame turns the selection into frames.
- **Marquee:** a drag on empty canvas selects the frames it touches (not hidden, not locked); ⇧ adds.
  Ctrl/⌘-drag on a frame marquees its layers by their lit dots; Ctrl/⌘-click picks a layer even inside a
  group. Ctrl+A: every frame, or every layer of the frame whose layers are selected.
- **Many at once:** a drag on any selected frame moves them all; the dashed box around many frames has corner
  handles that resize them together about the opposite corner (whole cells, 8…512 a side; reference frames
  have no handles). Text / sites layers move together in whole cells. Arrows nudge all of them.
- **Alt-drag** moves a copy (made in place when the drag starts); Ctrl+D duplicates beside the selection.
- **Smart guides:** a dragged frame (or group of frames) snaps its edges and centre to the other frames' and
  to equal spacing between two neighbours, within 6 screen px; the guides and the gaps to the nearest
  neighbours show while dragging. Ctrl/⌘ held: no snapping. ⇧: 1 px steps.
- **Align / distribute** (DESIGN with many selected, or Alt+A / D / W / S / H / V, Alt+⇧H / V): frames by
  their boxes, layers by their lit dots in whole cells (one layer aligns to its frame). Distribute needs 3.
- **Groups** (Ctrl+G / Ctrl+⇧G) are layers of one frame. A click on a member selects the group; a second
  click drills in to the layer. Enter goes in, ⇧Enter / Esc go up (layer → group → frame). LAYERS shows a
  group row (fold it, rename it, hide or lock all of it) with its layers under it. Ctrl+] / [ move a group
  as one unit.
- **Lock** (Ctrl+⇧L, the ◆ in a LAYERS row, LOCK in DESIGN): a locked frame lets clicks, marquees and Ctrl+A
  through and is not dragged or resized; a locked layer is not hit. LAYERS (and the frame's label) still
  select it.
- **Copy / cut / paste** (Ctrl+C / X / V): the clip (`dot480.clip`, JSON) goes to memory, to
  `localStorage['dot480.editor.clip']` (any tab of this browser, a later visit) and to the system clipboard
  as text (the copy event, else `navigator.clipboard` when the page may). A paste takes a dot480 clip from
  the system clipboard first, else this browser's last copy. Frames paste where they were, stepped 24 px
  down-right until none sits exactly on a frame (a cut pastes back in place). Layers paste on top of the
  selected frame (else the frame they came from, else a new frame like it), text / sites stepped 2 cells the
  same way; their groups come with them. Every id is new.
- **One undo step** per command (duplicate, delete, paste, cut, group, ungroup, lock, align, distribute) and
  per gesture (a group move, an Alt-drag with its copies, a group resize). A run of nudges coalesces.
- **Phone:** a selection bar above the dock: SELECT · ALL · DUP · GROUP (UNGRP) · COPY · PASTE · DEL. SELECT is
  a mode rather than a long press, so it never competes with a pan (UX-PLAN §10, *scroll first*): while it
  is on, a tap adds to the selection or takes out, a one-finger drag on empty canvas draws a marquee, and
  two fingers still pan and zoom; LAYERS rows add too. Off, one finger pans as before. (The E6 long press,
  §4.3, opens a menu for what is under a still finger; it selects nothing more and never starts a pan.)

### 4.2 Editing on canvas (E3)

- **Handles of a layer.** One selected sites layer shows its own handles: a ring has a radius handle on the ring
  and a sweep handle where its arc ends (red); an arc (not a full ring) also a start handle on its first dot (#33);
  a disc a radius handle; a line one at each end. Radii and ends land on whole cells (1…512). The sweep snaps to
  the ring's own site step (`2π / n`, `n` = `dotRing`'s count), so an arc always ends on a dot of its full-ring
  track, from one step to the full ring. The start moves in the same whole steps while the arc's end stays put
  (one step at the least; all the way round makes the full ring). START ° / SWEEP ° are also in DESIGN. A ring or
  disc also has a centre handle (hollow, #33): it moves the centre alone in whole cells, and the radius, start and
  sweep stay. The layer drag still moves the whole layer.
- **Handles of a spec generator or raster (#33).** A generator's params get handles on its own lattice grid, in whole
  layer cells: a rect or box has four corners (the opposite corner stays, ≥ 1×1), a rule a handle on its last dot
  (its length, ≥ 1), a disc or ring a centre and a radius (a ring's halfway along its sweep), a line one per point,
  an icon or CJK text a bottom-right corner for its size. dot, sprite, bars and cbars have none: the layer drag moves
  them. A raster shows its window as a box with four corners: a drag crops or widens the window in whole cells of the
  raster's own grid, and the asset (and its tone indices) is re-cut to it. Samples it keeps stay bit for bit, cells
  new to the window read 0, as they did outside it. The JSON follows. Handles have no keyboard nudge (none do; the
  arrows move the layer).
- **Spec layers have a place.** A card spec v1 layer with a place of its own moves in whole card cells (drag,
  arrows, align): sites move their points, text its anchor (on a lattice: its origin), a generator or an IR
  field placed into `bounds` its origin. A full-card field and a raster don't move. A spec IR field's selection
  box is its declared bounds (its whole lattice grid when it has none), with four corners that resize the bounds
  in whole layer cells (≥ 1×1; the opposite corner stays). DESIGN · PLACE has COL ROW W H, the origin and WHOLE
  CARD (drop the bounds); the JSON follows every change made elsewhere. Resizing the frame still leaves spec
  layers to the card (only text, sites and paint keep their place on screen).
- **Text in place.** A double-click on a text layer (with the word under the pointer selected, #33), Enter on the
  selected one (all of it selected), or (touch) a tap on the selected one types into it on the canvas; so does the
  Text tool. A text layer or a spec text with literal `text`
  qualifies (a bound number does not). One input, always mounted and invisible, takes the keys (a tap focuses it
  in its own handler, so a phone opens its keyboard); the letters are the frame's own dots, redrawn through
  `textAt` / `T.big` as you type, upper case, ≤ 64. The caret and the selected range are drawn over the frame in
  the middle of a glyph gap (never across a glyph); a press in the text moves the caret, a double-click in it
  selects a word. In a text layer Enter adds a line (#33): each line is set by `textAt` / `T.big` like a one-line
  layer, aligned on its own, and the lines sit whole card rows apart (the glyph height and 3 font rows: 10 rows for
  5×7, `src/components/studio/textLines.ts`); a spec text stays one line. Ctrl/⌘+Enter (Enter in a spec text),
  DONE, a press elsewhere or a blur commit the session as **one undo step**; Esc cancels it. A text typed empty is removed; a
  text the Text tool just made and left empty leaves no layer and no undo step. On a phone the text being typed
  pans into the top third, above the keyboard. Locked layers and frames are not typed into.
- **The quick bar** floats over the one selected layer (above it, below when there is no room, inside the canvas;
  on a phone above the selection bar, 44 px targets). It holds the kind, TONE (a tap steps through the tones, ⇧
  back; spec and reference layers also have OWN), LATTICE − / + on the ladder for code, text and spec IR / text /
  generator layers (a spec text anchor or IR bounds are rescaled so the layer keeps its place on the card),
  SIZE − / + for sites (`SITE_SIZES`), EDIT / DONE for text, and INK − / + with PICK for paint. Each toggle is one
  undo step. Its buttons never take focus, so DONE works while typing. No bar on locked layers and frames.
- **The eyedropper** (I, PICK in the quick bar and in DESIGN · BRUSH, Alt-click while drawing): the next press
  takes the ink of the painted cell under it (the selected paint layer first, else the topmost one lit there) and
  rounds it onto the INK ladder (.2 … 1); an empty cell leaves the ink as it was. It never paints and is not a
  document edit. Esc stops it.

### 4.3 Phone polish (E6)

- **The long-press menu.** A finger held still (500 ms, within the 8 px press slop) on a frame or a layer with
  Move selects it (kept when it is already in the selection, so a long press on a selection of many acts on all
  of it) and opens a menu: DUPLICATE, FORWARD, BACKWARD, TO FRONT, TO BACK, DELETE. Each runs the command the keys
  and the selection bar use (`actions.ts`), one undo step; an item that would change nothing is off. Frames
  order on the canvas (the last draws on top), layers in their frame (a group moves as one unit). One layer
  brings its quick bar into the menu (§4.2, the same component). The menu opens above the finger (below when
  there is no room), never under it, and takes taps only after that finger lifts. A tap elsewhere only closes
  it; so do a new selection, undo / redo, another tool, a sheet and Esc. A moving finger or a second finger
  cancels the long press. Ctrl+] / [ now order frames as well.
- **The snap cue.** When a drag reaches a smart guide, the pasteboard's dots along it light up in the accent
  and fade over 420 ms (reduced motion: they hold, then go). It is a layer of the pasteboard's own field
  (Field → Sampler → Canvas renderer, `active` tone = the theme's accent), not a drawn line; guides the frame
  already sat on when the drag began do not fire it. Desktop drags get it too.
- **Sheet detents remembered.** The bottom sheet opens at the detent it was last left at for that panel
  (LAYERS, ASSETS and each inspector tab), this session and across reloads
  (`localStorage['dot480.editor.sheet']`); a tab switched to inside an open sheet takes its remembered detent
  if it has one. Until then: 60 %, CODE 90 %.
- **A phone on its side** (`(max-height: 500px) and (max-width: 960px)`, landscape): the phone layout, with the
  dock and the selection bar on one bottom row and the panels as a side sheet at the right (≤ 400 px, under the
  top bar, no detents); the selection is kept in view left of it.
- **The keyboard.** While an on-screen keyboard covers the bottom of the screen (`visualViewport` is ≥ 120 px
  shorter than the layout viewport), the editor fills only the part it leaves: the sheet sits on the keyboard,
  the canvas shrinks above it, the text typed in place moves back into the top third, and a field with focus
  in the sheet scrolls into view.
- **The share sheet.** SHARE on a phone hands the link (§7.4) to `navigator.share` when the browser has one
  that takes it (`canShare`). Refused (the tap's activation ran out, not allowed): the clipboard, else EXPORT ·
  LINK as before. Cancelled: nothing is said (no error). A share sheet that never answers does not block the
  next SHARE, which copies instead. EXPORT · LINK adds SHARE… for the last link on such phones.

## 5. Panels

- **LAYERS:** frames (top of the canvas first), each with its layers top to bottom. Each row has an eye, a kind
  badge and an `ERR` flag. Double-click or F2 renames a row. To reorder, drag the grip (pointer events, so
  touch works too) or press Alt+↑/↓.
- **ASSETS:** search; START (blank tile / wide / legacy card, a drawing, a photo dithered into a paint layer);
  CODE (the eight examples); SAVED (the Studio library); then every board, folded except the first.
  Thumbnails are sampled once by the engine, when they scroll into view. Clicking an asset adds a new frame,
  selects it and brings it into view.
- **DESIGN:**
  - Nothing selected: the document (name, fit, shortcuts, file).
  - A frame: name / position / size, DOTS (roundness as the squircle exponent, size, density; jitter and
    quantize under *More*), theme, ANIMATED, DATA sliders (the card's bindings), its layers, and ARRANGE.
    A reference frame (a preset) offers MAKE EDITABLE, which re-imports it through card spec v1.
  - A layer: name / tone / blend / lattice / visible, then fields for its kind: text, sites, paint (brush, ink,
    invert, clear, TRACE A PICTURE) or spec JSON.
- **ANIMATE:** PROTOTYPE (E4, §8.6), the selected frame's timeline (play, scrub, length), the enter / change / exit tracks (mask,
  ease, ms, each drawn as small dot cards), states (preview one, add, rename, START HERE, edit its data), MACHINE
  (its edges: from, to, trigger, wait, mask, ease, ms) and BINDINGS (E4, §8.7: what each drives, its source, an
  LFO's shape, rate and depth, MIN and MAX). While this tab is
  open, that frame previews the timeline at *t*, and on desktop the timeline strip shows under the canvas (§8.8). Everywhere else frames run live.
- **CODE:**
  - A code layer: the Field IR editor (line:col errors; the last good program keeps drawing), START FROM AN
    EXAMPLE, the share link (`?make=code&p=…`, COPY LINK, its length and codec), and `data.*` sliders.
  - A frame: its code layers, + CODE LAYER, the frame as card spec v1 (read-only), a little like Dev Mode, and
    its LINK LINEAGE (E5, §7.4).
  - Both, and nothing selected: REMIX, the remix graph (E5): the examples and the programs this browser shared or
    opened, in dots, each under the program it came from; a click on a node opens it.
- **EXPORT** (the selected frame): PNG / SVG / HTML at the current *t*; a clip of the timeline
  (APNG / GIF / WebM / MP4, fps, scale, cancel); plotter SVG, Studio JSON, card spec v1, spec v0. E5 adds LINK
  (a frame, the selected frames or the document as a link, §7.4; with nothing selected EXPORT shows only this),
  and two folds that load only when opened: DEVICES (the frame through `toDevice` on every device profile;
  EXPORT ALL DEVICES writes a PNG per profile at its own resolution and the plotter's pen plan) and QUALITY (the
  scorecard: gates G1–G3, G5 and the metrics, as `pnpm fidelity`; and the bar sheet, as `pnpm snap --bar`).

## 6. How each old tab maps in

| Old tab | Now | Entry (`mode`) |
|---|---|---|
| TUNE: preset gallery, preview, style controls, data, photo, exports | ASSETS (presets per board, search) → a frame. DESIGN for a frame (roundness / size / density / jitter / quantize / theme / animated / DATA). Photo → ASSETS · Photo (a dithered paint layer, unquantized like every photo). EXPORT. | left = ASSETS, right = DESIGN, Move |
| COMPOSE: layered card, layers, inspector, timeline, states, export | Each frame *is* a Studio card. LAYERS, DESIGN for the layer, ANIMATE, EXPORT. X-ray "Open in compose" adds the card as a frame. | left = LAYERS, right = DESIGN |
| CODE: Field IR editor, share links, examples, data sliders | The Code tool and the CODE tab. A shared link (`?make=code&p=…`) imports as a frame. A reload re-selects that frame instead of adding a copy (frames remember `program:<hash>`). Bad links show a banner, and an invalid program shows its error and is not run. | Code tab open (the inspector sheet on a phone) |
| DRAW: paint dots, eraser, brush size, undo, trace, JSON | The Draw tool on a paint layer (brush, ink, eraser, `[` `]`, undo per stroke). Trace → the paint layer's TRACE A PICTURE. Export → EXPORT. | Draw tool; selects a paint layer if there is one |

## 7. URLs and links

### 7.1 Scheme
- MAKE is `?make` (canonical) and opens the editor as it was left.
- `?make=compose|code|draw` open it on that tool or panel. `?make=tune` is now written as plain `?make`.
- `?make=code&p=<program>` imports the program as a frame and selects its code layer.
- Every old link still resolves through `TAB_ALIASES` (`src/site/views.ts`), checked by `scripts/verify.ts`
  (ux:*):
  - `?tab=workspace|studio|dots|draw`, any case;
  - `?tab=dots&p=…` and a bare `?p=…`;
  - `/<board>/?tab=studio`.

- `?make&d=<link>` (E5) opens a frame or document link (§7.4) on any tool; `urlForView` drops `d` when leaving MAKE.

### 7.2 Hand-offs
- The command layer's *Open in compose* / x-ray card action calls `useEditor.insertPreset(id)` (lazy import)
  and then opens MAKE · COMPOSE.
- *Remix* still pushes `?make=code&p=…`, which the editor imports.

### 7.3 Old code
The old screens were deleted in E1: `studio/` (`Studio`, `StudioCanvas`, `Inspector`, `LayerList`,
`Machine`, `SidePanel`, `Timeline`, its store and the scorecard sheet), `draw/` with `hooks/useDrawBoard`, and
the playground panels. What stays, because the editor (or the site) uses it:
- `studio/doc.ts` (the frame model: card document, compile, `paint` layers, history, library),
  `studio/adapter.ts` (card spec v1 / v0) and `studio/playback.ts` (timeline, states). Every frame and every
  CODE layer compiles through `compileCard` in `studio/doc.ts`; the editor has no compile entry of its own;
- `dwitter/`: `CodeEditor`, `EXAMPLES`, `program.ts` and `gallery.ts` (with `scripts/dots.ts`, `scripts/c10.ts`);
- (`playground/store.ts`, whose only use was the boards' `theme`, went in T4b: the site theme is `src/site/theme/`);
- `lib/share`, `dotifyUpload`, and the export module (`recordClip`, `plotterSVG`, `stillPNG`).

`dwitter/DotsRepl.tsx` (the old CODE screen) and `dwitter/RemixGraph.tsx` were deleted in the round-2 cleanup
(nothing imported them). E5 restored the remix graph as `editor/Lineage.tsx` (its helpers `graphLayers`, `layoutGraph`,
`nodeAt` live in `dwitter/gallery.ts`) and the scorecard sheet as `editor/quality.ts`. The Studio's machine panel (E4)
can be recovered from git at `c619dae`.

### 7.4 Frame and document links (E5)
- **SHARE** (top bar, both layouts): a selected code layer on a share grid → its program link (`?make=code&p=`);
  selected frames → a frame link (one) or a link of them; nothing selected → the whole document. Copied when the
  page may, else EXPORT · LINK opens with the link in a field to copy by hand. EXPORT · LINK has FRAME LINK /
  LINK n FRAMES and DOCUMENT LINK.
- **Format** (`src/components/editor/link.ts`): `{ v: 1, k: 'f' | 'd', n: name, f: frames, p?: parent }`, packed by the
  CODE link's codec (`packJSON` / `unpackJSON` in `lib/share`: deflate-raw + base64url, `b…` plain when shorter).
  Frames go without ids and `source`, placed from the top-left of their block. Decoding checks them as a document
  (`validateDoc`) and evaluates nothing.
- **Cap:** 12,000 characters packed (under the host's 14 kB URL limit with the origin and path) and 1 MB inflated.
  Past it, the reason (its length) and DOWNLOAD JSON.
- **Opening:** the frames come in as one block in a free spot, one undo step, selected and in view. Each gets
  `source: 'link:<id>'` (the id: FNV-1a over the frames, kind and name, keys sorted), so a reload, Back or the
  same link again re-selects them instead of adding copies; shared again unchanged they make the same link. A bad
  link shows the banner and adds nothing.
- **Open as a new document (#31):** a document link's prompt offers ADD FRAMES (focused, the default: the above),
  OPEN AS NEW DOCUMENT and DISMISS. OPEN AS NEW DOCUMENT replaces the canvas with the link's frames (named after the
  link, the same `source`), one undo step, held from the autosave until they draw like a document from a file. The
  canvas it replaced is kept in `localStorage['dot480.editor.before-link']` (one slot, the newest; `.id` names the
  link), so DESIGN · FILE · BRING BACK MY CANVAS restores it after a reload too, while the canvas still holds that
  link's frames. The copy stays until the next replacement overwrites it (a reload before the restored canvas
  autosaves loses nothing), and a canvas that would not open again (`validateDoc`: say, past `MAX_FRAMES`) is not
  kept: the note then promises only undo. Add stays the default because SHARE and EXPORT · LINK already tell the sender that opening adds
  frames, a document link can hold only some frames (LINK n FRAMES), and it never hides the visitor's own work.
- **Lineage:** frames a link opened and then changed make a link whose `p` is that link's id. This browser keeps
  the links it made or opened (`localStorage['dot480.editor.links']`, the newest 40), and CODE · LINK LINEAGE draws
  the link's family as a graph (#31: `linkGraph`, the remix graph's layout and drawing through `treeLayers`; a frame
  link is one frame, a document link its tiles, an id never seen here a dotted outline) with the chain listed under it,
  and every node of the graph listed with its parent. A cycle of parents (valid on the wire) loses its back edge in
  `layoutGraph`. Checks: `scripts/editor/links.ts` (`pnpm verify` group `editor-links`). Programs work the same way through `parent` (`shareable` reads the frame's `program:<hash>`), and
  every program link made or opened goes into the remix gallery (`dot480.dots.gallery`) that CODE · REMIX draws.

## 8. What E0 built (this branch)

`src/components/editor/`:
- `doc.ts`: the model, edits, paint, hit tests, share, validation and storage.
- `store.ts`: zustand; history, gestures, camera, panels.
- `render.ts`: frame and pasteboard drawing.
- `Canvas.tsx`: pan / zoom / pinch, tools, selection, handles, the rAF loop.
- `Panels.tsx`: LAYERS and ASSETS.
- `Inspector.tsx`: DESIGN / ANIMATE / CODE / EXPORT.
- `exporters.ts`, `ui.tsx` (dot-drawn tool icons, fields) and `editor.css`.

Also:
- `paint` layers and the generic history in `studio/doc.ts`;
- the MAKE section of `App.tsx`;
- `MODE_LINES` / canonical `?make` in `views.ts`;
- the command layer hand-off.

**Render rules held:** every frame, thumbnail, tool icon, ease curve and even the pasteboard grid is a field
sampled by the engine and drawn by the Canvas renderer. Frames use Canvas because they are > 2,000 dots and
animate (DESIGN.md). The rAF loop only redraws frames that changed, animate (≤ 30 fps) or are being
previewed. It skips frames that are off screen and carries over to the next tick after ~24 ms of work.
Resolution follows zoom in power-of-two steps, so panning and pinching are pure CSS transforms.

**Phone audit fixes:** these come from the audit of the old MAKE modes, and are checked in E0:
- every editor target on a phone is ≥ 44 px, and no editor text is under 10 px;
- fields are 16 px at `(pointer: coarse)`, so iOS does not zoom on focus;
- the full-screen editor uses `dvh` (with a `vh` fallback) and an absolutely filled canvas, so it does not
  jump with the iOS toolbar;
- ASSETS shows names at once, and thumbnails draw only when they scroll into view, from a queue at ≤ 6 ms
  per frame (boards stay folded except the first);
- the editor chunk has its own loading fallback.

**Accent:** red appears on the active tool, the selection ({colors.hairlineActive}), resize handles, RECORD,
DELETE and errors. Hover is grey.

### 8.1 What E1 added

- `src/components/editor/input.ts`: the input logic without React, moved out of `Canvas.tsx`, `Editor.tsx`
  and `store.ts` unchanged: tool keys (`KEY_TOOL`), where each old mode lands (`MODE_ENTRY`, `paintTarget`,
  `codeTarget`), camera maths (`zoomCam`, `pinchCam`, `fitCam`) and gesture geometry (`resizeByHandle`,
  `dragFramePos`, `dragCells`, `draftFrame`).
- `scripts/editor.ts` (Node, in `pnpm verify`): doc edits, paint encode, resize anchoring from every corner,
  hit tests, camera, gestures, tool keys and mode entries for every old link, history (gestures, tag
  coalescing, cancel, the 100-step cap) and storage.
- `scripts/editor-browser.ts` replaces `studio-browser.ts` and `dots-browser.ts`. It runs on desktop
  (1440×900) and on a touch phone (390×844), and serves `dist/` itself. The phone pass checks taps, pans,
  moves, pinch, the dock tools, touch resize, sheets at every detent (the top bar and the sheet's tabs stay
  uncovered, the selection stays in view), and the site tab bar coming back on leave. It shares its CDP
  harness (`scripts/lib/cdp.ts`).
- The old screens are deleted (§7.3).

### 8.2 What E2 added

- `select.ts` (React-free): the selection set (`selFrames`, `selLayers`, `toggleSel`, `validSel`,
  `selectAll`), group selections (`selGroup`, `clickLayer`), the marquee (`marqueeFrames`, `marqueeLayers`),
  the selection's box and `resizeGroup`, `alignDeltas` / `distributeDeltas` with `arrangeFrames` /
  `arrangeLayers`, and `snapBox` (guides and gaps).
- `clip.ts`: the clip (`clipOf`, `clipToJSON` / `clipFromJSON`, checked like a document, `asClip`) and
  `pasteClip` (new ids, paste offsets, the frame limit).
- `actions.ts`: the commands the keys, the inspector and the phone bar share, one `edit` each.
- `doc.ts`: v2 (`groups`, `locks`, `locked`), `migrateDoc`, `tidyGroups`, `unitsOf`, `groupLayers` /
  `ungroup`, `lockFrames` / `lockLayers`, `copyFrames` / `copyLayers` / `duplicateFrames`, `shiftLayers`,
  `removeFrames` / `removeLayers`, `cloneFrame` (groups and locks follow the new layer ids).
- `Canvas.tsx`: marquee, ⇧-click, group move / resize, Alt-drag, guides and gaps, locks. `Panels.tsx`:
  group rows, ⇧-click rows, lock buttons. `Inspector.tsx`: the SELECTION / GROUP panel (align, distribute,
  group, duplicate, copy, paste, lock, delete). `Editor.tsx`: the keys, the copy / cut / paste events and
  the phone's selection bar.
- Tests: `scripts/editor.ts` grew from 56 to 94 checks; `scripts/editor-browser.ts` has an E2 pass on desktop
  and on the phone.

Not in E2 (left for later): nested groups; dragging a layer out of a group in LAYERS (it stays in its group;
ungroup first); a layer marquee on touch; pasting plain text or images from the system clipboard.

### 8.3 What E3 added

- `direct.ts` (React-free): `siteHandles` / `dragSiteHandle`, `ringCount`; `hasBounds`, `specBounds`, `specBox`,
  `resizeSpecBounds`, `layerBox`; `editableText`, `textOf`, `withText`, `textGeo` (carets in glyph gaps) and
  `caretAt`; `tonesFor`, `stepTone`, `latticeOf`, `nextRung`, `stepLattice`, `stepSize`; `inkAt`, `inkStep`.
- `typing.ts`: the typing session (`startTyping`, `typeText`, `placeCaret`, `commitTyping`, `cancelTyping`) over
  the store's gesture (`begin` / `live` / `end`), so one session is one undo step.
- `OnCanvas.tsx`: the quick bar and the in-place input with its caret. `doc.ts`: `nudgeSpec`; `movable` and
  `nudgeLayer` cover placed spec layers. `store.ts`: `picking`, `typing`.
- `Canvas.tsx`: the site and bounds handles, double-click and tap-to-type, the caret press, the eyedropper, and a
  touch `pointerdown` that cancels its compatibility mouse events (they would blur the text being typed).
  `Editor.tsx`: Enter types, I picks, Esc stops a pick; the shortcut list. `Inspector.tsx`: START ° / SWEEP °,
  PICK INK, the spec PLACE fields, the spec JSON kept in step.
- Tests: `scripts/editor.ts` adds `editorE3Checks` (30 checks, in `pnpm verify`); `scripts/editor-browser.ts` has
  an E3 pass on desktop and on the phone, and its Text tool checks now type on the canvas.

### 8.4 What E5 added

- `link.ts` (React-free): the frame / document link (`linkPayload`, `encodeLink` / `decodeLink`, `linkId`, `linkUrl`,
  `openLinkIn`, `linkedFrames`) and the lineage registry (`recordLink`, `loadLinks`, `lineage`). `lib/share`: the codec as
  `packJSON` / `unpackJSON` (program links use it, their format unchanged), `hashText`, `isHash`. `store.ts`: `openLink`,
  `link` (the last one made). `actions.ts`: `shareSel`, `framesLink`, `programLink`, `knownParent`, `copyText`. `doc.ts`:
  `shareable` gives a parent.
- `Lineage.tsx`: REMIX (the old `RemixGraph`, restored from `f9bafb2`: the graph in dots, a click opens a program, your
  programs listed with their parents, CLEAR MY PROGRAMS) and LINK LINEAGE.
- `devices.ts` (React-free): `deviceFrames` (every `DEVICES` profile through `toDevice`; previews show the TRMNL at ¼),
  `devicePixels`, `exportScale`, `plotterPlan`. `quality.ts`: the old `studio/sheet.ts` (`c619dae`): `drawBarSheet`,
  `scoreCard`. `Review.tsx`: the DEVICES and QUALITY folds, one lazy chunk fetched when a fold opens (`WhenOpen` in
  `Inspector.tsx`).
- `Editor.tsx`: `?make&d=` opens once per page load (the frames' `source` dedupes reloads and Back); SHARE as in §7.4.
  `views.ts`: `d` belongs to MAKE.
- Tests: `scripts/editor.ts` adds `editorE5Checks` (21 checks, async, in `pnpm verify`); `scripts/editor-browser.ts` has an
  E5 pass on desktop (a link made, opened once, reload, Back, lineage, the document link, every device exported,
  quality, the cap, a corrupt link, the remix graph) and on the phone (SHARE, open, reload, Back, EXPORT · LINK /
  DEVICES / QUALITY in the sheet). The phone's SHARE check now expects a frame link.
- Two traps found on the way: the site builds with the React Compiler, which memoizes a `useMemo` by what its
  callback reads, so a storage read keyed only by a `version` in the deps array never refreshes (the stamp must
  be an argument: `galleryAt(version)`); and `navigator.clipboard.writeText` can stay pending (an unfocused page,
  an unanswered prompt), so `copyText` gives up after 1.5 s and nothing waits on it.

Not in E5 (left for later): `navigator.share` (E6); a short-link service (links stay self-contained, so a big
document is a file, not a link). Frame lineage as a graph and a document link that replaces the canvas came in #31
(§7.4).

### 8.5 What E6 added

- `phone.ts` (React-free): `PHONE_QUERY` / `LANDSCAPE_QUERY` and `layoutFor`, `isPhone`; `DETENTS`, `panelOf`,
  `detentFor` / `rememberedDetent` / `rememberDetent` / `loadDetents` (session map + localStorage); `keyboardBox`;
  `snappedGuides`, `CUE_MS`; `LONG_PRESS_MS`; `canShareLink` / `shareLink` (share → clipboard → manual).
  `doc.ts`: `Order`, `orderFrames`, `orderLayers`. `actions.ts`: `orderDoc`, `orderSel(how)`, `menuItems`,
  `runMenu`, `selTitle`. `render.ts`: `pasteDots` (the pasteboard with the snap cue). `store.ts`: `menu`;
  `revealAbove(cover, right)`.
- `OnCanvas.tsx`: `LongPressMenu`; `QuickBar` gets `inline` and `landscape`. `Canvas.tsx`: the long-press timer,
  the snap cue (`window.__editor.cues` / `cueLit` for the probes). `Editor.tsx`: the layout (portrait /
  landscape), `useKeyboard`, the side sheet and detent memory in `Sheet`, SHARE through `shareLink`.
  `typing.ts`: `keepTypingInView`. `Inspector.tsx`: SHARE… in EXPORT · LINK. `editor.css`: the E6 block.
  `scripts/site/shots.ts`: `--sizes 844` (a phone on its side, only on request).
- Tests: `scripts/editor.ts` adds `editorE6Checks` (23 checks, async, in `pnpm verify`). `scripts/editor-browser.ts`
  adds a phone E6 pass and a landscape pass (`--only` now takes a list: `desktop,phone,landscape`). CDP has no
  on-screen keyboard and headless Chrome's share sheet is not scriptable, so the probe installs stubs before each
  page load: `navigator.share` follows `window.__shareMode` (unset = no share sheet, so the older checks copy as
  before) and `visualViewport` reports `window.__kb` px less height, raised by `__setKb(px)`.
- Gotchas: the sampler keeps the strongest layer per dot, so a fading cue on top of the pasteboard's .8 base
  vanished below .8: the base (and the hover glow) step aside on cued dots. A long press must not leave its lift
  on the menu: the tap that ends it can land on an item placed under the finger, so the menu never opens under
  it and stays `pointer-events: none` until 60 ms after the lift. Under load (2 cores, a build next door) a drag's
  first moves reached the page after the 500 ms timer and the drag became a long press: the timer now decides
  on the next animation frame, after the queued input, so a finger that moved never opens the menu. The sheet became `position: absolute` inside
  the fixed root, so it follows the root when a keyboard shrinks it. `navigator.share` needs the tap's
  activation: SHARE awaits only the link codec (milliseconds) before it, and a refusal falls back to the copy.
  A remembered inspector detent leaks between probe passes in one profile: a pass that checks detents clears
  `dot480.editor.sheet` and reloads first.

Not in E6 (left for later): long press in the LAYERS sheet rows (the menu is on the canvas), a long press on
empty canvas (paste / select all there), detents for the side sheet (it is one width), haptics.

Not in E3 (left for later): a start handle for arcs (START ° is in DESIGN), dragging the centre of a ring apart
from the layer (the layer drag does it), handles for generator params and raster windows, word selection on a
double-click (it selects all), and text typed in place across several lines (the 5×7 text is one line).

#33 added three of them: a double-click selects a word (`wordAt`, `charAt`), text of several lines (`textLines.ts`;
`textGeo` has a `lines` entry per line, `caretAt` takes the row; the in-place input and DESIGN · TEXT are
textareas, the field one row per line), and the arc
start handle (`dragSiteHandle(…, 'start')`). Checks: `scripts/editor/text.ts` (`pnpm verify` group `editor-text`).
Then the last two: a centre handle for rings and discs (`dragSiteHandle(…, 'c')`), and `specHandles.ts`
(`generatorHandles` / `dragGeneratorHandle`, `rasterHandles` / `windowBox` / `dragRasterHandle` / `recutRaster`) with
a `spec` gesture in `gestures.ts`. Checks: `scripts/editor/handles.ts` (`pnpm verify` group `editor-handles`) and the
desktop and phone E3 passes. Left for later: handles for sprite, bars and cbars, and a sweep handle for the ring
generator.

### 8.6 What E4 slice 1 added (#18)

- **MACHINE in ANIMATE** (`Animate.tsx`, the old Studio machine panel recovered from `c619dae` as rows instead of an
  SVG graph): one block per edge with FROM (a state or ANY), TO, WHEN (press, release, after, manual), AFTER MS for
  after edges, MASK, EASE and MS; + EDGE starts with the change track's motion. STATES gained a name field (its edges
  follow a rename) and START HERE. Every edit is one undo step.
- **The model** (`machine.ts`, no React): the v3 rules and `normMachine` (§3), pure edits, and a run per frame
  (`startRun`, `trigger`, `tick`, `take`). A press or release takes the first edge of the frame's state with that
  trigger, then the first from ANY. An after edge fires once the frame has waited `after` ms in its state, counted
  from the end of the transition into it. Reduced motion shows each change at once.
- **Prototype mode** (`proto.ts`): PROTOTYPE in ANIMATE turns it on, STOP or Esc off. Frames with edges start in
  their first state, the tool becomes the hand, and a press on a frame fires `press` (its release fires `release`,
  wherever the pointer ends). A frame between two states draws `firingFrame`: the edge's mask between the two
  states' dots, through the engine. The canvas shows a bar with STOP; the selection overlay steps aside. With a
  frame selected, ANIMATE has a PRESS button that Space and Enter hold too. Nothing is edited: STOP gives back the
  tool and what each frame previewed. Only the canvas draws a transition; exports never do.
- **Checks:** `scripts/editor/animate.ts` (`pnpm verify` group `editor-animate`).

Not in slice 1 (left for later): bindings with sources (done, §8.7), the multi-track timeline strip under the canvas,
a state graph drawn in dots, hover and leave triggers, and a phone browser pass of prototype mode (done, §8.7). In a document of 8 frames or more, a frame not selected draws its transition on the main thread
(the sample worker has no runs) and goes back to the worker once it lands.

### 8.7 What E4 bindings and the phone pass added (#18)

- **Bindings with sources** (document v4, §3): BINDINGS in ANIMATE (`BindingsPanel.tsx`) lists the selected frame's
  source bindings, one block each like a MACHINE edge: DRIVES (a data key, or a layer's position, radius or angle),
  SOURCE, the LFO's SHAPE, RATE HZ and DEPTH, then MIN and MAX. + BINDING takes the first free target on an LFO
  (a slider binding of that key becomes the source binding, its range kept); a new target takes a range that fits
  it (a position spans the grid, an angle a turn). Every edit is one undo step. The spec says nothing about the UI
  beyond the sources, so the panel copies the MACHINE rows.
- **The model** (`bindings.ts`, `studio/params.ts`, `studio/playback.ts`, no React): `bindingsAt(card, t, now,
  pointer)` gives a frame's bound values; the canvas (`frameDots`), the sample worker (`specDots`, the request now
  carries the page's clock) and WebGL frames all call it, so a bound frame draws the same on every path. A bound
  layer parameter reaches the compile through the frame's data: the sites or text layer places itself again each
  frame, and only then. An LFO or clock binding makes a frame animate; a pointer binding makes it take the pointer.
  The LFO reads the frame's t, so the timeline and exports show it. POINTER PRESSED is 1 while a press holds the
  frame in prototype mode. Clocks read the local time (the Studio read minutes from the epoch, a half hour off in
  zones like UTC+5:30).
- **Prototype mode on a phone:** PROTOTYPE in the ANIMATE sheet lowers the sheet, so the frames are there to tap.
  The bar reads PROTOTYPE · tap a frame (no Esc on a phone) and fits the screen; STOP is a 44 px target. While it
  runs the selection bar and the editing tools step aside; the dock keeps LAYERS and the inspector.
- **Checks:** `scripts/editor/bindings.ts` (`pnpm verify` group `editor-bindings`: v3 → v4, links, each source at known
  times, layer parameters, edits, worker = main thread); the browser pass `editor-browser.ts --only phone-proto`
  (`scripts/editor-browser/proto.ts`, CI probe `editor-phone-proto` in the `editor-phone` group): a v3 document on a
  390 × 844 phone with notch and home bar insets, tapped through its states.

### 8.8 What the E4 timeline strip added (#18)

- **The strip** (`TimelineStrip.tsx`, `timeline.css`; the model in `timeline.ts`, no React): on desktop, while ANIMATE
  is open with a frame selected (the one place a frame previews the timeline, §5), a strip under the canvas shows that
  frame's timeline. The stage learns its height, so the canvas viewport ends above it. Its lanes, each a row of dots
  sampled through the engine like ANIMATE's ease and mask cards: MOTION (the enter, change and exit spans), one per
  data key the change track moves (its first state's value, the change's eased progress, then the second's), and one
  per binding a source drives (an LFO's wave over the timeline; a clock, the pointer or a fixture doesn't follow *t*,
  so its lane is flat at its reading and says LIVE). The ruler marks the seconds and the change pair's two states.
  A press or drag anywhere on the lanes scrubs, the ruler is a slider (arrows 0.1 s, Shift 1 s, Home, End), and PLAY
  runs it, all on the same *t* as ANIMATE's scrub. The playhead is the value tone; the strip has no accent. The spec
  said nothing about the strip's look beyond its parts, so it follows ANIMATE's TRACKS. A phone has no strip: the
  ANIMATE sheet keeps its scrub slider. The selected frame draws on this thread as before; the sample worker's request
  already carries `timeline` and *t* and draws the same dots (checked).
- **Bound layers where they drew** (`drawn.ts`): the render loop notes the inputs of every draw (timeline or live *t*,
  previewed state, pointer, wall clock). A layer whose position, radius or angle a binding drives is hit tested,
  boxed, marqueed and given its quick bar at the values it drew with (`layerDots(f, l, at)`), and the overlay draws
  again as its frame does while such a layer is selected or under the pointer. Every other layer keeps its saved
  values. A bound sites layer shows no direct handles: they would edit the saved value, which the canvas doesn't show.
- **POINTER PRESSED stays 0 while editing.** In edit mode a press selects, drags or draws; feeding it to a binding
  would move or resize the layer being grabbed at that moment. Prototype mode is where presses are input. BINDINGS says
  so under a PRESSED binding.
- **A driven key shows as driven:** the DATA sliders (DESIGN and CODE) and a state's DATA values for a key a source
  drives are disabled and name the source, since a value saved there draws nothing (`driverOf`, `bindings.ts`).
- **Checks:** `scripts/editor/timeline.ts` (`pnpm verify` group `editor-timeline`: the time mapping, lanes and marks,
  a scrubbed *t* on the canvas and in the worker, the hit test, box and marquee of a bound layer at two draws, a
  driven key); the browser pass `editor-browser.ts --only desktop-timeline` (`scripts/editor-browser/timeline.ts`,
  run in CI with the `desktop-e3` slice): the strip opens under the canvas with its lanes and marks, a press and a drag
  scrub the frame, the ring's box sits on its drawn dots at each *t*, Home and End, no strip in another tab or on a phone.
- Left for later: moving a bound layer (a drag or nudge edits its saved place, which the binding overrides), keyframes
  of a layer's own program (a layer that reads `t` has no parameter lane), and the worker drawing the selected frame.

## 9. Decisions

- **Frames are cards, not boxes.** There is no nesting of frames, auto layout or constraints. A card is a grid
  of dots, and its layout lives in cells (`layout.ts`). Groups inside a card are roadmap (§10).
- **Hit testing is by dots.** A layer is "under the pointer" when one of its own lit dots is. Its selection box
  is the bounds of its lit dots, so a full-card field selects the whole card and a word selects just the word.
- **Moving snaps to whole cells.** Dragging a text / sites layer moves it in whole cells, so dots stay on the
  grid (DESIGN.md, *drag scrubs whole dot columns*). Frames snap to 4 px (⇧ for 1 px).
- **On touch, drag pans until you select.** One finger on an unselected frame pans rather than moving it.
  Once the frame is selected, the same drag moves it. A tap selects on release, so a pan never changes the
  selection.

## 10. Roadmap

| Phase | Scope |
|---|---|
| **E1 · tests + cleanup** (done, §8.1) | `scripts/editor.ts` in `pnpm verify`; `scripts/editor-browser.ts` (desktop + touch) replaces `studio-browser.ts` / `dots-browser.ts`; the old screens are deleted. Their CSS (`.pg-*`, `.st-*`, `.dw-layout`, `.draw-*`) goes with the CSS tokens pass (T0). |
| **E2 · selection** (done, §4.1, §8.2) | Marquee and multi-select (⇧-click), group / ungroup layers inside a frame, alignment and distribute, copy / paste (frames and layers, also between tabs), Alt-drag duplicate, smart guides and spacing between frames, lock. |
| **E3 · editing on canvas** (done, §4.2, §8.3) | Direct handles for sites (ring radius / sweep, line ends), text editing in place, lattice / tone quick toggles on the canvas, layer bounds for spec layers, eyedropper for the paint ink. |
| **E4 · animate** (machine, prototype mode, bindings and the timeline strip done, §8.6–§8.8) | State-machine edges (the old Studio's machine panel, recoverable at `c619dae`), bindings with sources (LFO, clock, pointer, fixtures), a preview / prototype mode that fires press / release edges (also on a phone), a multi-track timeline strip under the canvas on desktop (done, §8.8), and, still to do, the extras (a state graph in dots, hover and leave triggers). |
| **E5 · share** (done, §7.4, §8.4) | A link for a whole frame or document (deflated JSON, the CODE link's codec, a size cap), remix lineage (the old RemixGraph) in CODE, export of every device profile (`toDevice`) in EXPORT, the scorecard and bar sheet (the old `studio/sheet.ts`, recoverable at `c619dae`) as an EXPORT · QUALITY fold. |
| **E6 · phone polish** (done, §4.3, §8.5) | Long-press context menu (duplicate / delete / order), haptics-free snap feedback, sheet detent memory, landscape layout with a side sheet, `visualViewport` handling when the keyboard is open, a share sheet (`navigator.share`). |
| **E7 · performance** (done, #19) | Sample frames in the existing worker, let a zoomed-out canvas draw cached bitmaps, and use WebGL frames for GPU-tagged layers (the renderer rules apply per frame). Done: in a document of 8 frames or more (`WORKER_MIN_FRAMES`; smaller ones stay on the main thread, where the worker's startup and a third busy thread cost more than they save), a frame that has drawn once, is not selected, is not being painted and runs no visitor program goes to the sample worker as its card spec; the worker samples and draws it (`paintFrame`, the page's own call) and the page blits the bitmap (`src/workers/editorFrames.ts`, `editor/remote.ts`). Program frames stay with the IR sandbox worker. `editor-browser.ts --only perf` prints pan and zoom frame times, worker off and on. Zoom (`editor/zoomCache.ts`): while the zoom moves and for 150 ms after, each frame keeps the resolution it drew at and the browser scales it, then re-samples once; a frame whose dots are 2 CSS px apart or closer is zoomed out and draws at that threshold's resolution, so zooming about the overview crosses no resolution step; an animated frame refreshes 8 times a second zoomed out or while zooming (30 zoomed in and settled); a still frame's finished drawing is kept as a bitmap by frame id and card version (an edit makes a new card and drops the old ones), theme, previewed state and resolution, in a 32 MB least-recently-used cache, and put back instead of sampled when that frame is due at that key again. WebGL frames (`editor/glFrames.ts`): a frame whose layers carry GPU passes (today the GPU board's cards as preset frames) draws on WebGL2 when it works, by the board rule in DESIGN.md; its passes draw at their own density and its other layers as CPU dots, through the page's one shared WebGL2 context copied into the frame's canvas, so many GPU frames hold one context. Such a frame stays on this thread instead of the sample worker. A context lost or refused, a failed shader or a GPU timed too slow for `GPU_FRAME_MS` hands the frame back to Canvas. The timeline preview, a frame in the middle of a prototype transition and frames with a visitor program stay on Canvas (masks work on CPU dots; programs sample in the IR sandbox). Checks: `scripts/editor/gl.ts`. |

**Next three:** the phone follow-ups left by E6 (long press in LAYERS rows and on empty canvas); the E4 extras (a
state graph drawn in dots, hover and leave triggers); then moving a bound layer (§8.8, left for later).

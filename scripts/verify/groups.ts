/**
 * The acceptance checks `scripts/verify.ts` runs, as named groups in their serial order. Each group imports its own
 * module, so a worker (`pnpm verify` runs several, #544) loads only what its groups need. A new check module adds one
 * line here. `ms` is a rough cost on a CI runner in ms (a timing group's alone, the others' with 4 workers busy; from
 * run 47539361524): `--shard` splits the
 * groups by it and the pool starts the dearest first, so a stale value only makes the run a little less even, never
 * skips a check. A group without one counts as 1 s.
 *
 * `timing` marks a group with a wall-clock check (`isTiming`, scripts/lib/check.ts). The pool runs those after the
 * others, one at a time with nothing else running, so a frame time reads as it would on an idle runner: four workers
 * on four cores tripled some frame times while the load factor still read 1.00 (#544). A group that times something
 * without the mark fails the run.
 */
import type { Assert } from '../lib/check'

export type Group = { name: string; run: (assert: Assert) => unknown; ms?: number; timing?: true }

/** The pond suites' cost, as `ms` below, and the ones with a wall-clock check. */
const LIFE_MS = { l2: 21000, l3: 4400, x1: 2400, heal: 2400, plankton: 5100, turing: 1600, dots: 5300, xl: 2500, flow: 9000 }
const LIFE_TIMED = new Set(['l2', 'l3', 'x1', 'plankton', 'turing', 'xl', 'flow'])

export const groups: Group[] = [
  // 1) to 14b) core: sampler, geometry, text, fields, presets, motion, bounds, multi-tone (scripts/verify/core.ts)
  { name: 'core', ms: 29700, run: async a => (await import('./core')).coreChecks(a) },
  // 15) to P4-D) input, IR, raster + light, materials, sims, describe, migration (scripts/verify/engine.ts)
  { name: 'engine', timing: true, ms: 8900, run: async a => (await import('./engine')).engineChecks(a) },
  // 13) live data (P4-E): fixtures, backoff, caching, pause, transports, with a fake env and no network
  { name: 'live', ms: 2900, run: async a => (await import('../live')).liveChecks(a) },
  // live board inputs (#147): URL config, malformed and oversized API payloads, bad socket URLs, the cache
  { name: 'live-inputs', run: async a => (await import('../live-inputs')).liveInputChecks(a) },
  // P4-F) halftone ladder + STBN temporal stability + live camera card timing
  { name: 'halftone', timing: true, ms: 2200, run: async a => (await import('../halftone')).halftoneChecks(a) },
  // C6) hand tracker on the synthetic camera: pointer error, pinch, cost, no ghost from a still face
  { name: 'vision', timing: true, run: async a => (await import('../vision')).visionChecks(a) },
  // media: the shared camera stream and a camera card when the device goes away
  { name: 'media', run: async a => (await import('../media')).mediaChecks(a) },
  // P5-C) device profiles, toDevice, display simulators, cross-tab clock sync
  { name: 'device', run: async a => (await import('../device')).deviceChecks(a) },
  // P5-D) export: APNG / GIF encoders, WebM / MP4 muxers, plotter SVG
  { name: 'export', ms: 3200, run: async a => (await import('../export')).exportChecks(a) },
  // P6-C) DOTS tab: share links, limits, the 8 seed programs, remix gallery + graph
  { name: 'dots', run: async a => (await import('../dots')).dotsChecks(a) },
  // P6-A) card spec v1: schema ≡ validator, preset ↔ spec round-trip, migration, examples
  { name: 'spec', ms: 21500, run: async a => (await import('../spec')).specChecks(a) },
  // P5-E) IR bytecode VM + device targets: f32 VM parity, C VM vs TS VM when a C compiler is found, senders vs local fakes only
  {
    name: 'targets', ms: 3900, run: async a => {
      ;(await import('../bytecode')).bytecodeChecks(a)
      ;(await import('../../targets/test/esp32')).esp32Checks(a, { pathOnly: true })
      await (await import('../../targets/test/targets')).targetsChecks(a)
    },
  },
  // P5-B) struct-of-arrays DotBuffer, buffer canvas renderer, worker protocol; the display simulators
  { name: 'buffer', ms: 23500, run: async a => (await import('../buffer')).bufferChecks(a) },
  { name: 'display', run: async a => (await import('../display')).displayChecks(a) },
  // C8) dot type: stroke font, axes, kerning, SDF morph, marquee, CJK skip, the type board
  { name: 'type', timing: true, run: async a => (await import('../type')).typeChecks(a) },
  // P5-A) WebGL2 renderer, CPU half (scripts/verify/webgl-cpu.ts)
  { name: 'webgl', run: async a => (await import('./webgl-cpu')).webglCpuChecks(a) },
  // P6-D) Dot Studio: document model, undo/redo, reference stacks, spec v1 / DOTS import, timeline
  { name: 'studio', timing: true, run: async a => (await import('../studio')).studioChecks(a) },
  // C10) X-ray probe ≡ sampler, time-machine seek, remix → Field IR, palette fuzzy rank
  { name: 'c10', ms: 14900, run: async a => (await import('../c10')).c10Checks(a) },
  // C2) physics: worlds, stable fluids, PBD cloth / jelly, particles + spatial hash, the physics board
  { name: 'physics', timing: true, ms: 2700, run: async a => (await import('../physics')).physicsChecks(a) },
  // #530) WIND TUNNEL: the mapped flow, attract purity, the one red, filled eddies, the wing, clean smoke, drag / tap / keys, reduced motion, frame budget
  { name: 'physics-tunnel', timing: true, ms: 3000, run: async a => (await import('../physics-tunnel')).tunnelChecks(a) },
  // C4) HIVE game: autopilot reaches the boss, input replay is bit-identical, frame budget
  { name: 'game', timing: true, run: async a => (await import('../game')).gameChecks(a) },
  // #311) CREST: deterministic fixed step, flip = crash, dry tank, attract purity, reduced motion, best score, frame budget
  { name: 'crest', timing: true, ms: 4600, run: async a => (await import('../crest')).crestChecks(a) },
  // #462) LOCK-ON: attract purity, the one red, corners off the ring, hold to lock and release to fire, tap to mark, keys
  { name: 'levels-hud', timing: true, run: async a => (await import('../levels-hud')).lockChecks(a) },
  // levels one-button games (#653): STACK and LANDER replays, rules, attract purity, a pure draw changes nothing, one red
  { name: 'levels-play', timing: true, run: async a => (await import('../levels-play')).levelsPlayChecks(a) },
  // #533) SECTOR LIGHT: attract purity, the one red and the red lamp, the flash characters, the still's cone, boat and lantern input, reduced motion, frame budget
  { name: 'light-sector', timing: true, run: async a => (await import('../light-sector')).sectorChecks(a) },
  // #532) AURORA: the Kp feed's shapes and limits, readouts, the one red only from Kp 6-, the quiet arc, scrub keys, tap for now, describe and stale frames keep state, reduced motion, frame budget
  { name: 'aurora', timing: true, run: async a => (await import('../live-aurora')).auroraChecks(a) },
  // C3) Growing NCA: BPTT grad check, Int8 asset, regrowth gate, step cost, timeline purity, heal board
  { name: 'nca', timing: true, run: async a => (await import('../nca/checks')).ncaChecks(a) },
  // ALGORITHMS) stippling, attractor density, WFC, DLA: determinism, invariants, timing, the algorithms board
  { name: 'algorithms', timing: true, run: async a => (await import('../algorithms')).algorithmsChecks(a) },
  // F0 noise slot) dmath, gradient noise, Voronoi, curl, the IR noise pack, the determinism lint
  { name: 'noise', timing: true, ms: 7400, run: async a => (await import('../noise')).noiseChecks(a) },
  // IQ5 noise (#66): analytic derivatives, the cell border, smooth Voronoi, Voronoise, fBm by H, nested warp
  { name: 'noise-iq', timing: true, ms: 1800, run: async a => (await import('../noise-iq')).noiseIqChecks(a) },
  // editor E1 document, paint, hit tests, gestures, history; E2 selection, guides, groups, clipboard; E3 handles, carets
  { name: 'editor', run: async a => { const m = await import('../editor'); m.editorChecks(a); m.editorE3Checks(a) } },
  // editor E5: frame / document links, ?make&d=, remix parents and graph, devices, scorecard
  { name: 'editor-e5', run: async a => (await import('../editor')).editorE5Checks(a) },
  // editor #31: a document link as a new document (BRING BACK MY CANVAS), LINK LINEAGE as a graph (cycle-safe, as text)
  { name: 'editor-links', run: async a => (await import('../editor/links')).editorLinkChecks(a) },
  // editor #33: a double-click selects a word, text of several lines typed in place, the arc start handle, the tip after a link
  { name: 'editor-text', run: async a => (await import('../editor/text')).editorTextChecks(a) },
  // editor #18 (E4 animate): machines in the document (v3, migration, links, Studio JSON), runs, transitions, prototype mode
  { name: 'editor-animate', run: async a => (await import('../editor/animate')).editorAnimateChecks(a) },
  // editor #18 (E4 bindings): document v4 and the v3 migration, each source at known times, layer parameters, worker = main thread
  { name: 'editor-bindings', run: async a => (await import('../editor/bindings')).editorBindingChecks(a) },
  // editor #18 (E4 timeline): the strip's time mapping, lanes and marks, a scrubbed t on both paths; bound layers hit and boxed where they drew
  { name: 'editor-timeline', run: async a => (await import('../editor/timeline')).editorTimelineChecks(a) },
  // editor #33: a ring's centre on its own, handles for spec generator params and raster windows, one undo step a drag
  { name: 'editor-handles', run: async a => (await import('../editor/handles')).editorHandleChecks(a) },
  // editor #19: which frames the sample worker may draw, its frames equal the main thread's, one paint path
  { name: 'editor-worker', run: async a => (await import('../editor/worker')).editorWorkerChecks(a) },
  // editor #19: zoomed-out frames at one resolution, held while zooming, slower animation there, the still-frame bitmap cache
  { name: 'editor-zoom', run: async a => (await import('../editor/zoom')).editorZoomChecks(a) },
  // editor #19: WebGL for frames with GPU-tagged layers (the board rule per frame), Canvas for the rest, one shared context
  { name: 'editor-gl', run: async a => (await import('../editor/gl')).editorGLChecks(a) },
  // editor E6: phone layouts, sheet detents, the keyboard box, the snap cue, stack order, the share sheet's fallbacks
  { name: 'editor-e6', run: async a => (await import('../editor')).editorE6Checks(a) },
  // editor imports (#143): crafted links, files and saved documents refused with a reason or recovered from
  { name: 'editor-imports', ms: 1700, run: async a => (await import('../editor-imports')).editorImportChecks(a) },
  // editor two tabs (B6-3): another tab's save shows a note with RELOAD and KEEP MINE
  { name: 'editor-tabs', run: async a => (await import('../editor-tabs')).editorTabChecks(a) },
  // golden key (F0.5, F0.6, F0.10): dotKey + the style backfill, the square site cover, card fps
  { name: 'goldenkey', ms: 13800, run: async a => (await import('../goldenkey')).goldenKeyChecks(a) },
  // light (F0.7, F0.8): the light / tilt hub, buckets, sceneLight precedence, the permission flow, worker safety
  { name: 'light', run: async a => (await import('../light')).lightChecks(a) },
  // MATERIALS) M1: relief + AO, sheen, matcaps, weave / stitch, stone, glass, caustics, and the workshop board
  { name: 'materials', timing: true, ms: 2200, run: async a => (await import('../materials')).materialsChecks(a) },
  // life (L1): ripple, glyph tiles, chain, body, steering, the koi pond world, the pond-koi card and its interaction
  { name: 'life', timing: true, ms: 7800, run: async a => (await import('../life')).lifeChecks(a, { parts: false }) },
  // the pond's later suites (scripts/life-*.ts), each a group of its own so the pool can spread them
  ...(['l2', 'l3', 'x1', 'heal', 'plankton', 'turing', 'dots', 'xl', 'flow'] as const).map((part): Group => ({
    name: `life-${part}`, ms: LIFE_MS[part], ...(LIFE_TIMED.has(part) && { timing: true as const }), run: async a => { const life = await import('../life'); await life.lifeParts[part](a, life.pond) },
  })),
  // theme (T4a): scheme × accent table, gamut / contrast / colour-blind rules, boot script ≡ store, CSP hash, generated files
  { name: 'theme', ms: 2500, run: async a => (await import('../site/theme')).themeChecks(a) },
  // UX U1, U3) board picker groups, labels and old paths; views and canonical URLs
  { name: 'ux', run: async a => (await import('./ux')).uxChecks(a) },
  // the categories (#724): one list, every board in one, slugs that clash with nothing, old URLs still open
  { name: 'categories', run: async a => (await import('./categories')).categoryChecks(a) },
  // credits live on each card's page: every card on a concept-credited board resolves to one
  { name: 'credits', run: async a => (await import('./credits')).creditChecks(a) },
  // card numbers (#383): every board runs 01..N from its order, none typed by hand
  { name: 'numbers', ms: 2400, run: async a => (await import('./numbers')).numberChecks(a) },
  // CP6 wave 3) cards fixed at dot level keep every dot clear of its neighbours
  { name: 'cards', run: async a => (await import('./cards')).cardChecks(a) },
  // AUDIO and PERSONAL (#259, #256): the baked CJK line, the counts, push to talk, the colon, the running track time
  { name: 'audio-personal', run: async a => (await import('./audio-personal')).audioPersonalChecks(a) },
  // SCOPE (#240): the trigger arrow, the units, the demo's falling peaks, the blocked mic's second line
  { name: 'scope', run: async a => (await import('./scope')).scopeChecks(a) },
  { name: 'gpu', ms: 3900, run: async a => (await import('./gpu')).gpuChecks(a) },
  { name: 'frame-cache', run: async a => (await import('./frame-cache')).frameCacheChecks(a) },
  { name: 'engine-perf', run: async a => (await import('./engine-perf')).enginePerfChecks(a) },
  // METRO (#257) and DASHBOARD (#250) refine fixes
  { name: 'metro-dashboard', run: async a => (await import('./metro-dashboard')).metroDashboardChecks(a) },
  // HEARTBEAT (#230) and LIVING (#229) refine fixes
  { name: 'heartbeat-living', run: async a => (await import('./heartbeat-living')).heartbeatLivingChecks(a) },
  // MIRROR (#242) refine fixes: the shadow on a 3-cell lattice with a crisp edge, the conduct ring off the text
  { name: 'mirror', run: async a => (await import('./mirror')).mirrorChecks(a) },
  // board chunks at load (#794): SQUARES without the MIRROR board, Hand Pond's hand and LOCK-ON's city built on first use
  { name: 'board-load', run: async a => (await import('./board-load')).boardLoadChecks(a) },
  // the pond's moon (#696): a small disc at night, never a long straight column of bright dashes
  { name: 'pond-moon', run: async a => (await import('./pond-moon')).pondMoonChecks(a) },
  // KOI BENEATH THE MAPLE (#715): both MAPLE cards at rest are the reference, pixel for pixel; the scenery never moves
  { name: 'pond-maple', run: async a => (await import('./pond-maple')).pondMapleChecks(a) },
  // LEVELS (#233) refine fixes: no faint score rows, the leader's row leads, the blurb explains the missing level 03
  { name: 'levels', run: async a => (await import('./levels')).levelsChecks(a) },
  // card tags (#498): the data names real cards, the floor follows the release list, NEW wins
  { name: 'fresh', run: async a => (await import('./fresh')).freshChecks(a) },
  // MOSAIC refine fixes (#253): POWER label, codex caption, stars clear of invaders, tag gaps
  { name: 'mosaic', timing: true, ms: 2900, run: async a => (await import('./mosaic')).mosaicChecks(a) },
  // FACES (#255) refine fixes: one dot size per feature stroke, CURIOUS's open mouth, SLEEPY's Z's on the grid
  { name: 'faces', run: async a => (await import('./faces')).facesChecks(a) },
  // RIDE (#258) refine fixes: one-number speed, the tenths' baseline, henry's still header, text on uniform lattices
  { name: 'ride', run: async a => (await import('./ride')).rideChecks(a) },
  // card drawing fixes (#359): fine-face units, the lap knob, glyph transport, REC dot size
  { name: 'card-drawing', run: async a => (await import('./card-drawing')).cardDrawingChecks(a) },
  // gauge and dial drag stability (#684): hysteresis under touchpad jitter, dead-zone pin, spring clamp and snap
  { name: 'gauge-drag', run: async a => (await import('./gauge-drag')).gaugeDragChecks(a) },
  // MICRO MOTION (#238, #413): the pull hint clears the rows, the send placeholder and caret, drawn read ticks
  { name: 'motion', run: async a => (await import('./motion')).motionChecks(a) },
  // CARD LABELS (#413) every card's accessible name reads as words; describe() words the font's symbols
  { name: 'card-labels', run: async a => (await import('./card-labels')).cardLabelChecks(a) },
  // LABEL ROW (#680) every card's text on its label row is tagged as the label (the wallpaper's LABEL option) or listed as content
  { name: 'label-row', run: async a => (await import('./label-row')).labelRowChecks(a) },
  // DOUBLED TITLES (#699) no card draws its header's word again, unless listed as an intended repeat
  { name: 'doubled-titles', run: async a => (await import('./doubled-titles')).doubledTitleChecks(a) },
  // SCROLLBAR (#681) the one bar style: thumb contrast in every theme, the forced-colors guard, the bars hidden on purpose
  { name: 'scrollbar', run: async a => (await import('./scrollbar')).scrollbarChecks(a) },
  // DOT FONT (#412) every card's text has its glyphs; MAKE text folds to the font in the TEXT field, on the canvas, in imports
  { name: 'glyphs', ms: 15600, run: async a => { (await import('./glyphs')).glyphChecks(a); (await import('./make-text')).makeTextChecks(a) } },
  // FLAGS (#144, #145) every release flag documented; the URL sets none; with xray off no palette, shell or shortcut entry
  // ambient mode and today's card (#667): the list, the pick, the size, the address, first load
  { name: 'ambient', run: async a => (await import('./ambient')).ambientChecks(a) },
  { name: 'flags', run: async a => (await import('./flags')).flagChecks(a) },
  // OG KEY (#103) widget OG images cache on each card's golden rows in goldens/<board>.json; no hashes.json index
  { name: 'og-key', run: async a => (await import('./og-key')).ogKeyChecks(a) },
  // SKINS (#345) four display skins in order; a saved or linked removed skin opens on OLED
  { name: 'skins', run: async a => (await import('./skins')).skinChecks(a) },
  // keyboard hints (#411) and a game card's held keys, which leave Space and Enter to a focused page link (#566)
  { name: 'keys', run: async a => { (await import('./keys')).keyChecks(a); (await import('./held-keys')).heldKeyChecks(a) } },
  // CHROME GLYPHS (#410) the site's controls draw icons, not Unicode stand-ins
  { name: 'chrome-glyphs', run: async a => (await import('./chrome-glyphs')).chromeGlyphChecks(a) },
  // COPY LINK (#353) one path for every copy-link action: the shared link, the timeout, the outcome
  { name: 'copy-link', ms: 1600, run: async a => (await import('./copy-link')).copyLinkChecks(a) },
  // WALLPAPER (#133) sizes, the card on its new grid, the 4K budget, whole loops, the site's tokens, lazy
  { name: 'wallpaper', timing: true, ms: 8400, run: async a => (await import('./wallpaper')).wallpaperChecks(a) },
  // HISTORY (#38) Back closes an open sheet and leaves no entry behind; Back and Forward put each entry's scroll back
  { name: 'history', ms: 4800, run: async a => (await import('./history')).historyChecks(a) },
  // CARD PREFETCH (#752) a rest or touch on a card prefetches capped, never on Save-Data or 2g, never from the URL
  { name: 'card-prefetch', run: async a => (await import('./card-prefetch')).cardPrefetchChecks(a) },
  // ALL's paging (#691): whole-row pages, a filter change starts at page one, a page count from history is in range
  { name: 'paging', run: async a => (await import('./paging')).pagingChecks(a) },
  // ALL's off-screen slots (#707): the skip rule and its slot size stay in step with CardRow.css
  { name: 'all-rows', run: async a => (await import('./all-rows')).allRowsChecks(a) },
  // ALL's order of the day (#689): the same all day, new the next, every card once, a strong and mixed first page
  { name: 'daily-order', run: async a => (await import('./daily-order')).dailyOrderChecks(a) },
  // DOT STATES (#358) one hover, press and focus grammar for dot controls: every control rings on focus
  { name: 'dot-states', run: async a => (await import('./dot-states')).dotStateChecks(a) },
  // HALO FIT (#736) every card's hover halo stays within reach of its control's box and on the card
  { name: 'halo-fit', ms: 12000, run: async a => (await import('./halo-fit')).haloFitChecks(a) },
  // DOT LOOKS (#360) one switch, scrubber and label row switch look on every board
  { name: 'dot-looks', run: async a => (await import('./dot-looks')).dotLookChecks(a) },
  // FIRST DRAW (#312) grid cards draw their first frame one per task, near the screen only
  { name: 'first-draw', run: async a => (await import('./first-draw')).firstDrawChecks(a) },
  // APP STATE (docs/STATE-MACHINES.md A): stale-deploy offline reload, quiet prefetch and hover dwell, likes across tabs
  { name: 'appstate', run: async a => (await import('./appstate')).appStateChecks(a) },
  // LIKES (#169) the likes API on the in-memory store: limits, holds, bursts, cookies, forget, budget, the function bundle
  { name: 'likes', run: async a => (await import('../likes/checks')).likesChecks(a) },
  // TRENDING (#690) the per-day like buckets and the top-cards read: window, threshold, top 4, unlike floor, caps
  { name: 'trending', run: async a => (await import('../likes/trending')).trendingChecks(a) },
  // the hosted MCP endpoint (/mcp): per-network and daily limits, the shared Upstash budget, the vercel.json wiring
  { name: 'mcp-limit', run: async a => (await import('./mcp-limit')).mcpLimitChecks(a) },
  // SHARE S0) widget uids, metadata and URLs (docs/SHARE-PLAN.md §3)
  { name: 'share', ms: 2800, run: async a => (await import('../widgets/checks')).shareChecks(a) },
  // the widget index (#603): dist/widgets.json the same under any wall clock, random stream or time zone
  { name: 'widget-index', ms: 6000, run: async a => (await import('./widget-index')).widgetIndexChecks(a) },
  // squares (Q1): join masks, joined-cell geometry, the join pass, DotBuffer channels, Canvas / SVG joins, the squares board
  { name: 'squares', timing: true, ms: 9300, run: async a => (await import('../squares')).squaresChecks(a) },
  // the split fill (#434): every dot once, no device pixel from two fills
  { name: 'canvas-split', ms: 19300, run: async a => (await import('./canvas-split')).canvasSplitChecks(a) },
  // aperiodic floors (XQ #20): hex and kite grid, hat substitution over 3 levels, Ammann–Beenker multigrid, the two cards
  { name: 'aperiodic', timing: true, run: async a => (await import('../aperiodic')).aperiodicChecks(a) },
  // arctic circle and sandpile (#36): domino shuffling, the circle, the sandpile identity, abelian toppling, the two cards
  { name: 'arctic', timing: true, run: async a => (await import('../arctic')).arcticChecks(a) },
  // ASCII glyph tiles (#36, Q3.10): the ramp, tiles hold ramp glyphs, the cursor writes one tile per step, the card
  { name: 'ascii', timing: true, run: async a => (await import('../ascii')).asciiChecks(a) },
  // kinetic type (#129): the word validator and ?word=, each effect's loop wraps and ends on the word, the lattice
  { name: 'kinetic', timing: true, run: async a => (await import('../kinetic')).kineticChecks(a) },
  // dot charts kit (#132): scales land on exact cells, the readout, empty and single-point data, transitions
  { name: 'charts', timing: true, run: async a => (await import('../charts')).chartsChecks(a) },
  // #531) GALTON: attract purity, swept paths clear of the pegs, the one red, the bell, tap, pour, tilt, keys, hover, reduced motion, frame budget
  { name: 'galton', timing: true, run: async a => (await import('../charts-galton')).galtonChecks(a) },
  // charts sankey (#674): the flows add up, ribbons tile their nodes, picking, moving dots, reduced motion, the one red
  { name: 'sankey', timing: true, run: async a => (await import('../charts-sankey')).sankeyChecks(a) },
  // watch faces (#126): moon phase, sunrise before sunset all year, summer time, the tide model, the hands, one red per face
  { name: 'watch', timing: true, run: async a => (await import('../watch')).watchChecks(a) },
  // world board (#130): hostile ISS and USGS payloads, polling and pausing, the Sun's point, the globe, the ground track
  { name: 'world', timing: true, run: async a => (await import('../world')).worldChecks(a) },
  // world tree board (#454): determinism, the seamless loop wrap, one red per frame, splits by tap and keyboard
  { name: 'tree', ms: 6500, run: async a => (await import('../tree')).treeChecks(a) },
  // frames board (#457): the rain window's determinism, the seamless wrap, one red, wipe and heal, knocks and keys
  { name: 'frames', timing: true, ms: 19400, run: async a => (await import('../frames')).framesChecks(a) },
  // optics viewfinder (#459): determinism, the wrap, the split halves, the red only at focus, focus and shutter input
  { name: 'optics', timing: true, run: async a => (await import('../optics')).opticsChecks(a) },
  // desk printer (#464): the receipt inside its form, determinism, the red only on TOTAL, the head's pins, input
  { name: 'desk', timing: true, run: async a => (await import('../desk')).deskChecks(a) },
  // desk calculator and label maker (#618): sums on the tape, one press per tap, the wheel and PUNCH, typed words
  { name: 'desk-tools', timing: true, run: async a => (await import('../desk-tools')).deskToolChecks(a) },
  // desk typewriter (#673): strikes, backspace over, the bell and the return, the queue, RED, the text field
  { name: 'desk-typewriter', timing: true, run: async a => (await import('../desk-typewriter')).deskTypewriterChecks(a) },
  // optimal-transport dot migration (#668): exact and sliced pairing, frames, the MOTION voice note card
  { name: 'transport', timing: true, run: async a => (await import('../transport')).transportChecks(a) },
  // arcade mini games (#131): seeded replays land on pinned scores, the rules, input, pausing and reduced motion
  { name: 'arcade', timing: true, run: async a => (await import('../arcade')).arcadeChecks(a) },
  // arcade pinball (#463): swept collisions never tunnel, flipper feel, plunger and gate, replays, input, reduced motion
  { name: 'pinball', timing: true, run: async a => (await import('../pinball')).pinballChecks(a) },
  // blog syntax colouring (#84): code blocks round-trip, regex vs division, kinds
  { name: 'highlight', run: async a => (await import('../site/highlight')).highlightChecks(a) },
  // blog posts (#77): every card and program figure a markdown post asks for loads, flag-gated posts stay out
  { name: 'blog-posts', run: async a => (await import('./blog-posts')).blogPostChecks(a) },
  // blog posts parsed at build time (#751): the prepared chunks equal parse() and highlight() for every post
  { name: 'blog-prepared', run: async a => (await import('./blog-prepared')).blogPreparedChecks(a) },
  // card page links (#540): previous / next / related, the same picks in the app and the static block for every card
  { name: 'card-links', run: async a => (await import('./card-links')).cardLinkChecks(a) },
  // card page LCP (#617): a cold card page holds the idle-time chunks until its card and text are up
  { name: 'settle', run: async a => (await import('./settle')).settleChecks(a) },
  // the palette, the shell and a card page open with no board-chunk storm (#683, #693)
  { name: 'interaction-perf', run: async a => (await import('./interaction-perf')).interactionPerfChecks(a) },
  // the command menu's rows (#682): one visitor name per row, no internal board title, counts as meta, grouping keeps the top hit
  { name: 'palette-rows', run: async a => (await import('./palette-rows')).paletteRowChecks(a) },
  // card page facts (#651): the build's sampled facts on each prebuilt card page, the same metadata either way, time-of-day cards marked
  { name: 'card-meta', ms: 20000, run: async a => (await import('./card-meta')).cardMetaChecks(a) },
  // card Try lines (#540): every card you can play with has one, the same on the card page and in the static block
  { name: 'card-try', run: async a => (await import('./card-try')).cardTryChecks(a) },
  // card How it’s made lines (#540): a real card, 20 to 50 words, the same on the card page and in the static block
  { name: 'card-made', run: async a => (await import('./card-made')).cardMadeChecks(a) },
  // card page static rail (#617): the overlay's words, name height and mirrored rules match the card page
  { name: 'card-rail', run: async a => (await import('./card-rail')).cardRailChecks(a) },
  // card page first render (#794): a cold load draws its card a commit before the side panel
  { name: 'card-first-render', run: async a => (await import('./card-first-render')).cardFirstRenderChecks(a) },
  // board page static head (#644): the overlay's words, name box and mirrored rules match the board page
  { name: 'board-head', run: async a => (await import('./board-head')).boardHeadChecks(a) },
  // static heads of /, the category pages, ABOUT and the one-card boards (#780): their largest text, its place and rules
  { name: 'front-heads', run: async a => (await import('./front-heads')).frontHeadChecks(a) },
  // board intros (#540): one per board, 60 to 150 words, a real related board and post, the same on the page and the static block
  { name: 'board-intros', run: async a => (await import('./board-intros')).boardIntroChecks(a) },
  // dead ends (#540 part 2): a Read line on every card page, named card links in posts, one-card boards, the home crumb, board links
  { name: 'dead-ends', run: async a => (await import('./dead-ends')).deadEndChecks(a) },
  // shaping pack (IQ3, #64): remaps, smoothsteps and sigmoids against references, inverses, derivatives
  { name: 'shape', run: async a => (await import('../shape')).shapeChecks(a) },
  // 2D SDF library and operators (IQ1 #62, IQ2 #63): primitives, gradients, smooth minimums, repetition, xor
  { name: 'sdf', run: async a => (await import('../sdf')).sdfChecks(a) },
  // filtered fields (IQ4 #65): the sampler's footprint, the shimmer gate, each filter against brute force
  { name: 'filter', run: async a => (await import('../filter')).filterChecks(a) },
  // fractal pack and board (IQ7, #68): smooth count, orbit traps, density bakes pinned, Lyapunov, one red per card
  { name: 'fractal', timing: true, run: async a => (await import('../fractal')).fractalChecks(a) },
  // oldschool effects (IQ6 #67): deformations, dynamic clouds, feedback replay and the board
  { name: 'oldschool', timing: true, run: async a => (await import('../oldschool')).oldschoolChecks(a) },
  // 3D SDF scenes (IQ8 #69): primitives, operators, tracer, normals, soft shadows, fog, the light rig and the board
  { name: 'sdf3d', timing: true, run: async a => (await import('../sdf3d')).sdf3dChecks(a) },
  // dirty-region sampler and canvas redraw (#750): partial frames match full redraws bit for bit and pixel for pixel
  { name: 'dirty-region', ms: 4000, run: async a => (await import('./dirty-region')).dirtyRegionChecks(a) },
  // live Lighthouse sweep (#786): the split into jobs, second looks, a job out of time, the ranking, worse than last time
  { name: 'lighthouse-sweep', run: async a => (await import('./lighthouse-sweep')).lighthouseSweepChecks(a) },
  // pond first-draw warm-ups, lazy init, worker-stub parity and waterfall rocks (#778)
  { name: 'pond-first-draw', ms: 2000, run: async a => (await import('./pond-first-draw')).pondFirstDrawChecks(a) },
  // slow-board first-draw: reduced-motion re-prepare hold, revealBuffer, narrowForm worker, blue-noise slices, ALGORITHMS warm-ups, CREST in the worker (#781)
  { name: 'board-first-draw', ms: 5000, run: async a => (await import('./board-first-draw')).boardFirstDrawChecks(a) },
  // game cards' attract loop in the sampling worker: the worker draws what the main thread draws, idle only (#707)
  { name: 'game-worker', ms: 6000, run: async a => (await import('./game-worker')).gameWorkerChecks(a) },
  // a heavy live card's first frame from the sampling worker: the rule, the dot estimate, worker ≡ main thread, mirror-camera idle in the worker (#794)
  { name: 'first-frame', ms: 25000, run: async a => (await import('./first-frame')).firstFrameChecks(a) },
  // React Compiler coverage: DotCanvas and its hooks compile with no skip or bail-out, per-render reads stay out of memo slots
  { name: 'compiler', ms: 3000, run: async a => (await import('./compiler')).compilerChecks(a) },
  // camera cards' live frames: one layers function until the camera is live, mirror-shadow camera-off in the worker (#794)
  { name: 'camera-feed', ms: 1500, run: async a => (await import('./camera-feed')).cameraFeedChecks(a) },
  // workshop first-draw: sliced AO, fracture, Reiter, DLA and koi bakes ≡ one-shot; warmed workshop and koi cards match goldens (#781)
  { name: 'workshop-first-draw', ms: 3000, run: async a => (await import('./workshop-first-draw')).workshopFirstDrawChecks(a) },
  // verify group selection (#561): a card change runs its groups and skips unrelated ones, package.json runs all
  { name: 'select', ms: 6000, run: async a => (await import('./select-check')).selectChecks(a) },
  // touching dots in site layers (#225, macro review): a report, never a failure
  { name: 'touching', run: async () => (await import('../touching')).touchingReport() },
  // GPU cards' first frame: programs compile without a wait in the frame's task, the warm-up, the CPU first frame in bands (#794)
  { name: 'gpu-compile', ms: 1500, run: async a => (await import('./gpu-compile')).gpuCompileChecks(a) },
  // static entrance worker path, reveal buffer cache, deferred first draws and live p=0 skip (#794)
  { name: 'static-entrance', ms: 3000, run: async a => (await import('./static-entrance')).staticEntranceChecks(a) },
  // the board page shell's first commit: no layout read or state update in its layout effects, DotName's wrap before the paint (#794)
  { name: 'shell-layout', run: async a => (await import('./shell-layout')).shellLayoutChecks(a) },
  // entry module evaluation: no forced style recalc, lazy tables/stores, deferred mount and preload (#794)
  { name: 'entry-eval', ms: 1500, run: async a => (await import('./entry-eval')).entryEvalChecks(a) },
  // groups in one process (#857): glyphs and arcade first, then card-meta, game-worker and transport see no state they left
  { name: 'group-order', ms: 45000, run: async a => (await import('./group-order')).groupOrderChecks(a) },
  // the shell's first render, round 2: glyph paths, bar parts a screen hides held back, no forced layout in ALL, a category page or the canvas scale (#794)
  { name: 'shell-render', run: async a => (await import('./shell-render')).shellRenderChecks(a) },
  // live frame cost and canvas-path first frames (#794): worker repeat-skip, DESK tools in worker, printer dirty region, open form paths, sliced band fills
  { name: 'live-frames', ms: 4000, run: async a => (await import('./live-frames')).liveFrameChecks(a) },
  // a time-of-day card's facts on its page: the worker's and the idle slices' match sampleWidget, also with a live draw
  // between slices; the largest slice is timed (#794)
  { name: 'follow-facts', timing: true, ms: 12000, run: async a => (await import('./follow-facts')).followFactsChecks(a) },
  // the built pages' hidden crawlable block: off-screen with content-visibility: auto, its words kept, shown without JS (#794)
  { name: 'static-copy', run: async a => (await import('./static-copy')).staticCopyChecks(a) },
  // each built page's dot name: every wrap of every board and card name is the pipeline's live frame, the DOM DotCanvas gives (#794)
  { name: 'dot-name', ms: 9000, run: async a => (await import('./dot-name')).dotNameChecks(a) },
  // live sweep round 5: SIM's Reaction-Diffusion and OPTICS' Viewfinder warm up in slices before the first draw, the
  // same frame as a cold draw (#794)
  { name: 'sweep-warm', ms: 6000, run: async a => (await import('./sweep-warm')).sweepWarmChecks(a) },
  // DotName's first wrap: its box's CSS width at the window's width from media queries, every name's real wrap from 320 to 1920 px (#794)
  { name: 'dot-name-box', ms: 9000, run: async a => (await import('./dot-name-box')).dotNameBoxChecks(a) },
  // the cards' entrance delays on one shared timer: no timeout per card, none cleared on unmount (#794)
  { name: 'enter-timer', run: async a => (await import('./enter-timer')).enterTimerChecks(a) },
  // strip-banded Canvas first draws (#794): static dense stills and live heavy first frames rasterized per strip on OffscreenCanvas
  { name: 'canvas-bands', ms: 4000, run: async a => (await import('./canvas-bands')).canvasBandChecks(a) },
  // a main-thread card's entrance (#794): reveal frames mask a copy, so each samples only its dirty cells (/desk/'s printer)
  { name: 'live-reveal', ms: 1500, run: async a => (await import('./live-reveal')).liveRevealChecks(a) },
  // the sampler's first run (#794): one DotBuffer shape from birth, the composite's clamp and the band loops' quantize as
  // safe() and shown() give them, a lattice pass's geometry once a pass
  { name: 'sampler-cold', ms: 3000, run: async a => (await import('./sampler-cold')).samplerColdChecks(a) },
  // the card page's desktop frame: the shell and footer resolve the same before and after the card chunk's CSS, so the footer never jumps (#794)
  { name: 'card-frame', run: async a => (await import('./card-frame')).cardFrameChecks(a) },
  // a phone's static head paints the page's dot name from the HTML: the pipeline's frame of the wrap its box takes, at every phone width (#794)
  { name: 'static-name', ms: 12000, run: async a => (await import('./static-name')).staticNameChecks(a) },
  // /desk/'s chunk on the main thread: the calculator, label maker and typewriter (drawn in the worker until pressed)
  // build their layers on their first frame, not at import (#794)
  { name: 'desk-import', run: async a => (await import('./desk-import')).deskImportChecks(a) },
  // React's startup on a cold card page: the bars' second render only for a bar with parts held back, after the page
  // settles; a phone's card page footer once the page has settled (#794)
  { name: 'shell-startup', run: async a => (await import('./shell-startup')).shellStartupChecks(a) },
  // a pond card back after a gap (Back to /pond/, a scroll): its first live frame goes on from where its world was,
  // with no replay of the gap; a heal after dropped time picks the pristine run up at the live step (#794)
  { name: 'pond-resume', ms: 30000, run: async a => (await import('./pond-resume')).pondResumeChecks(a) },
  // the render-blocking sheet, round 2: no [data-contrast="more"] *, no :where() lists at a rule's end, the rules tested on
  // every element capped, Tailwind's preflight only, and verify --base runs it for any first-load stylesheet (#794)
  { name: 'first-load-css', ms: 10000, run: async a => (await import('./first-load-css')).firstLoadCssChecks(a) },
  // the CDN budget: no workflow loads production on a push, PR or schedule or without a cap, and no script reaches it
  // past scripts/lib/production.ts's guard, read from .github/workflows/ and scripts/ (docs/DEPLOY.md)
  { name: 'production-loads', ms: 2000, run: async a => (await import('./production-loads')).productionLoadChecks(a) },
  // the chunk groups that cut the files a visit fetches: the card runtime and the worker's board helpers, never a
  // first-load module or what the blog index loads, and no group that imports a board importing it back (#794)
  { name: 'chunking', run: async a => (await import('./chunking')).chunkingChecks(a) },
  // a card's OPEN on a board opens its page from App's first-load code, never queued until the command layer loads (#794)
  { name: 'card-open', run: async a => (await import('./card-open')).cardOpenChecks(a) },
  // a card with state of its own gets no still back by its key: LIFT's digit key going down and up (#892)
  { name: 'stateful-still', run: async a => (await import('./stateful-still')).statefulStillChecks(a) },
  // no :has() argument in src/ could match any node: the phone tab bar's :has(> :nth-child(5)) made every node the page
  // added restyle every link and button on it (#794)
  { name: 'has-args', run: async a => (await import('./has-args')).hasArgsChecks(a) },
  // no write on <html> during a load restyles the whole page: no <html data-skin>, and data-motion only when it changes
  // what the CSS shows; every attribute a stylesheet restyles a whole subtree on is listed with its reason (#794)
  { name: 'root-restyle', run: async a => (await import('./root-restyle')).rootRestyleChecks(a) },
  // a quick press is never lost on a slow device: a game starts from the press, a release commits its press first (#892)
  { name: 'quick-press', run: async a => (await import('./quick-press')).quickPressChecks(a) },
  // sweep round 7 (#794): SCENES' Lathe marches its scene in slices before its first draw; LIGHT's Sector Light draws
  // its attract loop in the worker until the visitor has the boat or the pattern
  { name: 'sweep-r7', ms: 6000, run: async a => (await import('./sweep-r7')).sweepR7Checks(a) },
  // every board shows its cards at one size, set by CARD SIZE alone; only the board of wide cards is laid out its own way
  { name: 'card-size', run: async a => (await import('./card-size')).cardSizeChecks(a) },
  // WORLD's Planisphere (#914): sidereal time and known skies, the window, the one red, drag, taps (the first one after
  // the worker's frames too), keys, the ease back, reduced motion, pure draws, the worker's frames, the frame time
  { name: 'planisphere', timing: true, run: async a => (await import('../world-planisphere')).planisphereChecks(a) },
  // the loading sign (#919): a card waiting on screen past the lead gets data-wait, its first dots data-drawn; a quick
  // card never waits, a ghost hands its wait on to its card, and the CSS delays add up and animate opacity only
  { name: 'wait-sign', run: async a => (await import('./wait-sign')).waitSignChecks(a) },
  // OPTICS darkroom (#917): the tones' order, fog, rocking, lifting (quick and first taps), the one red, the viewfinder's
  // frame on the next sheet, reduced motion, the frame budget
  { name: 'darkroom', timing: true, run: async a => (await import('../optics-darkroom')).darkroomChecks(a) },
  // the slow card pages (#794): Wind Tunnel traces its first fields in slices and asks for no warm-up while it draws;
  // Pinball's felt in one pass, the same points; Kintsugi asks for no warm-up while it draws, so a press never waits
  { name: 'slow-pages', ms: 4000, run: async a => (await import('./slow-pages')).slowPagesChecks(a) },
  // live cards ease off while a board card warms up for its first frame (#936)
  { name: 'warm-hold', run: async a => (await import('./warm-hold')).warmHoldChecks(a) },
  // GPU's Black hole (#932): the shadow's radius and the bending against the weak field, the JS against the IR, the
  // picture at three tilts, the one red, the drift's loop, drag, taps (the first one after the worker's too), keys, the
  // clump falling in, reduced motion, pure draws, the warm-up, the CPU frame against the plasma's
  { name: 'hole', timing: true, run: async a => (await import('../gpu-hole')).holeChecks(a) },
]

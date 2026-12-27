# Changelog

All notable engineering changes to Dot/480 are recorded here, newest first.
Format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/). Dot/480 is a personal website (https://matrix.reactopia.me, deployed from `main`), not a published package: there are no tagged or npm releases. From 0.14 on, an entry is one checkpoint (a GitHub milestone, see `docs/CHECKPOINTS.md`) and names its PRs; older entries are grouped by date, commit and PR. The visitor-facing notes live in the LOG tab (`src/changelog.ts`).

## 0.31 · 2026-12-27 · Three new cards (PRs #918 to #928)
Published 2026-12-27, between checkpoints, with no milestone of its own. WORLD, WORKSHOP and OPTICS get a card each, every board draws its cards at one size, a card's page has the site's menu, and a card whose first dots are late says so. Only the three new cards' goldens were added; no other golden moved
### For visitors
- **Planisphere** (`world-stars`, #914, #926): the brightest 221 stars of the HYG database (CC BY-SA 4.0) on a star wheel that turns with sidereal time, cut for 40°N or 35°S from the device's time zone. Drag turns the sky, a tap names a star on a clear plate, the arrows step an hour and Shift with them a day.
- **Ferrofluid** (`mat-ferro`, #916, #924): a pool that swells under a magnet and breaks into spikes on a hexagonal lattice past the critical field, lit as a black mirror. A hold switches the magnet on under the finger.
- **Darkroom** (`optics-darkroom`, #917, #925): the viewfinder's scenes come up in a tray, shadows first and highlights last, and fog when left in. A frame fired in the viewfinder is printed on the next sheet, as sharp as it was focused.
- **One card size** (#918): the hero, pair and dense boards are gone. CARD SIZE sets the columns of every board, and only FRAMES keeps wide cards.
- **Card pages** (#922): the boards' top bar with the tool dock, close at the right end of the card's own row, and Escape to go back.
- **Loading sign** (#919, #928): a card still blank 300 ms after it comes on screen shows a faint grid of unlit dots until its first frame. It covers boards, card pages, ALL's empty slots and views whose chunk is loading. The wait itself is no shorter; #929 has the queue work.
- **MAPLE** (#715, #921): the koi are no longer cut over the rocks' reflections.
### For contributors
- **Boards** (#918): `BoardMeta.density` keeps only `wide`, and one `--card-min` token with the CARD SIZE bounds sets the columns. The layout probe counts grid tracks, and the static page heads reserve the same space. Check `card-size.ts`.
- **Controls** (#926): `Control` takes `keyStep` and `shiftStep`, and `keyValue` a Shift flag. `src/engine/astro/sky.ts` has sidereal time, altitude and galactic coordinates after Meeus. Check `world-planisphere.ts`.
- **New cards' loops** (#924, #925, #926): each attract loop is a pure function of t that the sample worker draws until a visitor touches the card (`localState`). Checks `scripts/materials/ferro.ts` and `optics-darkroom.ts`.
- **Loading sign** (#928): `waitSign.ts` counts the first 200 ms in frames and `waitSign.css` the rest, so a card that draws within 200 ms never builds the sign and one that draws within 300 ms never shows it. The `first-dots` probe times every card's blank time. Check `wait-sign.ts`.
- **Card page** (#922): `escapeClose.ts` closes the page when nothing else takes the key. At 4x on a desktop the page does 73 to 94 ms more main-thread work as it loads, none of it in long tasks; phones are within noise.
- **Tried and dropped** (#915, #923, #927): a cloud chamber card on SCOPE was merged and taken out again the same day, before any release, so it has no retired-card entry.
- **First load:** 140.44 kB gz (budget 150).
- **Card tags** (#498): `world-stars`, `mat-ferro` and `optics-darkroom` are listed as added in 0.31.
- **Docs:** the run state at 0.31 (this PR).

## 0.30 · 2026-12-27 · Every tap counts (PRs #890 to #912)
Published 2026-12-27, between checkpoints, with no milestone of its own. Quick taps and keys are no longer lost on a slow device, a card's OPEN works in the first seconds after a board loads, and pages do less style work as they load. Sweep round 7 (#794) measured a build of main served on the runner, before most of these changes landed: 362 of 362 pages, none over a limit, and 3 pages over 100 ms of TBT (12 in round 6). No golden moved
### For visitors
- **Quick input** (#892, #906, #909): a press that starts and ends before the next frame now always counts. In 20 probe runs each, main lost fast digit keys on the calculator's page, a key that starts the lift on a busy page and a one-frame click on a calculator button (the last two under reduced motion) every time. All 20 runs of each pass now.
- **Opening a card** (#794, #891): a card's OPEN goes ahead without waiting for the menus to load. A pond card on a desktop at 4x CPU opens in about 0.75 s (3.2 s before).
- **Every page** (#794, #890, #908): less style work while a page loads. On a phone at 4x, #890 took /components/ from 292 to 157 ms and /desk/ from 145 to 105, and #908 took another 10 % or so off each.
- **Card pages** (#794, #707, #910, #911): at 4x on a phone, TBT went from 118 to 19 ms on sc-lathe and from 49 to 23 ms on light-sector. The kintsugi plate no longer freezes after a tap (longest frame 117 to 17 ms).
- **Going back** (#794, #907): Back to /physics/ on a desktop at 4x shows its cards in 459 ms (776 before), with one new 64 ms task as they land. A scene stirred for 10 s eases back without replaying the touch in one frame (1,265 steps to 22 on plankton).
### For contributors
- **Input** (#909): a reduced-motion game starts from the press it answers (`playFromPress`), a held key is timed at its event, a live card draws an undrawn press at once, and a button's release commits its press first (`commitPress`). Check `quick-press.ts`.
- **Stills** (#906): a card with `playing` or `localState` never gets an old still back by its frame key. Check `stateful-still.ts`.
- **Card open** (#891): `src/site/app/cardOpen.ts` opens a card before the command layer loads, and a second tap adds no second history entry. Check `card-open.ts`.
- **CSS** (#890, #908): no `:has()` argument in `src/` may match any node, `<html data-skin>` is gone, and `data-motion` is written only when it changes what the CSS shows. Checks `has-args.ts` and `root-restyle.ts`.
- **Worlds** (#907): the physics worlds and mirror's pond take `resume`, and a heal aims at a step the pristine run can reach within `RESUME_GAP` (`reach`). Checks `pond-resume.ts` and `scripts/physics.ts`.
- **Scenes** (#910): `warmScene` marches a still scene's G-buffer a row a slice before the first draw. Sector Light's attract loop draws in the sample worker until a visitor takes the boat or the pattern. Check `sweep-r7.ts`.
- **Kintsugi** (#911): `prepareKintsugi()` returns nothing while the plate is live, so a tap no longer stops the card's frames.
- **CI** (#905, #912): sweep-warm counts slices on a fixed clock, doubled titles reads cards under the pinned clock, the MCP headless check takes each state's own fewest dots as its floor, and a probe whose page hangs says why (`scripts/lib/hang.ts`). The browse probe's hang on ALL is still open.
- **Tried and closed** (#893): a first frame drawn at build time showed heavy cards 8 to 12 % sooner at 4x and made their pages slower overall, with 16 to 18 kB gz more HTML.
- **First load:** 139.66 kB gz (budget 150).
- **Card tags** (#498): no card was added or reworked on screen, so 0.30 lists no card.
- **Docs:** the run state at 0.30 (this PR).

## 0.29 · 2026-12-27 · Fewer files a page and quicker first draws (PRs #880 to #902)
Published 2026-12-27, between checkpoints, with no milestone of its own. A cold page view fetches about a third fewer files, five more cards open without holding up taps, and Back goes on from where you were. The CI sweeps no longer load the live site, whose free CDN allowance they had nearly used up. Live sweep round 6 (#794) found no page over a limit and 12 pages over 100 ms of TBT (13 in round 5). No golden moved and no card was added or reworked on screen, so the release lists no card tags. The fragments fold into this entry and the LOG tab (this PR).
### For visitors
- **Every page** (#794, #897): a first visit makes far fewer requests. Home went from 102 to 69, /mosaic/ from 91 to 64 and a card page from 91 to 69.
- **Card pages** (#794, #883, #895): Waterfall, Maple, Echo, Hat and Sector Light do their setup in slices before the first draw. On a phone at 4x CPU, TBT went from 94 to 15 ms on pond-waterfall, 55 to 21 on pond-maple, 180 to 32 on os-echo, 116 to 31 on sq-hat and 116 to 44 on light-sector.
- **Going back** (#794, #882, #889): Back to a board or ALL no longer forces a layout in the swap (at 4x, 60 to 5 ms for /pond/ and 33 to 3 ms for ALL; Back to /pond/ lands in 261 ms, 327 before). Pond scenes go on from where they were. On a desktop at 4x the longest task after Back to /pond/ went from 155 to 105 ms; on a phone it went up a little, from 78 to 82 ms.
- **Layout and names** (#794, #880, #887): a card page's footer paints in place on a computer, and the dotted name shows with the rest of the header on a phone.
### For contributors
- **Requests** (#897): the card runtime, the first-load code that the blog and lab share with the site, and the worker's board helpers each ship as one file (`scripts/site/chunking.ts`), and the manifest gets a day of cache. `scripts/site/requests.ts --check` caps the files per cold view. First load is 139.03 kB gz.
- **CDN budget** (#895, #896, #898, #902): the sweep measures a build served on the runner and has no schedule. Scripts reach the live site only through `scripts/lib/production.ts`, on a manual dispatch, at most 20 pages a run, and a probe's Chrome can't resolve the team's hosts. Check `production-loads.ts`. `cdn-usage.yml` reads the team's usage every day from `/v2/usage`, since the billing endpoint has no rows for a free Vercel team. It opens an issue at 50 % of 1M requests and fails at 80 %.
- **Hosted MCP server** (#894): `subscriptions/listen` gets its ack and closes. A tool call has a 9 s deadline and every other request 3 s, `maxDuration` is 12 s (30 before), and every request meets a limit of 120 a minute per network. Batches and string arguments are capped, and the browser page is cached on the CDN. `mcp/test/http.ts` covers it.
- **Canvas first draws** (#883): strips are sized by measured cost, the last rows draw in the blit, and the draw-speed probe (`src/widgets/drawSpeed.ts`) takes two reads before it trusts a fast one. The strip blit is in the lazy strip chunk.
- **DESK** (#881, #888): a card that enters on the main thread keeps its last whole frame through the reveal and masks a copy, so each reveal frame samples only its dirty cells. The calculator, label maker and typewriter build their key caps on their first frame. /desk/ went from 19 to 15 ms of TBT at 4x with #888.
- **Sampler** (#884): every DotBuffer has one object shape from birth, the inner loops make no call per cell for in-range values, and a lattice pass works out its geometry once. Pixels are the same. Most pages measured within noise. Check `sampler-cold.ts`.
- **CSS** (#880, #885): the render-blocking sheet takes Tailwind's preflight only and went from 15.71 to 14.22 kB gz, with the cap at 14.8. The card page's desktop frame is in first-load CSS. Checks `first-load-css.ts` and `card-frame.ts`.
- **React startup** (#886): the bars render a second time only when they held parts back, and a phone's card page renders its footer once the card is up. Check `shell-startup.ts`.
- **Navigation** (#882, #889): the scroll goes back before the swap, with room for it on the root. Back to a board renders the cards near the window first. `worldAt` takes `resume`. Check `pond-resume.ts`.
- **Static heads** (#887): the phone heads carry the page's dot name as SVG at each wrap a phone can reach, picked by container queries. Check `static-name.ts`.
- **Dependencies** (#899, #900, #901): tsrs 7.1.0, vite 8.4.5, @vitejs/plugin-react 6.4, oxlint 1.99, posthog-js 1.467.7, zustand 5.1.1, @babel/core 7.29.21 and postcss-selector-parser 7.2.1.
- **Card tags** (#498): no card was added or reworked on screen, so 0.29 lists no card.
- **Docs:** the run state at 0.29 (this PR).

## 0.28 · 2026-12-22 · Lighter first renders and steadier pages (PRs #841 to #878)
Published 2026-12-22, between checkpoints, with no milestone of its own. Every page starts with less script and a smaller stylesheet, board pages draw their shell and dot name with far less work, MIRROR and DESK run cheaper live frames, and Back to a board is quick again. Live sweep round 5 (#794) found /mirror/ at 16 ms of TBT (301 in round 4) and 13 pages over 100 ms (18 in round 4); its one page over a limit, a 0.011 layout shift, is fixed here. No golden moved and no card was added or reworked on screen, so the release lists no card tags. The fragments fold into this entry and the LOG tab (this PR).
### For visitors
- **Every page** (#794, #860, #872): the app's startup script does far less before the page can respond (on a phone at 4x CPU, 45 to 57 ms on card and board pages and 189 ms on home before, 17 to 24 ms after), and the stylesheet every page waits for is about a fifth smaller.
- **Board pages** (#794, #861, #866, #871): the page shell's first render no longer forces a layout, the bars draw fewer nodes, and the board name in dots comes from the build. On a phone at 4x, TBT on /world/ went from 193 to 122 ms with #861 and then from 22 to 0 ms with #871, on /squares/ from 236 to 155 ms and on /audio/ from 214 to 129 ms; ALL and /dashboards/ went from about 45 to under 10 ms.
- **MIRROR and DESK** (#794, #865): unchanged frames are no longer drawn again, and DESK's idle tools draw off the main thread. At 4x, /mirror/ went from 222 to 66 ms of TBT and /desk/ from 164 to 107 ms.
- **Card pages** (#794, #862, #863, #869, #874, #876, #878): Vision Camera, Hand Pond, Idle, the Cinema posters, the koi pond, the MOSAIC photos, Reaction-Diffusion, the Viewfinder, Flame, Stack, Arctic and Torch do their one-time work before their first draw, and dense cards draw their first frame in strips. lock-idle went from 200 to 13 ms of TBT at 4x, the four Flame, Stack, Arctic and Torch pages from about 65 to under 10 ms, pond-maple from 104 to 57 ms.
- **Opening and going back** (#794, #870, #875): Back to a board shows it at once and the card flies home to its place again (670 to 254 ms on a phone at 4x, 528 to 92 ms at 1x), and opening a card from a category or ALL waits a little less.
- **Layout** (#794, #877): a card page no longer nudges its side panel down when the card's name takes two lines.
### For contributors
- **Entry module** (#860): the theme and motion writes wait a task, bitmap font, hero faces, Bayer and tag tables and the saved stores build on first use, four card-only imports left the entry (19 modules), and React mounts one task after the module evaluates. First load went from 144.44 to 136.94 kB gz. Check `scripts/verify/entry-eval.ts`.
- **Shell** (#861, #866, #871, #877): board tabs, DotName, ALL, category pages and the canvas backing scale read sizes only in ResizeObserver callbacks; the bars draw each glyph as two paths and leave hidden parts for after the first paint; the build puts each page's dot name, at every wrap, in its head as JSON, drawn through the pipeline; DotName's first wrap comes from its box's CSS width at the window width (`dotNameBox.ts`, media queries, no `innerWidth`). Checks `shell-layout.ts`, `shell-render.ts`, `dot-name.ts` (340 names, 491 wraps, both schemes) and `dot-name-box.ts` (every width from 320 to 1920 px).
- **Card pages** (#862): the hidden crawlable block sits off-screen with `content-visibility: auto` at phone width; a time-of-day card's facts are sampled in the worker or in idle slices, except the five cards whose fields read a live raster, which draw and sample in one slice. Checks `follow-facts.ts` and `static-copy.ts`.
- **Live frames** (#865): the worker answers `{ kind: 'same' }` for an unchanged stable frame and the main thread skips it, `mirror-camera` and DESK's idle tools draw in the worker, DESK and MIRROR get typed cells and dirty bands, and the Canvas path drops `closePath` (fill only). Check `live-frames.ts`.
- **Strips** (#874): a dense still or a heavy live first frame rasterizes in up to four strips on an `OffscreenCanvas` and blits in one pass, only when a measured probe says the draw is slow (never at 1x-class speed); `canvasBands` is a lazy chunk. First load is 139.17 kB gz. Check `canvas-bands.ts`.
- **Warm-ups** (#863, #869, #876, #878): `prepare` slices for the cards above, with new sliced engine runs (`chaosGameRun`, `tetrisRun`, `aztecRun`) that the one-go paths now use. Check `sweep-warm.ts`.
- **Navigation** (#870, #875): the scroll hold pauses until a view transition's update, a hold at the top reads no layout, the tapped control blurs before the swap, the place behind a card swaps at once, and grid cards share one entrance timer. Keeping ALL mounted behind a card page was tried and dropped (#707). Checks `open-swap.ts` and `enter-timer.ts`.
- **CSS** (#872): the palette, sheets, tools, ABOUT, the code box and the board grid load their CSS with their chunks; the render-blocking sheet went from 19.83 to 15.64 kB gz and `size.ts` caps it at 16.5.
- **Checks** (#857, #864, #867, #873): verify groups no longer leak card state into later groups (`glyphs` draws pure frames, arcade bests are dropped, MOTION's `loopAge` writes nothing on a pure frame, the workshop caches count a peek as a use, the E5 scorecard undoes its pause), and `group-order` replays each case. The `card-time` probe takes 47 to 78 s instead of up to 163 s. #857 is closed.
- **Dependencies** (#841, #842, #868): tsrs 7.1.0-rc.5, @types/node 25, TypeScript 7.1.2, vite 8.4.4 on rolldown 1.5.1, posthog-js 1.467, oxlint 1.98, tsx 4.23.16.
- **Card tags** (#498): no card was added or reworked on screen, so 0.28 lists no card.
- **Docs:** the run state at 0.28 (this PR).

## 0.27 · 2026-12-21 · Quicker pages and a tidier codebase (PRs #827 to #858)
Published 2026-12-21, between checkpoints, with no milestone of its own. Card pages, category pages, ALL and the heavy boards answer taps sooner while they load, the MIRROR cameras draw off the main thread, and first load is about 7 kB gz lighter than at its peak. DotCanvas, five boards and the biggest scripts are split by concern. The weekly live sweep (#794) now finds no page over a limit, down from 3 of 362 at the start of the round. No golden moved and no card was added or reworked on screen, so the release lists no card tags. The fragments fold into this entry and the LOG tab (this PR).
### For visitors
- **Card pages** (#794, #846, #851, #858): on a phone the card shows first and the side panel follows in slices. Opening a card from a board or ALL draws the card in the tap's frame. Cards with a warm-up show 100 to 150 ms sooner on their own page at 4x CPU.
- **ALL and the category pages** (#707, #794, #830, #850, #854): ALL scrolls smoothly with every card listed, and taps on DASHBOARDS, ART and UI KIT wait far less while cards fade in. The worst tap on DASHBOARDS at 4x CPU went from about 140 ms to 63 ms.
- **Heavy boards** (#794, #839, #847, #849, #855): SQUARES, MIRROR, LEVELS, PHYSICS, HEAL, WORLD TREE, LIGHT, WORLD and the EV Charge, Mountain Trail and Silhouette cards hold up a phone less while they load.
- **MIRROR** (#794, #845, #848): with the camera on, Mirror and Shadow read and draw each video frame in the sampling worker. With it off, Shadow draws off the main thread and Mirror no longer redraws in full right after it shows.
- **GPU cards** (#794, #853): their first frame no longer holds the page while the browser sets up WebGL or draws them without it.
- **Big cards and games** (#707, #794, #828, #829): Pond Maple and Mirror draw their first frame in short row bands, Mirror's live dots follow its size curve like its still, and PINBALL plays its demo loop off the main thread.
- **Blog and ABOUT** (#707, #833): in Chrome they open at once when you rest the pointer on a link first.
### For contributors
- **DotCanvas** (#76, #827, #838, #844): the hand-kept effect deps are audited (a stale closure fixed with an Effect Event, every kept lint skip has a reason), the file is split into its view hooks, renderer choice, transients, canvas draws, static frames and live frames, and the React Compiler now compiles DotCanvas, `useCanvasDraw` and the view hooks. `useLiveFrames`, `useStaticFrames` and `useTransients` stay uncompiled: compiling them measured as noise for 1.9 kB. `scripts/verify/compiler.ts` pins the split.
- **First frames** (#794, #828, #853): a live card that lights over 4,000 dots samples its first frame in row bands (`sampleLayersSteps`, `renderBufferSteps`, `src/widgets/slices.ts`). GPU fields count every cell of their window in that estimate. WebGL2 programs compile without a wait (`src/engine/renderer/webgl/programs.ts`, `KHR_parallel_shader_compile` when offered), and the loader sets up the context a task early. Mobile Lighthouse TBT on `/widget/gpu-starfield/` went from 262 to 0 ms.
- **Card pages** (#794, #846, #858): on a phone's cold load the page commits its top bar and card, then mounts `CardRail` in a transition while the static rail copy holds its words. In-app opens do the same; desktop cold loads and PREV / NEXT keep one commit. The facts table and like count group digits with `grouped()` (`src/lib/grouped.ts`): the first `toLocaleString` call cost 35 to 44 ms at 4x. Checks in `scripts/verify/card-first-render.ts`.
- **Warm-ups** (#794, #839, #847, #849, #851): work that ran when a board chunk loaded now runs on first use, and big lead-ins run in `prepare()` slices before the first draw (PHYSICS, HEAL, WORLD TREE, EV Charge, Mountain Trail, Silhouette). `prepare` gets `at`, the clock time the first live frame draws at, and a card alone on its page runs its slices ahead of other queued work with `scheduler.yield()`, stepping aside while input is pending. SQUARES takes the test portrait from its own module, `mirror-portrait.ts`, and no longer loads the MIRROR board. Checks in `scripts/verify/board-load.ts`.
- **Grid cards** (#794, #830, #850, #854): ALL and category pages skip off-screen slots with `content-visibility: auto`, sized from the column count (`categoryCols.ts`). Grid cards take turns drawing (`boardOrder`). Dense static cards take their entrance from the sample worker with a reveal buffer cache, racing a banded preview while a cold worker boots. Pages of light cards (`/components/`, `/ui-kit/`) stay off the worker. Checks in `scripts/verify/static-entrance.ts` and `all-rows.ts`.
- **Camera cards** (#794, #845, #848): a camera card keeps its plain layers until its camera is live or its mic is on (`src/components/cardFeed.ts`). Live frames go to the worker as a transferred `VideoFrame` or `ImageBitmap`, dropped while the worker is busy, with a main-thread fallback. Hand Pond stays on the main thread. On CI's fake camera at 4x, mirror-camera went from 12.2 to 1.3 ms of main-thread time a frame. Verify group `camera-feed` and the `camera-worker` probe.
- **WORLD** (#794, #855): DAY AND NIGHT works out its share of land in daylight in one pass, the same to the bit.
- **First load** (#852): the card input layer (`useControlInput`, `ControlOverlay`, the control math) is two lazy chunks that boards wait for and card pages preload. First load went from 149.45 to 142.27 kB gz; pages with cards fetch about 1.75 kB more in 2 more requests. `size.ts --check` fails if the layer returns to first load or spreads past 2 chunks.
- **Dense card GPU draw** (#707, #843): `card-time --gl` draws a card through the WebGL2 renderer and compares it with the Canvas fill. On CI's SwiftShader it was slower and moved sq-ammann's edge pixels by up to 110 levels, so sq-ammann keeps its Canvas draw and #707 item 14 waits for the owner.
- **Splits and types** (#76, #832, #835, #836, #856): LEVELS, MOSAIC, COMPONENTS and PHYSICS are one module per card family; `scripts/editor.ts`, `editor.css`, the editor and Studio `doc.ts` and `gridSampler.ts` are split by concern; no hand-written file is over 500 lines. 34 of 37 `as unknown as` casts are gone and `scripts/site/casts.ts` fails a new one without a `// cast:` reason.
- **MAKE** (#18, #831, #837): bindings drive data keys and layer positions from an LFO, the clock, the pointer or the live fixtures (editor document v4), prototype mode works on a phone, and the ANIMATE tab gets a timeline strip. MAKE is off by default, so the LOG leaves this out.
- **CI** (#825, #834): each PR run re-runs one job its pass marker would have skipped, and fails naming the job and key if it no longer passes. #825 is closed.
- **Prerender** (#707, #833): speculation rules prerender the blog and ABOUT on hover; a prerender runs no analytics, TRENDING read or idle work until it is shown.
- **Card tags** (#498): no card was added or reworked on screen, so 0.27 lists no card. With 0.27 current the floor is 0.26, so FLOW's 0.25 UPDATED tag expires.
- **Docs:** the run state at 0.27 (this PR).

## 0.26 · 2026-12-18 · Game loops in the worker and quicker taps (PRs #822 to #824)
Published 2026-12-18, between checkpoints, with no milestone of its own. The game cards draw their demo loops off the main thread, the kintsugi plate answers a tap sooner, and the help sheet shows on its first frame on a slow CPU. No golden moved and no card was added or reworked on screen, so the release lists no card tags. The fragments fold into this entry and the LOG tab (this PR).
### For visitors
- **Game cards** (#707, #824): STACK, LANDER, LOCK-ON, KNOCK, HOPLINE and POISE play their demo loop off the main thread, so LEVELS and ARCADE scroll and respond more smoothly while nobody plays.
- **Kintsugi, Hand Pond and Mirror** (#707, #823): a tap on the kintsugi plate answers sooner, the Hand Pond card opens with fewer stalls on a phone, and the Mirror portrait no longer stalls a frame on its first blink.
- **Help sheet** (#817, #822): on a slow phone or laptop, the sheet's top shows on the first frame after you open it.
### For contributors
- **Game workers** (#707, #824): STACK, LANDER, LOCK-ON, KNOCK, HOPLINE and POISE draw their attract loop in the sampling worker (`localState`) and stay on the main thread only for a game in play or a stored best, as CREST does since #818. LANDER's attract frame at 4x CPU went from 11.84 to 1.18 ms on the main thread. `scripts/verify/game-worker.ts` checks that the worker's frames match.
- **#781 leftovers** (#707, #823): a kintsugi tap reads a warp grid baked ahead (`fractureWarpSteps`), lights only the square round the impact until the cracked relief bakes in the background (`ambientOcclusionIn`, `normalRasterIn`), and bakes its mended relief ahead. `mirror-pond` builds its koi scene with `koiPondSteps`. `mirror-camera` warms up through `halftoneSteps` and row slices and bakes its blink still in the background. All frames match before and after (goldens, `board-first-draw.ts`, `workshop-first-draw.ts`). The camera's first draw still runs as one long task; a worker-drawn first frame is the next step.
- **Help sheet** (#817, #822): the sheet asks for its peek frame in a layout effect, so the first frame after it mounts shows its panel at any CPU speed. `open-speed` checks that in frames and prints the runner's CPU and each open's gap from DOM to frame. #817 is closed.
- **Card tags** (#498): no card was added or reworked on screen, so 0.26 lists no card under `ADDED` or `UPDATED`. `scripts/verify/fresh.ts` now accepts a release that lists no card, and still fails one that opens an empty list. With 0.26 current the floor is 0.25, so FLOW's 0.24 NEW expires and it shows UPDATED until 0.25's tags expire.
- **Docs:** the run state at 0.26 (this PR).

## 0.25 · 2026-12-17 · FLOW's pairs and lighter boards (PRs #814 to #820)
Published 2026-12-17, between checkpoints, with no milestone of its own. FLOW gets a new loop, and WORKSHOP, LEVELS, ALGORITHMS and the DASHBOARDS page block a phone less while they load. Two probes stop failing at random. Goldens moved only for FLOW: its two keys in `goldens/pond.json` changed, and no other card's hash moved. The fragments fold into this entry and the LOG tab (this PR).
### For visitors
- **FLOW** (#812, #814): the two pairs stay apart. Each pair fuses, rides round the tank and parts again at the end of the loop, so the tank no longer turns into one striped body from about 28 s. The loop is 60 s, up from 50, and the caption reads 355, up from 350. The tap, the drag and the heal work as before.
- **WORKSHOP and the koi pond** (#781, #815): the plate, the snowflake, the frost fern and the koi pond build in small steps before their first frame. Mobile TBT in Lighthouse on `/workshop/` went from 380 to 50 ms, and on the koi card's page from 100 to 30 ms.
- **LEVELS and ALGORITHMS** (#781, #818): mobile TBT in Lighthouse went from 898 to 168 ms on `/levels/` and from 619 to 12 ms on `/algorithms/`. An animated card that is off screen when its entrance would start skips it and shows its settled frame.
- **DASHBOARDS** (#794, #819): a static card with over 4,000 dots fades in from the sample worker, so the DASHBOARDS page stays responsive while its top cards appear. The AMMANN card page warms up before its first draw.
### For contributors
- **FLOW** (#812, #814): `pond-flow` gets a still rock in the middle of the tank (an affinity well as deep as the walls, 10 cells across), a new layout of four creatures in two pairs that each hold 80 or more mass, a 60 s loop and a two-stage seam of 7 s. The white pair fuses at about 10 s and the red one at about 18 s, and the reduced-motion still moves to 19 s. `scripts/life-flow.ts` adds two checks over the loop, sampled once a second: the body count (never one body) and a grid-stripe share that fails above 0.3 (the new loop's worst is 0.25, the old one's 0.37). Mass drift through the loop is 2e-7, and a tap still adds exactly 40.
- **WORKSHOP and koi** (#781, #815): `stepAmbientOcclusion`, `fractureSteps`, `reiterSteps` and `koiPondSteps` run the one-shot bakes in slices and match them bit for bit, and the one-shot bakes now run through them. `mat-kintsugi`, `mat-frost`, `mat-ice` (on #818's `dlaSteps`) and `pond-koi` warm up in time-budgeted `prepare()` slices through `warmSlices` in `src/widgets/warm.ts`, about 4 ms a task. Kintsugi bakes the slot 3 s ahead on live frames, so the next break no longer bakes inside a frame. `prepareDeps` in `staticFrame.ts` restarts a card's runner when it needs one again, `lru()` gets `peek()`, and kintsugi and ice are marked `mainThread: true`, since the worker build stubs both out. `scripts/verify/workshop-first-draw.ts` checks it all.
- **LEVELS and ALGORITHMS** (#781, #818): `algo-stipple`, `algo-collapse` and `algo-aggregate` build in `prepare()` slices of about 8 ms. `stipple()` gains `warm(k, budget)`, and `wfcSteps` and `dlaSteps` are generator forms of `wfc` and `dla`, with the same output bit for bit. CREST's attract loop draws in the sampling worker (`localState` instead of `mainThread`). Most of `/levels/` was an off-screen card playing its 420 ms entrance on the main thread: an animated card that is off screen when its entrance would start now skips it (`skipsEntrance`). `board-first-draw.ts` checks each piece.
- **Static entrances** (#794, #819): for a static card with over 4,000 visible dots, the sample worker samples and draws each reveal frame and the main thread copies the bitmap. Lighter cards keep the old path, so home and ALL don't start the worker before their first paint. `sq-ammann` builds its tiles and its loop's first step in `prepare()` with `warmChain`. In `perf-ab` at 4x CPU, `/dashboards/` went from 41 to 21 ms of TBT and the `sq-ammann` page from 334 to 272 ms. `/dashboards/` and `/mosaic/` now fetch 24 kB gz more JS while loading, for the worker.
- **IR worker** (#807, #820): the IR sandbox worker gives a program 150 ms a frame (`IR_COLD_MS`, less what its batch already used, and never under 50 ms) until it has run `IR_WARM_STEPS` (2^20 steps, about one 144 by 144 plasma frame) in that worker, since those frames run before the engine has optimised it. After that it gets 50 ms, so a program that really needs more still pauses. The main-thread guard doesn't change. Only MAKE · CODE runs programs in the worker, and MAKE is off by default, so the LOG leaves this out.
- **Probes** (#807, #816): a plasma pause in `ir-worker` or a missed palette or help budget in `open-speed` gets two more tries in a fresh browser or load, and fails on two of three. The worker's frame-time check compares the 75th percentile of alternating windows, since the median mixed cheap draws with full plasma frames. The budgets are unchanged. With #820, `ir-worker` passed 10 of 10 on three repeat runs across both runner images.
- **Card tags** (#498): no card was added. `pond-flow` is the only card whose golden moved, so it goes under `UPDATED` `'0.25'`. It still shows NEW while its 0.24 add is inside the window, and UPDATED after that until 0.25's tags expire. `scripts/verify/fresh.ts` now accepts a release that lists cards under `UPDATED` only, and still fails one that lists none. With 0.25 current the floor is 0.24, so the 0.23 tags expire.
- **Docs:** the run state at 0.25 (this PR).

## 0.24 · 2026-12-16 to 2026-12-17 · FLOW and lighter loading (PRs #808 to #811)
Published 2026-12-17, between checkpoints, with no milestone of its own. It adds one card, FLOW on POND, and cuts the time heavy boards and blog posts block a phone while they load. Goldens moved only for FLOW: it added two keys to `goldens/pond.json` and no other card's hash changed. The fragments fold into this entry and the LOG tab (this PR).
### For visitors
- **FLOW** (#669, #810): a new POND card. Four soft creatures drift round a tank, fuse into one body and split again, and their total mass holds. A tap adds mass, and 5 s after the last input the tank heals back to its own total over 4 s.
- **Heavy boards** (#781, #811): FRAMES, GPU, MIRROR, LEVELS, SCENES, the PLAY and DASHBOARDS pages and the X-RAY BELT card page block the main thread far less while they load. Mobile TBT in Lighthouse went from 950 to 50 ms on `/frames/` and from 810 to 50 ms on `/play/`. Under reduced motion a card keeps its last frame while it warms up a new one.
- **Blog posts** (#803, #809): a post's main content shows in about 1.0 to 1.2 s on mobile in Lighthouse, down from about 1.5 to 1.7 s, and a tap on THEME before the page has loaded opens it.
- **Site fixes** (#804, #808): a card opened from far down ALL on a phone starts at its top, category pages end with HOW IT WORKS and NEXT CATEGORY, a card row keeps one gap between its name and board on touch, ALL gives its card count once, and ABOUT's credit line no longer pushes the page down on desktop.
### For contributors
- **FLOW** (#669, #810): `pond-flow` runs Flow-Lenia (the 2023 paper) on a 64 × 64 grid on the CPU, at 36 steps a second in a 50 s loop. `src/engine/life/fft.ts` does the convolutions, `flowLenia.ts` the kernels, growth, flow and reintegration tracking, `flow.ts` the tank with walls, a slow current and one creature's matter tagged red, and `flowHome.ts` closes the loop by moving the mass home, so the mass holds there too. It is the last card on the board, so no other card's number moves. `scripts/life-flow.ts`, a new verify group, checks mass (error at most 1.7e-7 over 2000 steps), call order, input and step time, and the `life` probe compares a Chrome state hash with Node's. From about 28 s the fused body breaks into stripes along the grid, and #812 holds the fix for later.
- **Heavy boards** (#781, #811): live `enter` reveals sample in the worker (`revealBuffer` in `engine/motion/reveal.ts`, an optional `reveal` in `SampleRequest`), `narrowForm` presets dispatch there too, and worker replies carry a request sequence (`createReplyGuard`) so a late reply is dropped while a backward clock seek still applies. `WidgetPreset.localState` marks cards whose state stays on the main thread. Heavy tables build lazily or in chunked `prepare()` warm-ups (`stepBlueNoise` in `halftone/mask.ts`, the FRAMES lens, fog, glass and cloud tables, the koi pond on MIRROR, `lv-vault`'s rows, X-RAY BELT's bag density), and `gridSampler` reads `Field.cells.tones` and `Field.cells.inks` directly. The warm-up helpers move to `src/widgets/warm.ts` with `warmChain`. Under reduced motion `keepStaticCanvas` and `staticFrameView` hold the last frame while `prepare()` runs again. `scripts/verify/board-first-draw.ts` checks each piece. `/workshop/` (550 ms), `/levels/` (360 ms) and `/algorithms/` (390 ms) still block for over 300 ms, so #781 stays open.
- **Blog posts** (#803, #809): a built post's scripts start once its top is on screen, and the page, the article's chunk and its text come in one burst (`src/blog/main.tsx`, `app.tsx`, `load.ts`), drawn in a transition. THEME opened on the built bar stays open when React takes over (`BarTheme.tsx`). The Field IR cookbook has its first program in the HTML (`IrFrame.tsx`), and live cards in posts warm up in slices through `WidgetPreset.prepare`: `/blog/living-matter/` went from 392 to 156 ms of TBT.
- **Site fixes** (#804, #808): a touch that lands before a scroll hold's first frame no longer cancels it: it takes the first scroll step and then ends the hold (`scripts/verify/history.ts`, the nav probe's `top-card-again`). A card row's name is as wide as its word, with 44 px tap areas kept. Category pages end with HOW IT WORKS and NEXT CATEGORY in the app and the static HTML (`dead-ends.ts`). ABOUT draws its credit in its first commit (desktop CLS 0.024 to 0, `front-heads.ts`). The server Lighthouse audits a build on answers the trending read with an empty list, which had cost every page 4 points of best practices (`scripts/likes/trending.ts`). Screenshots take an `end` option to reach the foot of a long page.
- **Card tags** (#498): `pond-flow` is under `ADDED` `'0.24'`. No existing card's golden moved, so `UPDATED` gets no 0.24 line. With 0.24 current the floor is 0.23, so the 0.22 tags expire.
- **Docs:** the run state at 0.24 (this PR).

## 0.23 · 2026-12-09 to 2026-12-16 · sixteen cards, categories and faster pages (PRs #616 to #805)
Published 2026-12-16, between checkpoints, with no milestone of its own. It adds sixteen cards, redraws four, groups the boards into seven categories and hosts the MCP server on the site. Most of the rest is loading speed: the live Lighthouse sweep of 2026-12-16 reads about 0.9 s of mobile LCP on most card and board pages. Goldens moved only for those twenty cards: each new card added keys to its own board's file, and `light-on-air`, `sq-ascii`, `watch-steps` and `watch-faces` changed on purpose. The fragments fold into this entry and the LOG tab (this PR).
### For visitors
- **DESK** (#618, #673, #625, #686): a printing adding machine, a label maker and a typewriter join the printer. The keyboard works on all three.
- **STACK and LANDER** (#653, #658): two one-button games on LEVELS.
- **WATERFALL** (#634, #639): a pixel-art waterfall in 8 frames on POND, after a tutorial by solutionb.
- **MAPLE** (#715, #728): two POND cards copy "Koi Beneath the Maple" by @BeyondTheBoxCN pixel for pixel, in full colour and in greys, with the three koi swimming.
- **HAND POND** (#22, #694, #637, #720): a koi pond on MIRROR that follows a hand on camera and splashes at a clap. A dotted hand and TAP CAMERA show until the camera is on.
- **GRUMP and BOBBLE** (#661, #664): two new FACES.
- **Pickers** (#652, #657): a range slider, a select menu and a date picker on COMPONENTS.
- **SANKEY** (#674, #677): a month of a home's energy as bands of dots on CHARTS.
- **VOICE NOTE** (#668, #671): play, pause and replay icons on MICRO MOTION whose dots fly from one shape to the next.
- **Categories** (#724, #788, #725, #790): UI KIT, DASHBOARDS, DEVICES, LIVE, PLAY, ART and LAB, each with its own page.
- **ALL** (#689, #691, #693, #707, #719, #721, #712, #743, #701): a new order every day, SHOW MORE under the first page, and a way back from a card that keeps the filters, the open pages and the scroll.
- **TRENDING** (#690, #742): the week's most liked cards carry a tag.
- **MCP** (#624, #627): the server is hosted at `/mcp`, with a setup guide on the blog.
- **Card pages** (#540, #623, #633, #676): Try, How it's made and Read lines.
- **Blog** (#619, #654, #692, #622, #659, #718): three posts, and an index in four groups.
- **Menus** (#682, #683, #753, #642, #701, #705, #723, #726, #759, #647): search, help, THEME, DISPLAY and card menus open sooner, search results sit under headings, and Escape closes DISPLAY from its first frame.
- **Loading** (#617, #626, #643, #644, #650, #651, #752, #757, #758, #764, #765, #771, #772, #777 to #780): text shows sooner on phones, cards open faster, heavy boards hold the page up less, and Back from another site is instant.
- **Wallpapers** (#678, #680, #679, #695): a plain background with no label by default, and a card you can move and resize.
- **Card fixes** (#696, #697, #698, #699, #684, #736, #641, #711, #716, #714, #727, #717, #737, #645, #740): the koi pond's moon, Galton's counts, hover halos, doubled titles, steady gauges, whole tape lines on the calculator, and a last WATCH card that steps through its faces.
- **Scrollbars** (#681, #730): thin and quiet across the site.
### For contributors
- **DESK** (#618, #673, #625, #686, #641, #645): `desk-calc` and `desk-label` share press reading and a cell raster in `desk-kit.ts`. `desk-typewriter` keeps strokes, their queue and the demo as pure functions in `desk-type.ts`, and `scripts/desk-typewriter.ts` checks strikes, backspace, the bell and return, the queue, RED and the text field. All three keep their state on the main thread and draw it unchanged on a pure draw. The calculator drops a tape line once its top row rolls past the paper's edge, and the typewriter drops the sites the card would cut at the margin.
- **LEVELS** (#653, #658): `lv-stack` and `lv-lander` are pure sims in `src/game/mini` run by the arcade session, with scene helpers in `levels-kit.ts` and checks in `scripts/levels-play.ts`.
- **POND and MIRROR** (#634, #639, #715, #728, #22, #637, #694, #720): `pond-waterfall` paints 8 frames of a 144 × 132 scene at one card cell a pixel and picks the frame from t at 10 fps. `pond-maple` and `pond-maple-mono` draw the reference at one dot a pixel from palette data, with the koi cut out over a clean floor. `Layer.inks` lets a full colour picture bring its own palette, and `scripts/verify/pond-maple.ts` holds both cards to the reference. `mirror-pond` runs Horn-Schunck optical flow on 48×44 luma (`src/vision/flow.ts`) and mic onsets (`src/audio/onset.ts`, `src/media/mic.ts`) into the koi world as live-only `FrameInput.pokes`, checked in `scripts/life-xl.ts`. Its rest state is in `mirror-pond-rest.ts`, and `scripts/verify/mirror.ts` keeps it apart from `pond-koi`.
- **FACES** (#661, #664, #729, #732): `face-grump` and `face-bobble` are new `Character` entries with per-eye resting lids and an idle caption by hour, checked in `scripts/verify/faces.ts`. `faces-kit` writes out the superellipse powers, uses square roots for `Math.hypot`, skips sites a head distance table puts off the head and keeps each site's dither hash between frames. GRUMP draws about 40% faster with the same pixels.
- **COMPONENTS** (#652, #657): `ui-range`, `ui-select` and `ui-date` in `components-pickers.ts`. A control's drag `map` gets the card's data at press as a fourth argument, so the range pins stop at each other and the select's list answers only while it is open.
- **CHARTS** (#674, #677, #697, #716): `chart-sankey` on a new engine module (`src/engine/charts/sankey.ts`: layout, filled ribbons on the card grid, pulses, node picking). `chartCard` passes its motion clock to cards, marks can be whole card cells (`Mark.cells`), and checks are in `scripts/charts-sankey.ts`. Galton's count stops a row under the bottom pegs, and the balls, dividers and focus ring behind it give way, checked cell by cell in `scripts/charts-galton.ts`.
- **Dot migration** (#668, #671): `src/engine/migrate/transport.ts` pairs two dot sets exactly (Hungarian) up to 200 dots and by sliced transport with block refinement above that, with split or fade for unequal counts and allocation-free frames. `mo-voice` uses it and `scripts/transport.ts` checks both.
- **Reworks and card fixes:** `watch-faces` picks its face from t (4.5 s a face, a hashed dot dissolve between them) until the first tap or key, then holds the one picked (#740). `watch-steps`, `light-on-air` and `sq-ascii` drop a label row that repeated their own text, and `scripts/verify/doubled-titles.ts` fails when a card draws its header's word again without a listed reason (#699, #727). The koi scene's night moon is a disc at its place on the arc (`moonDisc`, in both looks), and a `pond-moon` check fails on any long vertical run of bright dots at night (#696, #711). `caseShape()` gives the watch switcher the current face's outline for hover and focus (#698, #714). The `ir-dial` and `dash-gear` control boxes cover their halo's outline, halos near the card edge drop the sites the card would cut, and `scripts/verify/halo-fit.ts` checks every card (#736, #737).
- **Gauges** (#684, #717): drag hysteresis in `engine/interaction/controls.ts`, pinned `dialMap` dead zones, elapsed time clamped at zero in `engine/motion/spring.ts`, and active drag keys snapped on DotCanvas and mountCard. First-load chrome helpers split into `widgets/chrome.ts`.
- **Card tags** (#498): `src/widgets/freshReleases.ts` lists the sixteen new cards under `ADDED` `'0.23'` and the four redrawn ones under `UPDATED` `'0.23'`, both read from the goldens diff since 0.22. With 0.23 current the floor is 0.22, so the 0.21 tags expire.
- **TRENDING** (#690, #742, #749): a card like also counts toward a per-day bucket (UTC day, kept 9 days, inside the like's own capped commit). `GET /api/likes/trending` answers the top 4 cards with at least 3 likes over 7 days from a 10 minute CDN cache. The site reads it once when idle and keeps the last list in `localStorage`, and mobile-core's first-load check allows its lazy chunk.
- **Hosted MCP** (#624, #627): Streamable HTTP, stateless, `mcp/src/http.ts` bundled into `api/mcp.ts` at deploy, with per-network and daily limits on the likes' Upstash store. `server.json` lists it in the MCP Registry. The guide checks each app's setup against its vendor's docs.
- **Categories** (#724, #725, #788, #790): `src/widgets/categories.ts` drives the picker's tabs, the category pages, their static HTML, sitemap entries, breadcrumbs and a group in the command menu. `/live/` and `/lab/` keep their pages, so those categories live at `/live-data/` and `/experiments/`. `.board-title` is one rule for every page, `scripts/verify/board-head.ts` fails when a page restyles it, and the `static-head` probe compares each title's computed style with a board page's.
- **ALL and history** (#689, #691, #693, #707, #712, #719, #721, #743, #701): the daily order is dealt per local date from today's card's seed (`src/components/browse/order.ts`), with probes, goldens and the build on the fixed order. The grid pages in whole rows (8 rows, 12 cards at least). The page count, group tab, card origin and hop count ride in each history entry, so the back pill goes back that far. Back to ALL or a category swaps in place with no view transition and no 450 ms card wait. Checks are in `scripts/verify/history.ts` and the nav probe.
- **Menus** (#682, #683, #701, #705, #723, #726, #753, #759): menu panels load through a direct module cache (`src/hooks/warmComponent.ts`) in place of `React.lazy` and `Suspense`, which skips React 19's 300 ms fallback hold. Idle warming is split across tasks, the palette's first frame holds 16 rows, and `[data-under-layer]` replaces a global `html:has()` blur rule. The palette and the shell read the static catalog and card names, so they load no board chunk. Result rows sit under ARIA group headings with one `boardLabel` each, guarded by `scripts/verify/palette-rows.ts` and the c10 probe. The help sheet opens off the pointerdown path and shows its header on the first frame. `ThemeWarmUp.tsx` readies the THEME popover while idle. The open-speed probe gates latency to the first frame that shows the panel.
- **Wallpaper** (#678, #679, #680, #695): DOT GRID restores the unlit grid dot for dot. LABEL drops every layer tagged `part: 'label'`, and a new `label-row` check lists any card with untagged text on its label row. Size moves in pitch steps, and a drag, pinch or arrow key moves the bitmap by CSS transform and samples again once on release.
- **Scrollbar** (#681, #730): one style in `src/site/scroll.css` with a WebKit fallback and the system bar under forced colours, checked by `scripts/verify/scrollbar.ts`.
- **SEO** (#540, #623, #633, #662, #676): hand-written Try lines (`src/widgets/try.ts`, #623) and How it's made lines (`src/widgets/made.ts`, #633), checked by `card-try` and `card-made`, take every card page past 80 words, the new floor in seo-check. `src/blog/post-cards.ts` holds the post to card table behind the Read links, related boards form loops of three or more, and `scripts/verify/dead-ends.ts` keeps each fix (#676). seo-check follows every internal link on every sitemap page and fails on a 404, a redirect or a URL that is not the canonical one (#662).
- **Static first screens on phones** (#617, #644, #777, #779, #780, #635, #649, #735, #756, #770, #782, #783, #784, #796): built pages carry an aria-hidden copy of their first text after the root, shown at 760 px and below, in a `font-display: block` face that is preloaded. Card pages copy the rail's name, blurb, credit and TRY line (`scripts/site/rail-html.ts`), boards their title row and blurb (`scripts/site/board-head-html.ts`), and `/`, the categories and `/about/` the same head with their own words. Each page waits until the copy is on screen (Element Timing, 300 ms at most) before it draws and removes it (`src/site/shown.ts`, `src/components/headHold.ts`). The head puts stylesheets and high-priority preloads ahead of the module preloads. Built posts carry the bar, the post line and the hero (a palette PNG under 12 kB, as a data URI), and the legal pages use Oxanium with `font-display: optional`, so their text never reflows. `card-rail`, `board-head`, `front-heads` and the `static-head` probe compare each copy with the mounted page.
- **Card page loading** (#617, #651, #752, #758, #765, #621, #656, #733, #755, #763, #775): idle-time chunks wait until the card has drawn (`src/site/settle.ts`). A card's dots, layers, renderer and drawn words come from the build (`src/widgets/facts.ts` for in-app opens, the page's meta for cold ones), and only cards that follow the time of day are sampled again, in idle time. `watchCards` in `src/site/prefetch.ts` prefetches the page and board after an 80 ms rest or on a touch, never on Save-Data or 2g, and the page renders without `React.lazy`: a cold open from ALL at 1x went from 324 to 246 ms on a tap and 24 ms after a rest. The like row holds its place from the rail's first commit.
- **Main thread on phones** (#650, #771, #778, #655, #731, #776, #791): ALL renders when its chunk lands, builds rows in batches of 24 with memoized slots, and halftones the hero on its first sample. X-RAY BELT's parts carry the box they stay inside, and `renderCanvas` groups dots by colour then opacity step: the worst key wait in search went from 174.5 to 52.8 ms at 4x CPU. POND scenes start lazily, warm up in chunks before their first draw, and the waterfall samples in the worker.
- **GPU cards** (#626, #643, #632, #648, #685): DotGL times two small draws and predicts the whole frame (`webgl/budget.ts`). Over 250 ms the page's GPU cards draw on the CPU at their own pitch, and long live frames are spaced out to a third of the main thread. A software rasterizer is known by its renderer name and skips the timing draws. `scripts/ci/lh-trace.ts` lists each long task in a saved Lighthouse trace.
- **Back/forward cache and consent** (#772, #757, #774, #762): the `pagehide` handler writes the scroll only when it is out of date, so Chrome keeps the page, and a Lighthouse build run fails when a page misses the cache. The consent banner waits for `onSettled()`, idle and the first trusted input, so it can't set LCP. A probes dispatch with `-f consent=true` shows it in CI.
- **Rendering** (#434, #746, #750, #703, #748, #760): an optional dirty-region hint (`Layer.dirty`, `stampDirty`) samples only the changed cell box, and `renderCanvasDirty` redraws only the changed pixels, matched pixel for pixel in `scripts/verify/dirty-region.ts`. At 4x CPU `frames-crossing` went from 39.12 to 4.01 ms a frame, `mat-kintsugi` from 32.59 to 1.91 and `lift` from 19.57 to 7.16. `withChrome` keeps one wrapped array per marked card array, so a short loop hits the repeat cache on every lap. Field IR runs a row at a time without eval (`vec.ts`, `vecRun.ts`), the sample worker reuses equal theme copies, `joinOutline` emits quadrants directly, and the portable SVG writer moves to `svgPortable.ts`.
- **Blog** (#619, #654, #692, #751, #622, #659, #718, #754): the live-data and card-pages-in-under-a-second posts with their figures and art. The index groups posts by `POST_GROUPS` under stable ids with a jump row, in the app and in the static HTML. Markdown is parsed and its code coloured at build time (the `blogPosts` plugin in `vite.config.ts`, `src/blog/prepare.ts`), and `blog-prepared` checks the built blocks against the runtime parse.
- **MAKE, the document** (#18, #31, #33, #630, #638, #665, #666; MAKE is still behind its flag, off by default): E4 slice 1 adds MACHINE and PROTOTYPE to ANIMATE, with edge triggers in document v3 and a migration that links and clips get too. A document link can open as a new document, with BRING BACK MY CANVAS and a lineage drawn through the remix graph's layout. On the canvas: word selection, text of several lines, an arc start handle, ring and disc centres, handles for generator params and raster corners that crop.
- **MAKE, the view** (#19, #186, #628, #745, #620, #629, #636, #663, #687, #747, #660): the editor fills the window, hides the footer from first load, fits its frames and shows a first-visit tip. In a document of 8 frames or more, idle frames draw in the sample worker, GPU frames draw on WebGL2, and still frames keep their drawing in a 32 MB cache while zooming holds each frame's resolution. Pan and zoom move a live camera in CSS and commit to the store once the gesture ends. RELOAD in the "Changed in another tab" note forgets which frames had not drawn yet.
- **Ambient mode** (#667, #670): `?ambient` shows today's card over the whole screen, and `?ambient=<slug>` a given one, behind the `ambient` flag, off by default. The eligible list is generated into `src/widgets/ambient.ts`, a wake lock is held while the tab shows, and Esc, a tap or Back leaves.
- **First load** (#785, #660, #702, #793): first-load JS is about 142.5 kB gz, down from 149.8, and a cold home page fetches about 7 kB less in all. The board view (`src/components/Board.tsx`), page meta and category descriptions, the retired cards' list and the MAKE editor's list of files load when a visitor needs them. The build leaves out card tags that have expired, and the tag data moves to `src/widgets/freshReleases.ts`. A few header components skip the compiler's memo code, and a card's accessible name loads `describe()` when the page is idle. size.ts fails if any of the moved modules comes back and warns past 146 kB.
- **CI** (#558, #559, #563, #786, #787, #646, #773, #789, #795, #805): each gated job hashes its inputs (`scripts/ci/job-key.ts`) and a PR job whose inputs already passed is skipped. The first job looks up every job's pass marker at once, so a skipped job never asks for a runner. The gate starts beside it and queues once, the prose checks have their own job, and a main push that skips copies its PR's markers to main. Main, the nightly run and the `no-skip` label run everything, and `job-key-check.ts` proves every input moves the key. `node_modules` comes from the cache, saved only by main. A weekly live sweep in `seo-audit.yml` measures every sitemap page with Lighthouse on mobile, three times where a page is over a limit, and ranks them in one issue with what got worse (over the limit on all three runs). `lighthouse.ts --budget` prints finished rows before a job's time limit.
- **Checks** (#642, #700, #704, #738, #767, #640, #647, #675, #713, #741, #769): `scripts/site/clock-pin.ts` flags a Node check that samples a card twice without a pinned clock, and `freeze.ts` gains `pinnedPair`. The squares buffer check and `history.ts` run on pinned and fake clocks. Menus wire focus and Escape in a layout effect, `menu-flash` waits for the menu, and `life-browser` waits for a held card. The break-ui probe waits for every ALL row, the likes probe finds botid 1.5.15's script by path, and the nav probe covers card pages opened far down ALL.
- **Dependencies** (#710, #739): tsrs 7.1.0-rc.2 and a minor and patch group of 7.
- **Docs** (#616): the run state at the 0.22 breather.

## 0.22 · 2026-12-04 to 2026-12-09 · seven card ideas, SEO and faster CI (PRs #512 to #614)
Milestone `0.22 · Cards, polish and checks`, published 2026-12-09, with the SEO work from `SEO and discovery` (#540) and the CI speed run (#544). It adds seven cards, one of them on a new lazy board (DESK), reworks five on screen and evens VIEWFINDER's focus ring. The site gains board intros, card links and two blog posts, and CI on a PR runs in about 90 s. Goldens moved only for those twelve cards: each new card added keys to its own board's file and no other card's hash changed. The fragments fold into this entry and the LOG tab (this PR).
### For visitors
- **DESK** (#464, #516): a new board in PLAY with a 9-pin dot-matrix printer that prints a receipt of your visit. Tap for another, drag down to tear it off, or type a line on its page.
- **LOCK-ON** (#462, #512, #528): a city seen from above through a machine's round eye on LEVELS. Hold on a drone until the brackets lock, then let go to fire. Space and Enter hold a card button too.
- **LIFT** (#534, #545): a seventh DEPARTURES card, a ten-floor building in section beside a dot-matrix floor indicator.
- **GALTON** (#531, #543): balls pour from a funnel through twelve rows of pins into a bell on CHARTS.
- **WIND TUNNEL** (#530, #537): smoke lines past a wing on PHYSICS that stalls when you drag it too far.
- **SECTOR LIGHT** (#533, #538): a lighthouse beam in sea mist on LIGHT, with a red sector over a shoal.
- **AURORA** (#532, #541): curtains over a snowy range on LIVE, drawn from NOAA's live Kp index for the last three days.
- **Reworks** (#513, #514, #515, #535, #517, #518, #520, #542): the CREST rover keeps its shape at every tilt, CROWD's fans have heads, a near row and floodlights, X-RAY BELT's bags carry small clutter, VIEWFINDER's collar is even at focus, FLAG's 480 bends with the cloth and FLAP is a three-row departures board.
- **Board intros and links** (#540, #575, #585, #613, #614): every board ends with an intro, card pages link their neighbours, related cards and the board's post, boards, views and card names are plain links, the essay links each section to its board, and page titles read better in search.
- **Blog** (#540, #554, #574, #575, #596, #602, #607, #611, #612): two posts, Faster CI on free runners and Matrix cards for shadcn. The index shows still pictures instead of live cards, and the two guides from 0.20 have their own header images.
- **Menus, themes and the header** (#576, #577, #578, #580, #581, #583, #584, #592, #598, #600, #605, #608): the MORE menu never flashes in the corner, and a menu that hasn't shown runs nothing. Theme and DISPLAY picks answer at once, and skins stay smooth. The header and page stay put on desktop.
- **Cards keep their state** (#565, #568): reading a card's name, exporting it or opening X-ray leaves a game's progress alone.
- **Not Found** (#540, #574, #597, #599): an unknown card, post or short link gets the 404 page.
- **First load** (#539, #547): a few kB smaller.
### For contributors
- **New cards:** lazy `/desk/` with one main-thread card, `desk-printer`: tractor-fed forms in 8-row print bands, a bidirectional head plan, a stipple of the last card, an in-memory note of the boards and card pages the tab opened (`src/site/visit.ts`), `playing` under reduced motion, and `scripts/desk.ts` in verify (#516). `lv-lock`, a plan-view height-map city under a targeting HUD with CREST's game pattern and a Node check (#512). `lift`, a fixed-step lift state machine on a 38 s attract loop, checks in `scripts/verify/departures-lift.ts` and a reduced-motion probe (`scripts/lift-browser.ts`); held keys on a card page now start a still card's clock under reduced motion (#545). `chart-galton`, balls on analytic ballistic arcs peg to peg (a Node check sweeps every arc clear of the pegs), dividers that follow the bell, an attract loop at any tilt and the `galton` verify group; a frame with no grid probes without touching the live game (#543). `phys-tunnel`, a Joukowski potential flow with traced streaklines and a stall drawn on top as a lifted shear layer shedding filled eddies, with a Node check over the keys' full range, quick clicks, mid-press `describe()` and violent input (#537). `light-sector`, perspective beam cones of lit mist on a lattice of 2 from a two-panel lens, a stepped flash bloom, a red sector over a shoal, and a video export or wallpaper on its own clock that leaves the visitor's boat alone (#538). `live-aurora`, a NOAA SWPC planetary K-index source with its CSP entry, a ribbon curtain model with a red fringe from Kp 6-, a feed that fails soft (15 s timeout, fixture in probes) and ignores times past now + 6 h, DELAYED when the feed lags, and an `aurora` verify group (#541).
- **Reworks:** CREST's hull is built from solid shapes in 2-cell dots at 5 degree steps with fixed round wheels on the drawn crest, with shape, connectivity, rail, straddle and contact checks (#517). KINETIC CROWD gets heads, depth by row, a near tier of busts on a 2-cell lattice and roof floodlights, checked in `scripts/kinetic-crowd.ts` (#520). X-RAY BELT clutter is hand-made bitmaps on coarse sites and the VIEWFINDER collar is one even ring at focus (#518). FLAG gets a 6 × 11 two-stroke print on a 22-column cloth with fold shading that dims it, and FLAP a three-row board of tall tiles on lattice 2 (#542).
- **Card tags** (#498): `src/widgets/fresh.ts` lists the seven new cards under `ADDED` `'0.22'` and the five reworks under `UPDATED` `'0.22'`, both read from the goldens diff since 0.21. With 0.22 current the floor is 0.21, so the 0.20 tags expire.
- **Card state** (#565, #568, #570, #573): a pure-draw flag on the frame context (`pureDraw`, `worldAt` peek, `ncaRunPeek`) so `describe()`, exports, X-ray and the Inspector change no card state, and `scripts/verify/card-state.ts` checks every card, pressing every held key and tapping and holding every control with values set by the engine's own drag rules. Held keys leave Enter and NumpadEnter to focused page links.
- **Review follow-ups** (#524, #528): card buttons hold while Space or Enter is held (on boards and in registry cards), CI shots keep visitor flag defaults, a Node check covers ALL's UPDATED filter, and the size check fails if the dev latency probe ships in first load.
- **SEO** (#540): unknown `/widget/` and `/blog/` paths return a real 404, the two guides get engine-drawn hero and social images, widget pages modulepreload the card page and board chunks, and the probes build sets `SITE_URL` for Lighthouse (#574). Board chips, view tabs and the phone tab bar are links with in-place click handlers (`src/site/inPlace.ts`), board rows carry the card's name as a link, and `/blog/` shows dark and light PNG stills from `scripts/blog-thumbs.ts`, checked against the goldens (#575). `cardLinks` in `src/widgets/related.ts` picks the card page's links and its static block's, checked by `scripts/verify/card-links.ts`; posts get a `boards` field and a reading order, and card and post pages carry a breadcrumb with BreadcrumbList JSON-LD (#585). The essay's words move to `src/essay/text.ts` for the page and its static HTML, titles use the manifest's descriptive name with one `Matrix` suffix, and `scripts/site/seo-check.ts` adds title length, card page, essay and board link floors (#613). 44 board intros in `src/widgets/intros.ts`, shown from a lazy BoardIntro chunk and mirrored into each static block, checked by `scripts/verify/board-intros.ts` and read by prose-lint (#614).
- **Short links and drafts** (#597, #599): the `/<uid>` rewrite in `vercel.json` goes to the card's own built page so an unknown id gets the 404, `blog.html` is noindex, and `scripts/site/short-links.ts` checks every id in `ids.json` and 800 unknown ones without a build.
- **Speculation Rules** (#347, #588): a header prefetches the blog, about and legal pages on hover in Chromium, checked by `scripts/site/speculation.ts` with its own path matcher, so it runs on Node 22.
- **Blog** (#554, #596, #602, #607, #611, #612): the faster-ci post went from a draft behind a new `draftposts` flag (the markdown reader learns tables) to published on 2026-12-09, with the MICRO UI timer as its picture, three engine-drawn CI charts that load lazily from `src/blog/FigCi.tsx`, hold their box while they load and switch to a 126-cell layout on a phone, and its social image and hero; `scripts/og-blog.ts` draws a flagged post once it has art, and the essay-phone probe opens it with no flag. `docs/blog/shadcn-registry.md` is a guide after `make-your-first-card` in `READ_NEXT`, and both get og-blog art. The blog check fails when two posts share a picture, a faster-ci figure note has no figure, or any post (flagged ones too) lacks a social image and hero (this PR drops the faster-ci draft case).
- **Menus** (#598, #600, #605, #608): a menu that opens before its placement module (`src/hooks/menuWiring.ts`) arrives stays see-through and lets presses through until placed, while it already holds focus; a click on it is stopped before any item runs. A warmed module places the menu on its first frame, the widget MORE pill stays unscaled while open, placement reruns when the menu resizes, and an open menu's button drops its press sink at once (`touch.css`) so DISPLAY is measured at full size. The `menu-flash` probe opens the widget MORE, card MORE and DISPLAY on a 6× throttled CPU, cold and warmed, and probes that click a menu item wait for it through `menuShown` (`scripts/lib/menu.ts`).
- **Themes, skins and the header** (#576, #577, #578, #580, #581, #583, #592): a stable root scrollbar gutter and one shared scroll lock (`src/site/scroll-lock.ts`), the app's top bar and the blog's site bar on one layout (`src/site/bar/bar-layout.css`) with a header-steady probe. Theme and DISPLAY picks show at once and cards re-sample off the click, timed by the theme-speed probe. Display stages render from one shared frame loop that takes turns once frames run long and skips cards out of view, and theme-speed gates a board at rest under a skin.
- **Rendering** (#434, #519, #521, #536, #569, #582, #584, #609): `renderSVG` places each dot outline with a marker on a path of dot centres, so the components board's SVG cards go from about 10,100 elements to 257, while downloads and copied cards keep `<defs>` + `<use>` (`portable`), checked by `scripts/verify/svg.ts`. CHAIN, TWIST and HAT fit the 4 ms frame budget through `Scene.bound` and rasters, with the same dots. The canvas buffer renderer can split a big squares fill into fills whose device pixels never meet, off by default behind a `split` release flag (Chrome moves some edge pixels), with its scratch reused each frame, a Node check against a fresh-array reference and pixel numbers in both themes from the squares probe.
- **First load** (#539, #547): pond memory, the GPU pass split, the camera and HAND hooks, X-ray's per-card state and the menus' placement and arrow keys load when needed, flag descriptions are comments, and the size check fails if any of them comes back.
- **Determinism** (#603, #610): `widgetIndex` derives every card's facts inside `atPinnedClock` (`scripts/lib/freeze.ts`), so `dist/widgets.json` is the same at every build, and the `widget-index` verify group builds it under two clocks, random streams, `performance.now()` offsets and time zones.
- **Typecheck** (#544, #553, #555, #587, #591, #595): the root typecheck runs on tsrs (about 0.6 s against 15 s) with a guard that fails if tsrs misses a planted error, TypeScript moves to 7.0.2 for the production build, and two scripts on the classic API keep TypeScript 6 under an alias. `tsconfig.scripts.json` brings `scripts/` into the root typecheck, and all 91 script errors are fixed with proper types, so no `@ts-expect-error (#553)` is left. `pnpm build` still typechecks only the app, `vite.config.ts` and `api/`.
- **CI speed** (#544, #546, #552, #560, #561, #562, #572, #601, #604, #606): probes and Lighthouse are sharded, node_modules and CLI binaries cached and dist served in-process (#546). Each job runs its checks at once on the runner's 4 cores, with timing checks run alone afterward (#552). `dist/` is restored from a cache keyed by the build's inputs, rebuilt and compared nightly, and `registry.json` is checked as committed (#601). On a PR, verify skips groups no changed file can reach through its import graph (#586). CI and probes record the tested PR merge tree and skip the matching main-push run, backed by full nightly runs (#572). PRs no longer save the pnpm store or the OG image cache (the `dist/` caches still save on a miss), and a daily workflow prunes closed-PR caches (#606).
- **CI safety** (#522, #527, #564, #567, #571): live cards fail past the 4 ms frame budget against the median card on a pinned baseline, and a card PR runs the card-tap probe on the boards its files reach (#527). CI cancels remaining jobs when check and build fail, tightens timeouts, adds a per-probe deadline, `DOT_PROBE_DEADLINE_S` (set by the CI probe runner, opt-in for a probe run alone), and a 30-minute watchdog workflow (#567). Probes now start on `package.json` and lockfile changes (#571).
- **Probes** (#523, #529, #544, #557, #589, #590, #593, #594): the workshop probe counts kintsugi breaks, polls for the tap and names a stalled step in 20 s (#529). The wallpaper probe waits for the full download and two frames before each click (#557, #593). c10-pal times the MORE menu to placed and hovers the X-ray card only once its overlay is there, and a CDP mouse event with no ack in 30 s says why (#593). A nightly `browsers.yml` compares every SVG card on `/components/` and `/light/` with its canvas render in WebKit, Firefox and Chromium through a pinned Playwright outside `package.json` (#594).
- **Dependencies** (#548, #556): vite 8.4.1 and 11 more packages; vite 8.4 folds the board manifest into the entry chunk, so the chunks probe and the load-failed shot find board chunks by content through `scripts/lib/board-chunks.ts`.

## 0.21 · 2026-12-03 to 2026-12-04 · six card ideas and card tags (PRs #499 to #510)
A release between checkpoints, with no milestone of its own, published 2026-12-04. It ships six card ideas from Backlog (#458 to #461, #463, #465) with the X-RAY BELT fidelity pass (#506), card tags (#498), the FRAMES phone export and X-ray tip fix (#502) and a probe fix. Each card PR changed only its own board's goldens file and added keys without moving existing ones, and OPTICS loads lazily.
### For visitors
- **PINBALL** (#463, #510): a pinball table on ARCADE with flippers, slingshots, bumpers and a plunger, played with taps, a mouse or the keyboard. A dot score display calls out the hits and lamps light as you play.
- **OPTICS** (#459, #505): a new board in PLAY that looks through a film camera's viewfinder. Drag to focus until the two halves of the split circle line up, then tap to fire the shutter.
- **X-RAY BELT** (#461, #504, #506, #507): a tenth MOSAIC card. Packed bags ride through an airport scanner and every object shows its insides as it crosses the slit. Hold to stop the belt, drag to move it, and tap the flagged item to clear it.
- **SUMMER CROSSING** (#458, #500): a third FRAMES scene, a country railway crossing under a towering cloud. Tap to call a train and drag sideways to turn the light to dusk.
- **CROWD** (#460, #508): a stadium on KINETIC holds up cards that spell your word, then count down, show the time and smile. Tap a section to start a wave, and wake the late fan with the red card.
- **MOUNTAIN TRAIL** (#465, #509): Mount Fuji on WORLD in dot relief, with the Yoshida Trail up it and a hiker you walk to the top.
- **Card tags** (#498, #499): cards from the last two releases say NEW or UPDATED under the card, on their page and in search, and ALL can show only the new ones.
- **Phone exports** (#502, #503): on a phone, a FRAMES card's saved PNG and wallpaper show the whole scene.
### For contributors
- **PINBALL** (#510): a fixed-step sim with swept collisions, and checks that the ball never tunnels.
- **OPTICS** (#505): lazy `/optics/` with one main-thread card, `optics-finder`. Two ray-cast street scenes are baked onto CINEMA's halftone lattice with pre-baked disc blur levels, under a split-image circle and a microprism collar. It has an attract loop and a shutter under reduced motion through `playing`, and `scripts/optics.ts` runs in verify.
- **X-RAY BELT** (#504, #507): `xray-belt` on an 18 s loop with additive density in four steps, a red tag box per bag and main-thread input. The fidelity pass draws objects as projected thickness (tubes and shells bright at their walls, lenses thick in the middle) on a halftone, packs the bags with hardware and clutter, and previews each bag before the slit. Checks in `scripts/verify/mosaic-xray.ts`, packing checks included.
- **SUMMER CROSSING** (#500): `frames-crossing` on a 24 s loop that wraps bit-equal, with a thunderhead height field lit by the light module in three looks (noon, golden, rim-lit dusk), a phone crop, and checks in `scripts/frames-crossing.ts`.
- **CROWD** (#508): KINETIC's card stunt in `kinetic-crowd*.ts`, a perspective stand of seat sites that shows the board's word, a countdown, the clock and a face, with section waves, a late fan and a typed word on its page. Node checks in `scripts/kinetic-crowd.ts`.
- **MOUNTAIN TRAIL** (#509): `world-trail` with SRTM terrain baked by `scripts/world-trail.ts`.
- **Card tags** (#499): tags come from `src/widgets/fresh.ts`, with a floor the build takes from the release list, and show in the card row, ALL's TAG filter, the card page and the palette. This release lists its six new cards under `ADDED` `'0.21'`, so the 0.19 `UPDATED` tags expire and the 0.20 and 0.21 tags show. `scripts/verify/fresh.ts` checks that no tag older than the floor shows.
- **Exports and X-ray** (#503): card actions export the wide preset of a card with a phone form, and the X-ray tip is placed by the room it has inside the viewport.
- **Probes** (#501): the wallpaper probe clicks the widget page's MORE again until its menu shows, so a click before hydration no longer fails the full run on main.
- **Docs** (this PR): the fragments fold into this entry and the LOG tab, and `docs/PROGRESS.md` moves the run state to the 0.21 breather.

## 0.20 · 2026-11-24 to 2026-12-02 · CP8, play, live data and guides (PRs #449 to #497)
Milestone `CP8 · 0.20 · Play, live data and guides`, published 2026-12-02. It adds four boards (ARCADE, WORLD, WORLD TREE and FRAMES), the CREST driving game on LEVELS, a wallpaper maker and three guides on the blog. A round of chrome work on the site came first. The queue is #402. WORLD TREE (#454, #456), FRAMES (#457, #467, #468), #405, #410, #411 and reduced motion for games (#495) joined during the checkpoint, and the help sheet (#35) came in from Backlog. Every new board and view loads lazily, and goldens changed only where a board or card was added or changed on purpose.
### For visitors
- **ARCADE** (#131, #487): a new board in PLAY with three small games in dots. KNOCK plays a rhythm back, HOPLINE hops between two rails and POISE keeps a beam level. Each keeps your best score on this device.
- **CREST** (#311, #493): a driving game on LEVELS. Hold the right half of the card for gas and the left to brake, collect fuel cans, and keep the rover on its wheels.
- **Games under reduced motion** (#495, #497): with reduced motion on, KNOCK, HOPLINE and CREST play after a tap, and the card goes still again when the game ends.
- **WORLD** (#130, #451, #453): a new board in DATA with the ISS on a dot globe or map, the past day's earthquakes from the USGS, and where it is day and night right now. The privacy and terms pages name both services.
- **WORLD TREE** (#454, #455, #456, #473): a new board in PLAY that grows a tree where every branch is a timeline. New branches sprout, old ones fade, and a tap splits a new one from the branch you touch. The polish pass gives it a canopy of blossom clumps, a braided trunk and a red glow that pulses up into the crown.
- **FRAMES** (#457, #466, #468, #469, #467, #481, #483): a new board in PLAY with two wide scenes. The rain window shows a city at night through wet glass, where you wipe the fog or knock the drops loose. NIGHT CITY shows the skyline across a river with trains, traffic and blinking warning lights; drag to pan and tap a tower to switch its windows. On a phone both cards show a taller 4:3 crop.
- **Wallpaper maker** (#133, #486, #490, #494): any card becomes a PNG or a looping video, from phone size to 4K, in the site's schemes and accents. It opens from a card's MORE menu, a card's page or the command palette, and the image keeps the card's empty dot grid in dark and light.
- **Guides** (#77, #484): three new posts on the blog. A Field IR cookbook with nine programs you can edit in the page, a look behind the POND, SQUARES and WORKSHOP boards, and a MAKE walkthrough that shows when MAKE is on.
- **Site bar** (#40, #450, #34, #471): the blog, its posts and the privacy and terms pages share one bar that stays at the top. On a long post it shows the section you are reading and opens the contents, and its THEME button has the app's schemes and accents. ABOUT's heading is set in dots.
- **Back and scroll** (#38, #474): on a phone, Back closes an open sheet or the search, and Back and Forward return you to where you were on the page.
- **Hit targets and board ends** (#44, #39, #475): header tabs and tools are easier to hit, every board ends with HOW IT WORKS next to NEXT BOARD, and the footer's SHORTCUTS link is ABOUT.
- **Wayfinding** (#41, #476): the command palette opens on the boards, the boards sheet lists each board once under START HERE chips, ABOUT folds its keyboard tables away on a phone, and the essay has one name, HOW IT WORKS.
- **Icons and keys** (#410, #411, #478): carets, the like heart, close buttons and the editor's layer controls are drawn as icons, and keyboard hints show ⌘ on a Mac and Ctrl everywhere else.
- **Help sheet** (#35, #488): press ? (or the help button by the search) for every key and link in one sheet. Its PRO switch, also in TOOLS, adds engine rows to search and shows each card's id beside its name.
- **Keyboard reach** (#405, #477): essay figures take Tab, and ABOUT has jump links under its title. Older releases in the LOG fold away, and a link into one opens it.
### For contributors
- **Lazy boards:** `/arcade/` with seeded mini games in `src/game/mini` and a shared card runtime (attract loops, pausing, reduced-motion stills, best scores in `dot480:games`) (#487). `/world/` with ISS (wheretheiss.at) and USGS feeds through the live source, a LOADING state, day and night from `src/engine/astro/geo.ts`, and both hosts in `connect-src` (#451). `/tree/` on `engine/life/grow.ts` with space colonisation and L-system sprigs on a 30 s loop that wraps bit-equal (#455, #473). `/frames/` with a wide board density (one 16:9 card a row), a shared skyline module, and 20 s and 24 s loops that wrap bit-equal (#466, #469, #481).
- **CREST** (#493): a fixed-step rover sim in `src/game/crest`, and held keys on a card page through `WidgetPreset.keys`.
- **Started games under reduced motion** (#497): a game card can declare `playing`, so the card host runs its clock under reduced motion while a started game lasts. KNOCK, HOPLINE and CREST use it, and every other card holds its still frame as before.
- **Phone forms** (#483): a card can declare a taller phone form (`WidgetPreset.narrow`, `atWidth`). The FRAMES cards use a 144 x 108 crop of their 192 x 108 frame under 600 px.
- **Wallpaper maker** (#486, #494): lazy `src/components/wallpaper` samples the card on a new grid at the target size. PNG goes through `stillPNG`, video through `recordClip` (WebM, then MP4, then GIF) at a whole loop or a bounce. Every cell gets an opaque `dotFaint` empty dot at the card's own size step.
- **Guides** (#484): the #77 drafts move to `docs/blog` as posts with live cards and editable FigIR program figures (`src/blog/figures.tsx`), a GUIDES group on the blog index and flag-gated posts.
- **Site bar** (#450, #471): one sticky bar in `src/site/bar/` for the blog, the lab and the legal pages, with a static copy kept in step by `scripts/site/site-bar.ts`, `essay.css` on the site tokens plus `--measure-essay`, a lazy THEME popover (a small loader on the static legal pages) and the theme wipe in `wipe.css`.
- **History** (#474): `src/site/history.ts` makes each open phone sheet a history entry and keeps each entry's scroll with `scrollRestoration` manual.
- **Chrome** (#475, #476, #478): desktop targets padded to `--tap-min` with a `targets` check in `layout.ts`, the header hairline only once scrolled, no shell button in the dock, renderer, worker and fps palette rows in Pro only, `icons.tsx` in place of Unicode glyphs in a `.glyph-mark` span, and `src/site/keys.ts` for the platform's modifier and screen-reader words.
- **Help sheet** (#488): a lazy `?` sheet built from `src/site/shortcuts.ts` (`KeyTables.tsx` is shared with ABOUT), a visible Pro switch in TOOLS and the sheet, card ids in the palette only under Pro, and `help` and `pro` options in the shots script.
- **pnpm 12** (#470, #472): pnpm settings (overrides, build-script approvals) live in `pnpm-workspace.yaml` in the root and `mcp/`, `packageManager` pins pnpm 12.23.0, and CI setup reads it.
- **CI** (#485): a dispatched probes run skips the probes and Lighthouse unless asked, so a screenshot run takes about 2 minutes instead of 7. The shots script's `log` option shoots the LOG's newest release (this PR).
- **Probes** (#489, #491, #74, #492): the life probe waits for the board and widget view transitions, a drawn card and POND MEMORY instead of fixed sleeps. The X-ray probe reads rect-lattice cells by both factors and their size axis, and its c10 check runs on every card.
- **Per-board checks:** one check per fix, so nothing comes back: `scripts/arcade.ts` (#487), `scripts/crest.ts` (#493), Node checks and an arcade probe step for started games under reduced motion (#497), `scripts/tree.ts` (#455), `scripts/frames.ts`, `scripts/frames-look.ts` and `scripts/frames-phone.ts` (#466, #469, #481, #483), `scripts/verify/wallpaper.ts` and the wallpaper probe (#486, #494), `scripts/verify/blog-posts.ts` (#484), Node checks for icons and keys (#478), and essay and a11y-keys probe checks (#477). The nav probe now enforces its sheet and scroll checks (#474).
- **Docs:** `docs/POLISH-PLAN.md` is marked built, with the places the work differs from the plan (#482). This PR marks CP8 published in `docs/CHECKPOINTS.md` and moves the run state in `docs/PROGRESS.md` to the breather.

## 0.19 · 2026-11-16 to 2026-11-24 · CP7, board refinement (PRs #418 to #447)
Milestone `CP7 · 0.19 · Board refinement`, published 2026-11-24. It has no new boards or features. It makes the owner's remaining card cuts (#221) and brings twenty boards up to the bar of `level-03`, the afterlight face, MOSAIC and COMPONENTS. The queue is #401, and #225 tracked the board issues. The plan named twelve boards. Four more joined once the #221 picks unblocked them (#236, #252, #254, #255), and four came in from Backlog (#227, #235, #247, #260). Each board lane changed only its own `goldens/<board>.json`, and on purpose.
### For visitors
- **Fewer cards** (#437, #441): ten cards that repeated a neighbour are gone: `ir-plasma`, `heal-persist`, `light-glass`, `light-matte`, `sq-morph`, `sq-sort`, `sq-blob`, `sq-beads`, `fr-lyapunov` and `gpu-moire`. Their old links open the board they lived on. `phys-ink` went in #437 and came back in #441.
- **Two cards a row** (#442): PROGRAMS, 500K DOTS and HEAL show their two cards side by side and large, with no empty third column.
- **Dot font** (#432): the font draws `"`, `;`, `[`, `]`, `|` and `@`. Text typed in MAKE folds to the font, so accents and ß draw, and a short note names any character it lacks.
- **Card names as words** (#430): screen readers read card names as words instead of symbol names, and icon symbols on cards are drawn as dots.
- **CHARTS** (#430): the label switch focus line stays still under reduced motion (#408).
- **SQUARES** (#431): the AMMANN card draws its turned squares in half the time.
- **HEAL** (#418): the X-ray card shows its four hidden channels clearly in both themes and says 4 OF 10 SHOWN, and the mirror card marks live with the rail knob.
- **MIRROR** (#419): the SHADOW card draws a clean edge and a tighter spotlight, and the conduct ring stays clear of its text.
- **MICRO MOTION** (#420): the pull hint clears the chat list, and the send placeholder and read ticks are easier to see.
- **DEPARTURES** (#421): later trains and on-time lines are brighter, the station clock says its time to screen readers, and the line map keeps its stop names off the card edge.
- **LEVELS** (#422): the high scores open with the leader's row, the last row is easy to read, and the board says where level 03 went.
- **SCOPE** (#423): units on the readouts, held peaks that fall between beats, and a CHECK SETTINGS line when the mic is blocked.
- **FRACTALS** (#425): titles drop the board name, captions credit the people each fractal comes from, and the Julia footer writes its c as `C -0.22 +0.64 I`.
- **CINEMA** (#424, #428): SUNDOWN keeps its striped, broken sun without stray red dots, and the gunslinger has his eyes and hands back.
- **500K DOTS** (#426): the fine GPU dots show under reduced motion too, footers count the dots each card draws, and starfield stars fade out before the window edge.
- **RIDE** (#427): tall type on an even dot grid, the speed read as one number, and no red live dot on the still Henry card.
- **POND** (#429): the starlings fly as one dot per bird, the meadow grass grows along its blades, and the koi pond's outer bank fades into the card. Turing keeps its cluster spots.
- **MOSAIC** (#433): the EV charge rate reads POWER, the camera tags sit clear of their boxes, and no star hides inside an invader.
- **KINETIC TYPE** (#436): each card rests on a still from its own move, so the melt drips and the magnet pulls before anything plays.
- **FACES** (#438): CALM, CURIOUS and SLEEPY rest with their own look, drawn in even dots.
- **SCENES** (#439): the twist column reads as one solid with its ring around it, the posts walk is calmer, and the chain shows all four links.
- **LIGHT** (#440, #446): the metal and fabric balls read as spheres, the gloss caption says LACQUER, the ON AIR letters read inside their glow, the torch glides between your pointer and its orbit, and the gloss ball keeps its outline on the dark side.
- **PROGRAMS** (#443): the cards read RIPPLE and DIAL, the ripple rings are round, and the outer ring stays visible on paper.
- **MICRO UI** (#444): the camera's thirds lines meet on a shared dot, and the flip arrow reads as separate dots.
- **LOCK** (#445): the notify badge shows 2 NEW in even dots, the idle coral keeps a gap between its brightest dots, and the hourglass shows a whole time under reduced motion.
- **PHYSICS** (#447): each card says what to do in one word (SPLASH, GRAB, POKE, THROW) until you touch it, and the flag's 480 reads at card size, hung from a rail on a pole.
### For contributors
- **Removed cards** (#437, #441): the ten cuts go through `removedCards` and 301s in `vercel.json`. Restoring `phys-ink` dropped its row and its redirects. PHYSICS is a dense board.
- **Pair density** (#442): a board density with two wide cards a row at every CARD SIZE and one column on a phone, used by `ir`, `gpu` and `heal`. The layout probe gates `heal`, and the `DESIGN.md` density table matches.
- **Glyph and label checks** (#430, #432): `scripts/verify/glyphs.ts` fails any card text the 5x7 font lacks, MAKE text and imports go through `foldText`, and `scripts/verify/card-labels.ts` pins every card name. `describe()` words the font's symbols, and the CHARTS focus lines use the shared frozen clock.
- **Frame cost** (#416, #340, #431): square form dots close their outline once (Chrome drew an empty contour per turned square). The bench reads the board frame per viewport and times a whole loop after a warm-up, and the `viewport-frames` and `card-time` probes measure SQUARES and SCENES in Chrome.
- **Timing gates** (#224, #435): the Voronoi gate scales its budget by a frozen copy of the l2 search timed on the same runner, so its 2x slowdown check also catches on fast runners.
- **DotCanvas** (#446): it settles on the main thread for 600 ms after input. `light-orb` and the material cards use `clock` instead of `animated`.
- **Rest poses** (#436): kinetic cards start and hold under reduced motion on a per-card pose (`REST` in `kinetic-kit`).
- **Per-board checks:** one check per fix, so nothing comes back: `scripts/verify/cards.ts` (DEPARTURES, #421), `scripts/verify/levels.ts` (#422), `scripts/verify/scope.ts` plus a blocked step in the audio probe (#423), `scripts/fractal.ts` (#425), `scripts/verify/gpu.ts` (#426), `scripts/verify/ride.ts` (#427), `scripts/life-pond-dots.ts` (#429), `scripts/verify/mosaic.ts` (#433), and `pnpm verify` pins for CINEMA (#424, #428), FACES (#438) and MICRO UI (#444).
- **Board details:** HEAL windows each X-ray panel at the 90th percentile of |h| (#418). `mirror-shadow` keeps its 2-cell lattice as an owner exception (#419). RIDE sets poster caps and 5x9 body text on uniform lattices in `ride-type.ts` (#427). Big pond tile dots centre on the glyph box (#429). FACES snaps bright features to one dot size and draws brows as a one-row line (#438). SCENES card names drop the board prefix and LATHE's footer uses `toFixed` (#439). `ir-ripple` scales x by the window aspect (#443). `lock-notify` holds COUNT 2 on the body's 2.9 and 2.2 sizes (#445). PHYSICS `describe()` gives an idle button no value text (#447).
- **Docs** (this PR): CP7 marked published in `docs/CHECKPOINTS.md`, and the run state in `docs/PROGRESS.md` moves on to CP8 (#402).

## 0.18 · 2026-11-06 to 2026-11-16 · CP6, stabilise (PRs #216 to #415)
Milestone `CP6 · 0.18 · Stabilise`, published 2026-11-16. It has no new features. It fixes bugs and flaky gates, makes the site more accessible, runs the design system audit (#361), cuts the cards the card audit (#221) put below the bar, and refines the first boards (#225). Wave 1 is PRs #265 to #268, wave 2 is tracked on #269, wave 3 is #286 to #295, wave 4 started on Nov 15 (#323 onward), and the closing queue is #403 (it replaced #349). Goldens change only where a PR changes cards on purpose: the wave 2 helpers (#275, #276, #277, #279, #285), the wave 3 card fixes, the hero faces (#292), the board refines (#324, #331, #332, #334, #337, #368, #370, #372, #377, #380, #381, #384, #386, #389, #407), the shared switch and scrubber look (#394), card numbers (#385) and the removals (#369, #387). The remaining #221 cuts and twelve board refines move to CP7 (#401).
### For visitors
- **Fewer, better cards** (#369, #387, #381): the card audit removed six cards (`cinema-last-call`, `cinema-closer`, `mirror-ladder`, `surface-eink`, `surface-plotter` and `mat-marble`), the MATERIALS board, and eleven WORKSHOP cards. WORKSHOP keeps frost, ice, kintsugi and fold. Every old card link and `/materials/` opens the board the card lived on, in one hop.
- **Four display skins** (#367, #371, #372): DISPLAY lists OLED, NIXIE, VFD and CRT. LED, e-ink, flip-disc, LCD and grout are gone, and so are the clack sound and its flag. The flip-disc card on SURFACES drops its CLACK MUTED line.
- **Card numbers follow the board** (#385): a numbered card shows its place on its board, from 01, so the numbers close up when a card goes.
- **One look for controls** (#376, #388, #394, #407): every board's switches, scrubbers, transports and dials use the COMPONENTS kit's values, with one hover halo, a press one dot size down and one focus line. COMPONENTS names its status dots ONLINE, AWAY and BUSY.
- **Site chrome on shared parts** (#373, #374, #382, #390, #392): the header menus and phone sheets take the solid menu style, every copy action goes through one path, and menus, arrow-key groups and overlays share their keys. Buttons, fields, menu rows, icons and the status dot come from one stylesheet. Cards and their exports share one frame with a 12 px corner.
- **Type rhythm** (#396): letter spacing and line height each use four steps, and the copy reads at 1.5.
- **Reduced motion** (#375): the palette's motion setting (on, off or system) now reaches the page's CSS too, both ways.
- **Faster moves between pages** (#365, #366): a board or card page starts loading on hover, focus or press, so it lands during the 420 ms exit fade. A cold load of `/` or a board fetches the chunks it needs next to the main bundle.
- **Home page** (#397): the hero sits after the board picker in the Tab order, and each card row is one Tab stop.
- **Widget page** (#362): one compact toolbar, a solid MORE menu and a slim two-tab bar in place of the rounded pill groups.
- **Press on a desktop** (#409): pill buttons sink to 97% under a mouse, as they do under a finger, and a toolbar group keeps its frame while one of its buttons is pressed.
- **POND focus** (#400): eight pond cards whose whole surface is a button draw a moving focus line under their label.
- **Accessibility, second pass** (#335): Tab, zoom to 400%, CONTRAST: MORE and all seven accents in both schemes were checked on the main pages, and each failure was fixed.
- **Worst-case text** (#344): long, unbreakable, one-letter, Japanese, Arabic and emoji names, and like counts up to 1,234,567, no longer break the card rows or the widget page.
- **Motion polish** (#336): the header pills fade their dot ring in instead of popping, the header hides sooner, and the tab press is softer.
- **Board refines** (#324, #334, #337, #338, #368, #370, #377, #380, #384, #386, #389): DEPARTURES numerals in the condensed face, SQUARES loops without seams, METRO's oxygen ring at 98% and three newswire headlines, the BIO SENSOR arc that matches its 64% readout, HEARTBEAT and LIVING ring fixes, steadier TYPE weights, plain WATCH and OLDSCHOOL captions, `os-star` with three arms, and units that sit after fine-face numerals.
- **STACK** (#363): the falling-blocks card is called STACK.
- **Credit** (#391): the ice card on WORKSHOP credits Kajiya and Kay for its frost glint.
- **ALL on the landing page** (#319, #306, #307, #317): `/` shows every card from every board, with BROWSE folded in and its old URL kept. The board is titled MICRO UI, the first card draws as a still frame first on phones, NEXT BOARD sits right-aligned under the grid, and each card's credit moved to its own page.
- **A quiet row under each card** (#322, #326): open, copy link and a MORE menu sit in one dim row of icons under the card instead of a ⋯ chip inside it. "Copied" shows beside its icon and never covers the card below.
- **Hero numerals** (#292): big numbers use one of three faces drawn on the dot grid (twin, fine and condensed), picked per board.
- **Card fixes, wave 3** (#286, #290, #291, #293 to #295, #305): dot-level fixes on 27 boards. Stop buttons read as a square, the settings card has one toggle, and the pond's chosen koi style is brighter at rest.
- **INSTRUMENT and CHARTS** (#331): LEVEL has a gain handle and a dB scale, TRANSPORT opens in Play with a clear play triangle and stop square, the candles fill their plot, and a screen reader hears each chart's picked point as the card prints it.
- **MICRO UI and LIVE** (#332): the settings card's Bluetooth and Sound switches toggle, a LIVE card on sample data says SAMPLE instead of OFFLINE, and units match (BEST 249D next to STREAK 21D).
- **Dotted switches** (#326): CONTRAST: MORE, the shared-link switch and the header pills draw a clean dotted outline on the pixel grid, and every switch has the same pill shape.
- **Editor** (#323, #298): MAKE says when another tab saved the same program, with RELOAD and KEEP MINE. The mic and HAND mode let go when their track ends. Camera and editor state fixes.
- **Likes** (#327, #303): an unlike shows the count right after it, Remember waits until the visit's check-in succeeds, and likes stay in step across tabs.
- **App shell** (#303, #316): a board chunk that fails offline reloads when the network is back, a view that can't load says so, a held T ends when the window loses focus, and a keyboard SHARE takes a fresh PNG.
- **Phones** (#320): a whole card fits above the fold at 320 px, the hero is in the Tab order, and the widget page has the tab bar.
- **Faster pages** (#309, #321, #330, #333): the footer no longer jumps (layout shift on `/browse/` 0.86 to 0.01), cards draw their first frame near the screen one per task, SCENES, LEVELS and MIRROR fit the frame budget on a fast runner, and first-load JS dropped from 149.45 to 140.13 kB gz. Median blocking time on `/` on phones went from 850 to 330 ms in CI.
- **Search** (#310, #318): ABOUT has its own page at `/about/`, titles are title case, Open Graph tags cover the legal pages, redirects take one hop, and the HTML has no validator warnings.
- **Accessibility** (#289): a 24 px card menu target, skip links on blog and legal pages, and the koi style switch on phones.
- **AUDIO and PERSONAL refine** (#343): the interpreter's Chinese line draws without a system font, the radio is push to talk, the track on midnight-circuit plays on, and smaller fixes on both boards. `thermal-puppy` is removed at the owner's call; its old links open the AUDIO board, which now shows its 8 cards as two rows of 4.
- **Cleaner dots** (#275, #276, #277, #279, #285): two dots in one layer no longer touch. Big fills, play and stop buttons and highlights are drawn as a few big dots on a coarse lattice. Outlined boxes and stacked rows share one border, with one separator between rows. Small captions sit on the card grid one tone up, and text smaller than lattice 1.5 draws as plain 5 × 7 glyphs; hero and display numbers keep the smooth face. Big dots ease toward a circle as they grow. `%` and `*` read cleaner.
- **Taps and drags on live cards stay** (#273): sand, mercury, thread and other live worlds no longer reset to pristine soon after the finger lifts. A tap on a slow device still reaches the card, and a hold still engages on a busy page.
- **Lighter boards** (#278, #280, #282): live cards on a board take turns on the clock, so about half of them redraw each frame. Cards at rest reuse their last frame, and the sampler, the corridor, scenes and rasters do less work. Every card draws the same pixels.
- **Widget page** (#274): the TIME, ⌘K and >_ dock sits in the top row, and the 54 px gap above the footer is gone.
- **MAKE, behind its flag** (#274): a kept program link autosaves again, and a paused program shows its note. Each program in the worker gets its own time budget, so a cheap one no longer pauses because a batch ran long.
- **Wave 1** (#265 to #268): range controls say what the card shows, a card's accessible name includes its words, reduced motion shows each card's settled frame, faint labels move one tone up, and wrong words, cut labels and broken card interactions are fixed.
- **Before wave 1** (#216 to #219, #223): MATRIX cards install with the shadcn CLI from `matrix.reactopia.me/r` (#216). Native dialogs, a skip link, landmarks and keyboard paths (#217, closes #208). A card page loads only its own board (#218, closes #214). The React Compiler now compiles the editor, DotCanvas and the card path (#219, closes #207). 112 cards name the work they build on (#223, closes #222).
### For contributors
- **Frame budgets on the buffer path** (#339, #414, #415): `pnpm bench` times the `sampleLayersInto` path the site draws (`BENCH_PATH=object` keeps the old one). SQUARES (12.7 ms) and SCENES (8.9 ms) are still over the 8 ms board budget (#416, CP7). `sq-ammann` keeps each loop step's frame, `sq-hat` repeats its hold through `frameMemo`, and the buffer path can now repeat frames with squares channels. Pixels are the same.
- **Timing gates** (#28, #398): the Voronoi budget is steady on runners, the pond clock is pinned under reduced motion, and a first-load race in the probes is gone. Every metric in the 2x check keeps a margin.
- **Goldens index gone** (#103, #406): postbuild reads `goldens/<board>.json` through `readGoldens()`, and `goldens/hashes.json` is no longer written. The OG cache key is unchanged.
- **File size** (#76, #395): the editor browser probe is split by phase, and the `scripts/site/file-size.ts` allowlist is empty.
- **Design system** (#361): `src/widgets/dot-controls.ts` holds the dot controls (switch, scrubber, transport, dials, rail footer) and their hover, press and focus states (#376, #388, #394). `src/site/controls.css` holds the chrome's `.btn`, `.field`, `.menu-row`, `.icon`, `.status-dot` and the focus ring (#390). `useMenuButton` and one roving group run menus and arrow-key groups (#382). `cardFrame(theme)` is the one card frame, and `scripts/site/theme.ts` fails if `--radius-card` and `cornerRadiusCard` drift apart (#392). `copyLink` and one `copyText` run every copy (#374). `src/site/motion.ts` writes `data-motion` for CSS (#375). Tracking and line height have tokens, and the CSS token lint checks them (#396). `--press-sink-fine` sets the desktop press (#409).
- **Card numbers** (#385): mark a card `numbered: true` and write the name only. `numberBoard()` in `src/widgets/numbered.ts` sets the number where each board is exported.
- **Removed cards and boards** (#369, #387, #381): `removedCards` and `boardAliases` keep every old link, with one-hop redirects in `vercel.json`. `scripts/widgets/removed.ts` checks each retired uid, link form and redirect.
- **Skins and flags** (#367, #371): `SKIN_NAMES` is `oled, nixie, vfd, crt`, and the stage keeps only those paths. `src/media/clack.ts` and the `clack` flag are gone, and `scripts/verify/flags.ts` fails on any "clack" in `src/`.
- **Prefetch and preload** (#365, #366): `intent(load)` in `src/site/prefetch.ts` loads on a 60 ms hover, focus or press. `scripts/site/chunk-graph.ts` writes the chunk graph at build, and postbuild adds `modulepreload` links to each prerendered page.
- **New probes** (#335, #344): `a11y-keys`, `a11y-zoom`, `a11y-contrast`, `a11y-accents` and a worst-case data probe at 1280, 390 and 320.
- **Docs** (#350, #399, #404): this entry through Nov 15, a new README front page, and the CP6 close list with the CP7 and CP8 plan in `docs/CHECKPOINTS.md`.
- **State machines** (#298, #303, #316, #323, #327): `docs/STATE-MACHINES.md` lists the app's 16 explicit and implicit state machines with their states, invariants and transitions, and every confirmed bug has a regression check.
- **Hero faces** (#292): `src/engine/fields/heroFaces.ts` holds the twin, fine and condensed faces; pass `face` to `bigText` or `T.big`. Big glyphs stay on the grid, never spaced off it.
- **First load** (#333): the WebGL2 renderer (`src/components/glLoader.ts`), the camera, `engine/migrate` and HIVE's start button load on demand. `size.ts --modules` prints the biggest first-load modules on every CI build, and `size.ts --check` fails if any of those four returns to first load. Keep a 3 to 4 kB margin under 150.
- **Frame budgets, pass two** (#330): the scenes ray cache, the surface sky per column and the levels floors skip work without changing a dot; `scripts/verify/frame-cache.ts` compares warm frames with cold ones. `BENCH_PATH=buffer pnpm bench` times the path the site draws (#339 decides which one the budget uses).
- **React Doctor** (#308, #314, #329): the score went from 82 to 93. The editor canvas, DotWidget, X-ray, theme controls, `App`, the editor, the inspector and the widget page are split by concern. `DotCanvas` and `DotWidget` keep scoped waivers in `doctor.config.ts`.
- **Probes** (#328): `scripts/lib/chrome.ts` starts Chrome for every probe and retries once; each CI job warms Chrome first; `materials` is split into `materials` and `workshop`; the ⌘K, clipboard, worker and CSP steps wait for real events. The rest is on #224.
- **SEO tooling** (#309, #310, #318): `scripts/ci/lighthouse.ts` runs Lighthouse in the probes job and in the `seo-audit` workflow, `scripts/site/perf-check.ts` guards the page speed fixes, and the audit pins lychee by its SHA-256 (#329).
- **Previews and deploys** (#299): agent branches don't deploy on Vercel; a PR gets a preview only with the `preview` label.
- **Dependencies** (#287): oxlint 1.93 with the lockfile overrides kept, and a minimatch 11 override.
- **Dev log** (#325): `docs/log/2026-11.md` keeps short dated notes for November.
- **Removed cards** (#343): `removedCards` in `src/widgets/manifest.ts` sends a removed card's slug, uid and `?card=` links to its board (`viewFromUrl`), with matching 301s in vercel.json. The uid stays in ids.json.
- **Drawing helpers** (#275, #276, #279): `caption()` and `footer()` in `src/widgets/captions.ts`; `T.dots` keeps a gap, plus `T.dotPath`, `T.fillOn`, `T.dotTri` and `T.peak` in `src/widgets/sites.ts`; `T.rrect`, `T.stadium`, `T.rows`, `T.knockout`, `T.knock`, `T.marker` and `stack()` in `src/engine/layout.ts`. `DESIGN.md` lists them. Use them instead of local copies.
- **Text rule** (#275, #285): `smooth` text below `SMOOTH_MIN_LATTICE` (1.5) draws plain glyphs at twice the lattice. The 0.72 caption tier is gone except on mosaic and the HIVE game page, both written down in `DESIGN.md`.
- **Dot shape** (#277): `easedRoundness()` in `src/engine/renderer/shapePath.ts` is the one place big dots round off. Every renderer and the headless raster draw it.
- **Touching dots** (#276): `scripts/touching.ts` reports site layers whose dots touch, warn-only, at the end of `pnpm verify`.
- **Frame budgets** (#278, #280, #282): `scripts/bench.ts` measures the worst 20-card window a viewport shows, counts GPU-only cards as GPU work, and keeps the 8 ms live-card exceptions in `LIVE_EXCEPTIONS`. Turn-taking lives in `src/engine/clock.ts`; rest-frame reuse in `src/engine/sampler/repeat.ts` (`frameMemo`). `scripts/gates.ts` reports the pass rate of the timing gates in #28.
- **Probes** (#273, #274, #282): `materials`, `audio`, `theme-picker`, `c6`, `editor`, `ir-worker`, `layout` and `life` pass on CI. `waitFor` runs on `performance.now()`, so a frozen `Date` can no longer hang a probe.
- **CI** (#281): a PR push runs only the probes its diff reaches, plus a smoke set (`chunks`, `a11y`, `theme-boot`); label a PR `full-probes` for all of them. `gh workflow run goldens -f branch=<branch>` regenerates goldens on a runner and commits them. Both are in `docs/HARNESS.md`. Before that, #220 moved the browser probes and screenshots to GitHub runners.
- **Testing policy** (#284): `AGENTS.md` asks for one check per fixed bug, a Node check over a browser probe when the browser isn't needed, and a row in `scripts/ci/affected.ts` for each new probe.

## 0.17 · 2026-11-04 to 2026-11-06 · CP5, UI hill climb (PRs #191 to #212)
Milestone `CP5 · 0.17 · UI hill climb` (tracking issue #189), merged to `main` PR by PR. Its remaining issues moved on: #187 (the full accessibility walk) and #188 (rename the falling-blocks card) to CP6, #186 (MAKE layout) to the Backlog. Status: `docs/PROGRESS.md`.
### Added
- **Browse** (`/browse/`, lazy; #182, PR #205): every card from every board in one windowed grid, filtered by board, tag and name, with the filters in the URL (`?in=`, `?tag=`, `?q=`). The header, the palette and the shell (`open browse`) reach it, and it has its own meta and a sitemap entry. Probe: `scripts/site/browse-browser.ts`.
- **Accessibility probe** (#187, PR #195): `pnpm a11y` (`scripts/site/a11y.ts`) runs axe-core on each route and fails on serious or critical findings. Run by hand; not in CI yet.
- **Credit to Henry Li** (`@henry19840301` on X): his ESP-Mosaico concept screens for a 480 × 480 OLED device, posted on 20 Aug 2026, are where the project started. The credit, with links to both posts, is in ABOUT › CREDITS, the essay's Prior art list, the README, and a new opening section of `docs/CREDITS.md` (from `conceptCredit` in `src/widgets/blurbs.ts`, through `scripts/site/credits.ts`). The seven boards that rebuild his sheets (henry, deerflow12, mosaic, henry3, metro, ride, audio) show a credit line under their blurb. Goldens: 0 changed.
- **Brand mark** (PR #212): the M of the dot font on a 5 × 5 dot grid, the accent on its centre vertex. It is the header's home link, the blog and lab nav mark, the favicon and the app and touch icons, all written from `src/site/brand/mark.svg` by `scripts/site/favicon.ts`.
- **`/favicon.ico`** (#198, PR #204): 16, 32 and 48 px, drawn from the app icon by `scripts/site/favicon.ts` (`--check` in `pnpm check`). `public/favicon.svg` uses the dot icon.
### Changed
- **Flags** (PR #200): a release flag comes from the registry default, then `VITE_FLAG_<ID>`, then `localStorage['dot480:flags']`. The URL never sets one: `?flags=`, `?worker=` and `?clack=` do nothing. `likes` is on by default and stays hidden while the likes API answers 404. Probes seed flags with `launch(w, h, { flags })`.
- **MAKE and LAB behind flags** (#178, PR #192): `make` and `lab`, both off by default. Off, they leave the header, tab bar, footer, TOOLS, palette, shell, card actions and sitemap; a MAKE URL or `/lab/` opens the home board.
- **Header and titles** (#179, #180, PR #192, PR #204): the view tabs and BLOG sit in one group; board titles read `NAME: subtitle`, with no DOT/480 and no em dashes, the name in dot type.
- **Widget page** (#183 to #185, PR #191): above 760 × 560 it fits the screen with no page scroll, the card scaled to fit and a side panel; MORE is a real menu button; links and tags look clickable.
- **Card actions** (#181, PR #194): the hover strip that covered the drawing is gone. Each card has one ⋯ menu in its top padding.
- **CI** (#197, #193, PR #199): four parallel jobs (typecheck + lint, verify, build + site checks, mcp) behind the required `check + build` gate, about 2.5 minutes from push to green. One run per push. `pnpm check` is `pnpm check:static && pnpm verify`. The perf report runs on `main` only.
- **React Doctor** (PR #210): `pnpm react-doctor` and a report-only CI job outside the gate, with settings in `doctor.config.ts`. It fixed its first few findings; the rest are #207, #208 and #209.
- **Dependencies** (PR #201, #202, #203): `pnpm/action-setup` 6.1.1, `actions/checkout` 7.0.1, and ten minor and patch updates.
- **Docs**: the live run state in `docs/PROGRESS.md` for CP4 and CP5 (PR #206). Then this file's 0.14 to 0.17 entries, and a sweep of the README, the doc index, `AGENTS.md`, `DEPLOY.md`, `HARNESS.md`, `CHECKPOINTS.md` and the plan status lines for flags, likes, MAKE and LAB, browse and CI.
### Fixed
- **SEO checkup** (#198, PR #204): `/` keeps its own title and canonical; Field IR builds code with `new Function` only in Node, so pages make no eval attempt; the tool dock holds its place from first paint (CLS 0.304 → 0.012 at 1280 px); each page links one stylesheet.
- **Board chunks after a deploy** (PR #211): a board chunk that 404s is tried three times, then the failure is cached for 30 s, so a stale tab no longer requests it in a loop. A stale deploy reloads the page once (at most once per 5 minutes per tab), and a board or BROWSE card that still can't load shows RELOAD (`LoadBoundary`). This fixed SURFACES and LOCK not loading in tabs opened before a deploy. Probe: `scripts/site/chunks-browser.ts`.
- **X-ray probe** (#190, PR #199): `scripts/c10-browser.ts` passes on a production build with the flag off and on. The `mcp/` package type-checks again (#193).
- **Accessibility quick fixes** (PR #195): the ⌘K dock button's name includes the text it shows, and the blog post line's BLOG link keeps its underline.

## 0.16 · 2026-11-04 · CP4, flags, SEO, analytics, shell and security (PRs #153 to #177, #196)
Milestone `CP4 · 0.16 · Flags, SEO, analytics, shell and security`, merged to `main` PR by PR. Open: #169 (likes; phase 1 shipped).
### Added
- **Feature flags** (#144, #145, PR #154, PR #173): `src/site/flags.ts`, a typed registry with build values and `kill`, which leaves a feature's chunks out of the build. X-ray is behind `xray`, off by default.
- **SEO** (#146, PR #157, PR #173): `scripts/site/seo.ts` writes `sitemap.xml`, `robots.txt`, crawlable text on board, widget, blog and home pages, JSON-LD, and a dot 404 page served with status 404. `seo-check.ts` checks the build and plays the `vercel.json` routes against `dist/`.
- **Analytics** (#151, PR #171): opt-in PostHog. Nothing loads before Allow; GPC and Do Not Track keep it off; events go through the `/ingest` proxy and carry ids only.
- **Likes, phase 1** (#169, PR #176): Vercel Functions in `api/` over Upstash Redis, weighted and capped, with BotID. A like button on widget pages and gallery programs, shipped off.
- **Shell** (#152, PR #174): one command table drives `help`, Tab completion and did-you-mean.
- **Brand** (PR #168): the public name is MATRIX. The legal pages follow the MIT license, and the README is written for visitors.
- **Repo** (PR #166): MIT `LICENSE`, community files, `THIRD-PARTY-NOTICES.md`, a pinned Node version, and docs scrubbed of local paths.
- **Prose lint in `pnpm check`** (#77, PR #170): `scripts/site/prose-lint.ts` (rules in `prose-rules.ts`) over visitor text, the README and the changelogs; the voice guide `docs/WRITING.md`.
### Security
- **Headers** (#141, PR #153): one header block for every path (the old one skipped `/lab/motion-lab/*`), `frame-ancestors 'self'`, `X-Frame-Options`, COOP and HSTS; no socket sources in `connect-src`.
- **Field IR cost** (#142, PR #155, PR #177): a static cost cap per dot and a frame budget that pauses slow programs.
- **Field IR front end** (#158, PR #160, PR #175): a seeded fuzz check in verify, an allowlist for emitted code, closures only for visitor programs, and a sandbox worker the page terminates after 250 ms.
- **Live board** (#147, PR #156): its URL config and API parsing are locked down; `?np=` is gone.
- **Editor imports** (#143, PR #167, PR #177): documents are validated and grids capped, a bad saved document recovers, and program and document links ask OPEN THIS LINK? first.
- **Navigation** (#148, PR #172): every URL write goes through `src/site/safe-url.ts`, `//path` addresses are cleaned at startup, bad escapes no longer throw, and error boundaries catch render errors.
- **Repo and themes** (#150, #149, PR #159, PR #196): CI actions pinned to SHAs, `.env*` ignored, custom themes stored as a hue, the boot script paints only stored CSS that passes a strict shape test, and test globals are off in production.
- **Trusted Types** (PR #196): two policies (`dot480-svg`, `default`) in `src/lib/trusted.ts`, sent as `Content-Security-Policy-Report-Only`. `scripts/site/csp-browser.ts` walks the pages and fails on any violation.
### Changed
- **Dependencies** (PR #161 to #165): `actions/upload-artifact` 7.0.2, `pnpm/action-setup` 6.1.0, two minor updates, and TypeScript 7.0.2 and `@types/node` 26.6.6 in `mcp/`.

## 0.15 · 2026-11-04 · CP3, kits and new boards (PRs #102 to #140)
Milestone `CP3 · 0.15 · Kits and new boards`: all 11 issues closed. The same days also landed parts of #36 (Backlog, still open) and #20, #21, #34 and #69.
### Added
- **Car dash** (`/dash/`; #125, PR #135): nine cards driven by one 30 s lap that hands over on the first control edit.
- **Faces** (`/faces/`; #127, PR #136): four lit halftone heads whose eyes follow the pointer.
- **Kinetic type** (`/kinetic/`; #129, PR #137): seven effects on one shared word, kept in `?word=`.
- **Micro motion** (`/motion/`; #128, PR #138): eleven looping micro-interactions; a tap replays.
- **Charts** (`/charts/`; #132, PR #139): seven dot charts that grow in, morph and read out the nearest point.
- **Watch faces** (`/watch/`; #126, PR #140): eight faces, with moon phase and sun times computed on the device.
- **IQ boards** (#66 to #69, PR #102, #107, #108, #118): noise upgrades, `/oldschool/` effects, `/fractals/`, and `/scenes/` (3D SDF scenes sphere-traced on the CPU).
- **Squares** (#20, #36, PR #112, #114, #123): `sq-hat` and `sq-ammann` aperiodic floors, `sq-arctic`, `sq-sandpile` and `sq-ascii`.
- **Pond** (#36, PR #115, #122): `pond-plankton` (Particle Lenia) and `pond-turing` (Turing skin).
- **Workshop** (#21, #36, PR #116, #121, #124, #134): `mat-lichtenberg`, `mat-erosion`, `mat-frost`, `mat-kintsugi`, `mat-mud` and `mat-fold`.
- **Theme** (#34, PR #117): a CONTRAST: MORE switch and `?hue=` share links.
- **Probes** (#37, PR #113): P0 probes for layout, sticky bars, navigation and focus.
- **Guides** (#77, PR #120): three visitor guides in `docs/guides/`.
### Changed
- **Tokens** (#45, PR #110): a z-index scale, tap sizes and bar heights.
### Fixed
- **Site chrome** (PR #119): a sticky desktop header that hides on scroll down, the footer wrap and overflow found by the P0 probes.

## 0.14 · 2026-11-03 · CP2, foundations and fixes (PRs #79 to #111)
Milestone `CP2 · 0.14 · Foundations and fixes`: all 8 issues closed.
### Added
- **Engine packs** (#62 to #65, PR #89, #91, #96, #105): IQ1 2D SDFs (`src/engine/sdf`), IQ2 smooth minimums, domain repetition and xor, IQ3 shaping and easing (`src/engine/shape`), IQ4 filtered fields for coarse grids.
- **Tixy** (#53, PR #92): the `tixy()` adapter and a card `credit` field. `docs/CREDITS.md` is generated by `scripts/site/credits.ts` and checked in `pnpm check` (PR #109).
- **Blog** (`/blog/`; PR #80, #81, #82, #85, #99): the essay (now `/blog/dot-matrix-essay/`; old essay URLs redirect) and three deep dives, code highlighting, and hero and social images drawn by the engine.
- **Lab** (`/lab/`; #86, PR #87): interactive pieces off the board grid, starting with Field to dots.
- **Checks** (#75, #28, #29, PR #83, #88, #94, #95, #104, #111): one reporter, wall-clock checks warn unless `DOT_TIMING=strict`, steadier timing gates, and a `mat-lens` WebGL parity entry.
- **File-size rule** (#76, PR #93): `scripts/site/file-size.ts` in `pnpm check`, with an allowlist for the current overages.
### Changed
- **Goldens** (#76, PR #101): one file per board, `goldens/<board>.json`.
- **Splits** (#76, PR #93, #97, #98): `verify.ts`, `materials.ts`, `pond.ts`, `App.css` and `mobile.css`.
- **Workshop** (#27, PR #100): cheaper cold first frames, same pixels.
- **Release notes** (PR #79): 0.13 in the LOG and this file.
### Fixed
- **Pond** (#90, PR #97): koi no longer snap back after a feed.
- **Full-bleed widths** (#42, PR #106): `100cqi` replaces `100vw`, so scrollbars no longer push the editor, bars and figures past the page edge.

## 0.13 · 2026-11-01 · PR #78 (`feat/round3`), round 3: workshop, glass and water, squares Q2 and Q3, pond L3 and X1, editor E5 and E6
Merged to `main` as `8a1a6fb` (PR #78). Plans and status: `docs/PROGRESS.md`, `docs/CHECKPOINTS.md` (CP1), `docs/living-matter/`, `docs/EDITOR-PLAN.md`.
### Added
- **Workshop board (M3)** (`/workshop/`): nine materials (knit, denim, paper, wood, leather, sand, ice, mercury, thread) and one light resolver for tilt on both material boards. Goldens: 9 added.
- **Glass and water (M2)**: `mat-lens` (the board's GPU layer), `mat-pool`, `mat-window`, `mat-patch`, `mat-rust`, `mat-candle`; `glass.ts` and `caustics.ts` in `src/engine/matter/`. Goldens: 6 added.
- **Squares Q2 and Q3**: rect cells, teletext sextants, line screens, `lcd` and `grout` skins, the square field pack, `Layer.rotation`, `Layer.motif`, equal-ink morphs. Goldens: 9 added.
- **Pond X1**: `pond-marble`, the daily and ageing pond (`?day=`, opt-in POND MEMORY), board to widget View Transitions, the OPEN card action. Goldens: 1 added.
- **Editor E5 and E6**: frame and document links, remix lineage, EXPORT · DEVICES and QUALITY; the long-press menu, snap cue, sheet detent memory, landscape side sheet, `visualViewport`, `navigator.share`.
- `scripts/site/prose-lint.ts` and `docs/WRITING.md` (visitor prose, plain voice), `docs/CHECKPOINTS.md`, `docs/TIXY-PLAN.md`, `docs/IQ-PLAN.md`, `docs/TILT-CHECKLIST.md`.
### Changed
- `pnpm verify` reports timing budgets as warnings unless `DOT_TIMING=strict`. The X-ray probe applies the squares form hook. The essay got a plain-voice pass.

### Pond L3 (part of 0.13)
Plan: `docs/living-matter/L-pond.md` §L3; as built: `docs/LIFE.md` "L3".
### Added
- **Pond depth:** koi hunger (sated koi ignore food), feeding bursts and gulps, circling back to a missed pellet; startle contagion (a cascade of at most 3 koi); day and night by the hour (render-only: the moon's reflection, dimmer whites, fireflies' stars, a thinner terrarium floor at night); salt on the slime and a lantern on the fireflies (holds).
- **DOTS / TYPE switch** on `pond-koi` (`glyphs`): the same scene in 5×7 font glyphs on 6×8 tiles; shown on hover or focus, default DOTS.
- **Tilt and light on the pond:** `pond-koi` reads the light hub (`pondSources`); `rippleTilt` (new, `rippleStep` untouched) sloshes the water, `lightSrc` 1 lights the koi by tilt.
- `scripts/life-l3.ts` (in `scripts/life.ts`); `scripts/life-browser.ts` covers all six cards at 375 and 390 px (phone fps tier, swipe, tap, hold) and reduced motion.
### Changed
- The koi flick threshold is 200 cells/s (was 90, reached by ordinary mouse moves); the hover wake follows the pointer's speed.
- Goldens: 0 changed (frames at rest equal the L2 frames bit for bit).

## 0.12 · 2026-10-30 · PR #10 (`feat/round2`), PR #11 and PR #50, round 2: materials, pond, squares, card size, editing on canvas, the worker trim, themed essay and legal pages
Merged to `main` as `2b4780e` (PR #10), `bcacd5a` (PR #11) and `238e68a` (PR #50). T5 and T6, also in PR #10, have their own entries below. Status: `docs/PROGRESS.md`; plans: `docs/LIVING-MATTER-PLAN.md`, `docs/living-matter/`, `docs/EDITOR-PLAN.md` §8.3, `docs/LAYOUT-THEME-PLAN.md` (T3).
<!-- TODO(later): confirm whether T5 and T6 (PR #10) and Foundation round (PR #9) entries below should keep [Unreleased] tags or be grouped into release notes -->
### Added
- **Materials board (M1)** (`/materials/`, ENGINE, lazy): `mat-loom` (a weave you can tie up, 40 fps), `mat-knob`, `mat-grille`, `mat-marble` (an engraved clock) and `mat-terrazzo` (a month of chips), all lit by the light hub. `src/engine/matter/` (not in the engine barrel): relief and AO, Kajiya–Kay anisotropic sheen, matcaps, weave drafts and relief, stitches, marble and terrazzo. `Control.map` (opt-in) maps a pointer straight to a value, so a tap on the knob's arc sets it. Checks: `scripts/materials.ts` (52), `scripts/materials-browser.ts`; goldens: 5 added.
- **Pond board (L1)** (`/pond/`, PLAY): `pond-koi` at 30 fps. `src/engine/life/` (lazy, under the determinism lint): wave-equation water, dot micro-glyph tiles, koi spines, bodies and Reynolds steering, the koi pond world. Hover or touch forks a live world (a tap or click drops pellets, a hold lures), which heals back to the pristine loop when idle. Main thread only: the worker build stubs the board. Doc: `docs/LIFE.md`. Checks: `scripts/life.ts` in verify (46), `scripts/life-browser.ts`.
- **Squares board (Q1)** (`/squares/`, ENGINE): `sq-stack` (falling pieces that fuse; was `sq-tetris`, renamed in #188), `sq-quads` (a face in 1,201 quads), `sq-blob` (terraced metaballs) and `sq-gameboy` (a four-shade LCD clock). `src/engine/squares/`: join masks, joined-cell geometry, the sampler's join pass and `{grid.gap}`, Canvas / SVG / WebGL join renderers behind hooks (`sampler/ext.ts`, `renderer/ext.ts`). Checks: `scripts/squares.ts` in verify, `scripts/squares-browser.ts`; goldens: 4 added.
- **Editing on canvas (E3):** handles for a sites ring's radius and sweep (whole cells, the sweep ends on a dot), a disc's radius and a line's ends; spec layers move in whole cells and an IR field's bounds resize from four corners; text typed in place in the frame's own dots (one undo step, Esc cancels); a quick bar over the selection (TONE, LATTICE − / +, SIZE, EDIT, INK, PICK); the eyedropper (I, PICK, Alt-click).
- `scripts/site/shots.ts` (`pnpm shots`): screenshots of every page and UI state in every theme, with a contact sheet; pond, squares and materials included.
- `docs/POLISH-PLAN.md`: the site audit and the polish phases P0–P3, queued after round 2.
### Changed
- **Card size (PR #50):** 3 big cards a row again by default at 1440 (restoring impact from T3's 5-card grid); CARD SIZE option (large / medium / compact) in the THEME popover, TOOLS sheet and ⌘K palette (`html[data-cards]` `l` / `m` / `s`, stored in `localStorage` `dot480:cards`, set before first paint by the boot script); track minimum clamp with `--board-cols-max` (large 3, medium 4, compact uncapped; dense boards +1) and `--board-cols-min` (2 on phones at compact); orphan container queries keyed by size.
- **Sample worker trim:** the worker imported every board; it now loads only the requesting card's board chunk, once per page. Worker initial load 178.31 → 17.14 kB gz; first load unchanged. `size.ts --worker` reports each board's chunks and fails if the squares joint code or the pond's tiles reach a worker chunk.
- **Essay, `/privacy`, `/terms` and the X-ray follow the theme:** the same no-flash boot script (one CSP hash for all four pages), the app's links there carry the theme along, essay figures read the theme tokens (photo and camera figures stay dark insets on paper), X-ray guides use the scheme's tint. `theme.ts --check` holds the essay and legal text to 4.5:1 in all 14 themes.
- **Board grids (T3):** density per board (hero, standard, dense) drives auto-fill grids; square cards capped at 62svh; centred orphan rows; a one-line intro on phones, and ALL scrolls with the group strip.
- **VFD and LED skins take the theme's accent** (the accent stays exact); Nixie and CRT keep their own colours.
- **Materials cold first frames 2–4× cheaper** (pixel-identical, all 187 goldens match): the bakes do less work, in small per-row helpers.
- LOG: public release 0.12 ("Materials, pond and squares") in `src/changelog.ts`.
### Fixed
- Round-2 integration: the card spec carries `style.gap` and a JSON `join` (cards with `shapeOf` or a function join are refused with that reason); the X-ray probe applies the gap clamp; the golden key check keeps the legacy prefix; the fps check reads DESIGN.md's table; a stale `dist/` is reported, not judged; every CDP call has a timeout and `life-browser` has a watchdog; load factors are sampled next to the timed code.
- The phone editor went blank (its scroll lock shared the lock button's class).
- PR #11: the desktop editor re-measures its height when the site bar grows after mount (the lazy tool dock), so it no longer runs 11 px past the window.

## [Unreleased] · 2026-10-29 · T6 type, contrast and the custom hue (round 2)
Plan: `docs/LAYOUT-THEME-PLAN.md` §1c #3 and #15, §4 Custom hue, §5 T6. Status: `docs/PROGRESS.md`.
### Added
- **Custom hue** (`src/site/theme/custom.ts`, lazy): an 8th THEME swatch opens a hue slider over 36 generated dots. The browser runs the same generator as the presets; chroma and lightness come from the neighbouring presets and are clamped by the rules, so every hue (swept 0–359 × 2 schemes in `scripts/site/theme.ts`) passes them. The CSS is stored with the choice and replayed by the boot script (no flash).
- **`prefers-contrast: more`:** per theme, label, mute and accent text at ≥ 7:1, the glyph grey at ≥ 4.5:1, hairlines twice as strong, opaque raised layers.
- **Names in dot type** (`src/components/DotName.tsx`): board names and the widget page's card name are drawn by the engine through `textAt` and `DotCanvas`, wrapped to their box; the subtitle after the `—` stays a mono label.
- Probes: the layout probe now fails a page with ≥ 10% of its chrome characters under 12 px; `theme-boot.ts` checks a stored custom hue paints before first paint and the contrast-more roles; `theme-picker.ts` checks the custom swatch and slider on desktop and in the phone sheet.
### Changed
- **No contrast waivers:** `--mute` `#6E7278` → `#81858B` (≥ 4.5:1 on every surface), `--dim` is now a non-text glyph grey (`#65696F`, ≥ 3:1), `dark_signal`'s `on-red` is the red's dark ink (white was 3.55:1). Accent text is `--red-text` everywhere (21 rules used `--red`, which fails on paper); a check fails any `color:` that is not a text role. Goldens unchanged (none of these is an engine token).
- **Type:** chrome text is 12 px minimum (120 rules lifted; under 12 only in-card text, keycaps, glyph marks and on-canvas badges). Prose (intro, blurbs, About, changelog) is in Oxanium; `text-wrap: balance` on headings, `pretty` on prose.
- **Skins:** e-ink and flip-disc take a light card's paper and ink; the footer's live number is a dark inset under an emissive skin on a light page (it was dark ink on dark glass); the X-ray HUD figures use `--red-text`.
- Boot script 900 → 960 B budget (the custom hue's style).

## [Unreleased] · 2026-10-28 · T5 theme picker and the switch moment (round 2)
Plan: `docs/LAYOUT-THEME-PLAN.md` §4 Picker, §5 T5. Status: `docs/PROGRESS.md`.
### Added
- **THEME popover** next to DISPLAY ▾ (`src/components/theme/`): SYSTEM / LIGHT / DARK, the 7 accents as 7×7 dot swatches, a tone ramp and a live preview (the popover re-scopes itself to the hovered or focused theme). Opens on 100 ms of hover intent or a click; its content is a lazy chunk. Phones get the same controls in TOOLS › THEME (44 px targets).
- **The switch moment** (`src/site/theme/moment.ts`): a view transition whose halftone front spreads from the pressed control (CSS mask fold, `--dur-wipe` 720 ms). Instant under reduced motion or without the API.
- **Share-link opt-in** (`src/site/theme/share.ts`): copied and shared links carry `?theme=` when the visitor turns it on.
- `scripts/site/theme-picker.ts`: the browser probe for all of it (touch sheet and reduced motion included).
### Changed
- ⌘K: the 15 "Theme: dark_signal…" rows became "Theme: system / light / dark", "Accent: <name>" and "Accent: next". The TOOLS LIGHT / DARK tile is gone (TOOLS › THEME replaces it). An explicit pick drops `?theme=` / `?scheme=` / `?accent=` from the address bar.

## [Unreleased] · 2026-10-28 · Foundation round: F0 engine foundation, T0–T4 layout and themes, E1–E2 editor (branch `feat/foundation`)
Plans: `docs/living-matter/F0-foundation.md`, `docs/LAYOUT-THEME-PLAN.md`, `docs/EDITOR-PLAN.md`. Status and checks: `docs/PROGRESS.md` › Foundation run.
### Added
- **TILT on phones (F0.7–F0.8):** a TILT row in the TOOLS sheet asks for motion access once (iOS) and the physics board follows the phone: tip it and the PIT and INK cards fall that way; held upright they heal back onto their loop. `src/site/light.ts` (a lazy `Source`), `src/engine/light/input.ts`; vertical swipes still scroll, and Reduce Motion never starts tilt by itself.
- **14 themes (T4a–T4b):** 7 accents × light and dark, following the system by default. Switch with the ⌘K "Theme: …" commands or the TOOLS LIGHT / DARK row. The CSS, the cards, the widget page, the editor chrome and exports all follow it; a no-flash boot script picks the theme before first paint. OG images and goldens stay `dark_signal`.
- **The frame (T2):** one left edge and a three-step rhythm across the home page, About and the widget page; the dock moved into the top bar; a footer band with a live count of the dots drawn.
- **Touchable hero card (T2):** drop, paste or pick an image and it becomes a live halftone on the home card. The image stays on the device; nothing is uploaded. `src/components/hero/`.
- **Figure legends (T2):** a short legend under the widget card and the essay figures.
- **Editor selection (E2):** multi-select and marquee, groups, locks, align and distribute, smart guides; copy, cut, paste and duplicate across tabs and through the system clipboard (Alt-drag moves a copy); a SELECT bar on phones. Docs migrate from v1 to v2.
### Changed
- **Faster first load (F0.11, T4b):** first-load JS 148.14 → 120.07 kB gz. First-load code imports engine modules by path instead of the `src/engine` barrel (−24.4), and the playground store, the widget registry and the home board left first load (−4.4). `scripts/site/size.ts --check` guards the IR parser staying out.
- **Tokens (T0) and chrome (T1):** one token block (`src/tokens.css`) with a raw-literal lint; first-load CSS 16.68 → 12.54 kB gz; dotted hairlines, one glow, four states on every control, glass on raised layers only, grouped tooltips with dot keycaps; cards have a 12 px radius.
### Removed
- The old MAKE screens (E1): 22 files, −2,264 lines; the one editor replaced them.
- Round-2 cleanup: `src/components/dwitter/DotsRepl.tsx` and `RemixGraph.tsx` (unused since the editor; RemixGraph is restorable for E5) and `scripts/export-chrome.ts` (it drove the removed playground export panel).
### Tooling
- CI runs the CSS token lint and re-runs `scripts/site/theme.ts --check` after the build (the `dist/index.html` boot-script check). `scripts/spec.ts` and `scripts/physics.ts` use the shared golden key helpers (`scripts/lib/goldenKey.ts`). `src/spec/validate.ts` loads the IR noise pack itself. The essay's sim figure leans the hourglass through the light hub.

## [Unreleased] · 2026-10-27 · ALGORITHMS board (branch `feat/algorithms`)
Doc: `docs/ALGORITHMS.md`.
### Added
- `src/engine/algo/`: `stipple` (weighted Voronoi stippling, Secord 2002: Lloyd relaxation with a bucket ring search, then a Voronoi-neighbour walk; lazy, cached iterations), `attractorDensity` (Clifford / de Jong log-density histogram; deterministic `dsin` / table `tsin`; a collapse guard that nudges out of periodic windows), `wfc` (simple tiled Wave Function Collapse with AC-3, chronological backtracking, fresh seeds and a scrubbable option history), `dla` (off-lattice diffusion-limited aggregation with circle jumps, a near-distance map and bisected contacts).
- Board `algorithms` (`/algorithms/`, ENGINE group, 2 columns, its own lazy chunk): `algo-stipple` (the moon in 2,400 Lloyd-relaxed stipples), `algo-attractor` (a drifting Clifford attractor), `algo-collapse` (a knot that ties itself, tile by tile), `algo-aggregate` (frost from one grain, with a live fractal-dimension readout). Each card's t = 0 is the finished picture; red marks only the live front.
- `scripts/algorithms.ts` (run by `pnpm verify`): determinism, invariants (stipples on the density, a consistent WFC tiling with a monotone history, non-overlapping DLA discs touching their parents, D in 1.6–1.85, no attractor collapse along the card path) and timing budgets scaled by a measured load factor.
- Goldens: 4 new presets (`algo-*`, t = 0 and t = 1.3); the existing hashes are unchanged.

## [Unreleased] · 2026-10-26 · UX U2–U4, U5 DISPLAY menu, cleanup (branch `feat/ux-u0-u1`)
Build log: `docs/UX-PLAN.md` §9. Built by parallel agents in worktrees, merged and fully checked once.
### Added
- **U2:** card hint verbs; the card action strip ⓘ / REMIX / LINK / PNG (`DotWidget.tsx`, `xray/store.ts` `cardAction`, `src/export/still.ts`); X-ray SUMMARY tab and glossary (`src/components/glossary.ts`); X-ray as a bottom sheet at ≤ 760 px.
- **U3:** EXPLORE / MAKE (TUNE · COMPOSE · CODE · DRAW) / ABOUT; the pure URL resolver `src/site/views.ts` with an alias table for every old `?tab=` / `?board=` / path; lazy `About.tsx`; `src/site/shortcuts.ts`; 4 `ux:` verify checks.
- **U4:** `src/site/pro.ts` (Pro mode: `?pro=1` / `localStorage`), `src/components/More.tsx` (remembered folds), staged makers per UX-PLAN §5.4, a single column on phones.
- **U5 slice:** the DISPLAY ▾ menu (`SkinSwitcher.tsx`) replaces the 7 skin buttons.
- `docs/SHARE-PLAN.md`: widget metadata, slug + short uid links (`/widget/<slug or uid>/`, room for org scopes), a widget page with iOS-style pill action bars, copy/share/embed, the shadcn registry.
- AGENTS.md › Testing: module-level checks while iterating; the full suite before a push or merge of bulk work, or after core changes.
### Changed
- GALLERY is gone (`?tab=gallery` opens EXPLORE). LOG moved into ABOUT. Share links write `?make=code&p=`.
- The device plotter's `plotterSVG` is renamed `penPlanSVG`. `STAGE_COLORS` uses `value`, `dotFaint` and `bg` tokens (same hex). `scripts/c10.ts` runs under verify.
- Probes use the new URLs (`studio-browser` and `dots-browser` add `&pro=1`); `c10-browser` expects the SUMMARY tab.
- First-load JS 142.9 → 143.87 kB gz.
### Fixed
- `packages/README.md` described `@dot480/core/spec` as card spec v0.

## [Unreleased] · 2026-10-24 · UX U0 + U1 (branch `feat/ux-u0-u1`)
Plan: `docs/UX-PLAN.md` (low floor, high ceiling); the build log, with what, why, checks and pending items, is §9.
### Added
- **App**
  - Grouped board picker `src/components/BoardPicker.tsx`: group tabs and chips on desktop, one native select at ≤ 760 px.
  - Groups and plain labels in `src/widgets/manifest.ts`: `boardGroups` (START HERE, INTERFACES, DATA, PLAY, ENGINE), `boardLabel`, `groupOf`, `liveBoards`.
  - START HERE is a curated tour (henry, mosaic, physics, heal, levels, instrument, cinema); every other board has exactly one home group.
  - One-line board descriptions in `src/widgets/blurbs.ts` (a lazy chunk, read via `src/components/useBlurbs.ts`), shown under the board title.
  - A dismissible intent line above the boards, with an essay link; dismissal persists in `localStorage` (`dot480:intro`).
  - The URL follows every view (`syncUrl` in `src/site/meta.ts`): the path names the board, `?tab=` names other views; Back / Forward walk them (`popstate`).
  - LOG: public release 0.10 "Easier to find your way" (`src/changelog.ts`).
- **Tooling:** `scripts/verify.ts` checks the picker groups, unique labels, a blurb per board and that old paths (`/light/`, `/glyph/` → lock) still resolve.
### Changed
- **Perf:** the audio engine left the first load (`src/audio/AudioCards.tsx`, lazy on INSTRUMENT / SCOPE): first-load JS 148.9 → 142.9 kB gz (budget 150).
- **App**
  - The footer is plain ("EVERY PIXEL IS A DOT SAMPLED FROM A FIELD"), with HOW IT WORKS (essay) and SOURCE links; the "STATUS: NOMINAL" filler is gone.
  - The header LIVE badge shows only on boards that stream live data (`liveBoards`: live, surfaces), as LIVE DATA.
  - The brand label shows the tab name; WORKSPACE no longer reads "PLAYGROUND".
  - Essay links are root-absolute (`/essay.html`), so they work from `/<board>/` paths.
  - Palette board entries use the plain labels and still match on the board id.
  - At 375 px the nav wraps so DRAW is reachable, and the first card starts at about 360 px (was about 640 px).
- **Tooling:** `scripts/site/mobile.ts` and `scripts/audio-chrome.ts` drive the new picker; the first-load check allows the idle-loaded blurbs and command-layer chunks.
### Fixed
- The ⌘K palette and the dot shell listed placeholder skins (`lcd`, `e-ink`, `none`, marked "soon"); both now read the real list from `src/engine/display/names.ts`.
- The dot shell's `skin` command no longer says "display skins land with C7".
- The shell leaves 64 px of bottom room so the dock no longer overlaps it.
### Docs
- New: `docs/UX-PLAN.md` (research, audit, the ladder, phases U0–U6, the build log) and `docs/README.md` (an index of every doc with its status: current, reference, historical).
- Rewritten for the current code:
  - `README.md`;
  - the `docs/DOT-MATRIX-ENGINE-PLAN.md` module map and subsystems;
  - the status boards in `docs/PROGRESS.md` and `docs/WEB-PLAN.md`;
  - `docs/DEPLOY.md` deep links (URL history);
  - the LOG tab's "coming up" list (U2, U3, U5, C1).
- `AGENTS.md`: the engine APIs now include WebGL2, the renderer choice includes `webgl`, and a short "The site" section covers goldens, the first-load budget and board ids as URLs.
- Status banners on finished or historical docs: MASTER-PLAN, ADVANCED-PLAN, MOTION-INTERACTION-DEPTH, ADVERSARIAL-REVIEW, VERIFICATION-16POINT, BLOCK-INVENTORY and HARNESS.
- Stale code comments fixed: `ir/reference.ts` (GPU parity), `studio/adapter.ts` (spec v1), `mcp/src/author.ts`, and `site/meta.ts` (script paths).

## 2026-10-24 · `43eb614` (PR #5): Vercel only
### Added
- **Deploy:** `vercel.json` with the SPA rewrite, the security headers (CSP, `nosniff`, referrer and permissions policies) and caching that the Cloudflare files carried.
- OG URLs fall back to `https://$VERCEL_PROJECT_PRODUCTION_URL` when `SITE_URL` is unset (`scripts/site/postbuild.ts`).
### Changed
- Vercel auto-deploys `main` to production and every PR to a preview; CI only checks and builds.
- `docs/DEPLOY.md`, `docs/WEB-PLAN.md` and `docs/PROGRESS.md` describe the Vercel setup.
### Removed
- The Cloudflare Pages setup: the wrangler deploy job in `.github/workflows/ci.yml`, `public/_headers` and `public/_redirects`.

## 2026-10-23/24 · PR #4 (`feat/p1-complete`), part 3: P5–P6 and the Web plan (W0, C2–C8, C10, lift)
Merged to `main` as `bc5fcaa` on 2026-10-24. At merge: 173 presets, `pnpm golden --check` matches all, first-load JS ≈ 149 kB gz.
### Added
- **Engine (P5)**
  - P5-A WebGL2 renderer (`src/engine/renderer/webgl/`): instanced squircle quads, IR on the GPU via `emitGLSL`, lost-context recovery; `gpu` board (up to 507k dots).
  - P5-B struct-of-arrays `DotBuffer` (`src/engine/buffer/`), `renderer/canvasBuffer.ts`, and worker sampling (`src/workers/`) to `ImageBitmap`.
  - P5-C device profiles and `toDevice` (`src/engine/device/`), e-ink / flip-disc / LED / plotter simulators, `surfaces` board ("One Field, Five Surfaces").
  - P5-E IR bytecode VM (`src/engine/ir/bytecode.ts`), C99 interpreter `targets/esp32/dotvm.c`, and Node senders in `targets/` (WLED DDP, AWTRIX, TRMNL, Tronbyt, Glyph Toy); tested against local fakes only.
- **Engine (Web plan)**
  - C2 dot physics (`src/engine/physics/`): pure-in-t worlds, stable fluids, PBD cloth and jelly, disc particles; `physics` board (`phys-*`).
  - C3 growing NCA (`src/engine/nca/`, Int8 lizard asset `src/assets/nca/lizard.ts`, trainer `scripts/nca/train.ts`); `heal` board.
  - C7 display skins (`src/engine/display/`, `src/components/skins/`): oled, crt, vfd, led, eink, flipdisc, nixie as a post-raster stage; `afterglow` raster op.
  - C8 kinetic dot type (`src/engine/type/`): variable stroke font, `typeMorph`, `typeMigration`, `marqueeField`; `type` board.
  - `src/engine/scene`: hall and grid DDA ray casters promoted from `levels.ts` (lv-* goldens unchanged).
- **Authoring (P6)**
  - P6-A card spec v1 (`src/spec/`, `schema/card.v1.schema.json`, `examples/specs/`): validator, preset ↔ spec round trip, `migrateSpec`.
  - P6-B packages (`packages/`): `@dot480/core`, `@dot480/react`, `@dot480/element` (`<dot-card>`) and a shadcn registry (`registry/`); not published.
  - P6-C DOTS tab (`src/components/dwitter/`, `src/lib/share.ts`): Field IR REPL, share links, remix graph.
  - P6-D Dot Studio (STUDIO tab, `src/components/studio/`): layered card document, timeline, state machine, bindings, scorecard and exports.
  - P6-E authoring MCP tools (`mcp/src/author.ts`, `scripts/author/`): `render_card`, `score_card`, `refine_card`, `record_verdict`, `push_to_device` (stub).
  - P6-F essay "Ditherpunk for UI" (`essay.html`, its own Vite entry; `src/essay/`) with 15 lazy live figures.
- **App (Web plan)**
  - W0: lazy boards (`src/widgets/manifest.ts`, one `import()` per board, prefetch on hover/focus; `src/widgets/registry.ts`), other views `React.lazy`.
  - W0: `/<board>/` deep links, runtime meta from `src/site/meta.ts`, crawler pages and OG images from `scripts/site/postbuild.ts`.
  - C4 playable HIVE (`src/game/`, `src/components/game/`, `?board=levels&play=1`): five stages, the queen, high scores, autopilot demo.
  - C5 sound (`src/audio/`): WebAudio synth and drums, lookahead scheduler, meter, mic, REC; `scope` board.
  - C6 camera hand tracking without ML deps (`src/vision/`): HAND mode as a page-wide pointer, shared camera stream (`media/stream.ts`); `mirror-shadow`, `mirror-conduct`.
  - C10 explorable layer (`src/components/xray/`, `src/components/palette/`): X-ray, inspector, time machine, ⌘K palette, dot shell, remix to DOTS / STUDIO.
  - P5-D exports (`src/export/`): APNG, GIF, WebM, MP4, plotter SVG; OG PNG via `scripts/og.ts`.
  - LOG: public releases 0.7 (DOTS), 0.8 (Dot Studio) and 0.9 (the essay).
- **Tooling:** `scripts/site/size.ts --check` (first-load budget 150 kB gz), `scripts/site/mobile.ts` (375 px pass), and headless Chrome checks `c10-browser`, `c6-browser`, `game-browser`, `essay-browser`, `studio-browser`, `skins-browser`, `webgl`, `browser-perf`, `export-chrome`, `audio-chrome`.
- **Tooling:** verify sections for buffer, device, export, DOTS, studio, spec, bytecode, ESP32, physics, type, display, vision, game and NCA.
- **CI:** the bundle budget check and a `site` artifact upload.
- **Docs:** `docs/WEB-PLAN.md` (personal-site direction), `docs/DEPLOY.md`, `docs/NEXT-PLAN.md`, `docs/MARKET-RESEARCH.md` (later marked superseded), `docs/MCP-APP.md`, `packages/README.md`, `targets/README.md`; DESIGN.md "Display skins".
- `.gitattributes` (LF text, binary images); renormalizing changed nothing.
### Changed
- **Lift** (craft pass): `cinema-encore`, `cinema-closer`, `cinema-keeper`, `light-gloss`, `light-fabric`, `live-now-playing` (sun cover, animated EQ), `live-contribs`, `hb-thinking` (new `bud` token).
- Board `glyph` → `lock` (cards `lock-*`); `/glyph/` and `?board=glyph` still resolve via `boardAliases`.
- `DotCanvas` picks `webgl` for cards with tagged layers, else Canvas; registered animated cards sample in the worker.
- The renderer path and the essay no longer import every board (registered presets only).
- Palette and shell search boards through the manifest.
- **Perf:** first load kept under budget: lazy skin overlay, command layer mounted on idle, hand tracker on demand (157 → 148.5 kB gz).
- **Deps:** vite ^8.2.4 and source-map-js ^1.2.2 via an override (Dependabot alerts; supersedes #3).
### Fixed
- Skins: boards opened with `?skin=` stayed OLED once the overlay became lazy.
- C10: X-ray hover through the OLED skin wrapper; the key that mounts the idle command layer is replayed; probes register on commit.
- C6: hand tracking capped at ~45 fps on average instead of a hard 22 ms gap (back to 28–29 fps).
- The camera hand pointer id maps to a number in physics and heal.
- HIVE: the covered levels board stops rendering while the game plays (initials entry lost letters).
- Levels: PRESS START fits its button.
- The draining hourglass heap and the flag's perspective corner stay on the card (CI failed at hh:mm:00–01).
- Mobile: view tabs and playground controls get 24 px targets; STUDIO timeline rows no longer overflow at 375 px.

## 2026-10-22/23 · PR #4, part 2: P2 interaction, P3 depth + Field IR, P4 living boards
### Added
- **Engine (P2)**
  - `Control` contract in `src/engine/context.ts`: cards declare `controls`; the input layer edits `data` and fills `hover`/`pressed`/`focus`.
  - P2-A input layer (`src/engine/interaction/`): `toLocal`, `pick`, drag/release/key values; `useControlInput` and an a11y `ControlOverlay`.
  - P2-H released touches linger 520 ms for ripples; P2-I `size` only re-grids, so controls survive it.
  - P2-J board-level shared data (`BoardDef.shared`).
- **Engine (P3)**
  - P3-A Raster stack (`src/engine/raster/`) and light stack (`src/engine/light/`): blur, morphology, SDF heights and normals, Lambert/Phong, bloom.
  - P3-E Field IR v0 (`src/engine/ir/`): parser, JS and GLSL backends, JSON, reference interpreter; `scripts/ir.ts`, `goldens/ir-glsl.json`.
  - P3-F multi-tone layer `Layer.toneOf`; `toneRamp` returns one layer.
  - P3-G materials as dot vocabularies (`src/engine/light/material.ts`): matte, gloss, glass, emissive, metal, fabric; wall-clock `sunAt`.
- **Engine (P4)**
  - P4-A SimFields (`src/engine/sim/`): deterministic fixed-dt stepper with checkpoints; Gray–Scott, falling sand, Life.
  - P4-D migration and SDF morph (`src/engine/migrate/`): Hilbert-rank pairing, `DotCanvas` `migrate` transient.
  - P4-F halftone ladder with STBN (`src/engine/halftone/`) and webcam capture (`src/media/`).
  - P4-G `describe()` (`src/engine/describe.ts`) and Agent Heartbeat as an MCP App (`mcp/`, deps in `mcp/` only).
- **Boards**
  - P2-B/E Components v2: `ui-segmented`, `ui-stepped-slider`, `ui-knob`, `ui-stepper`, `ui-check`, `ui-tabs`, `ui-progress`, `ui-loaders`, `ui-keypad`, `ui-text-field`, `ui-chips`, `ui-toast`.
  - P2-C **Instrument** (`instrument.ts`): knobs, crank, XY pad, 16-step sequencer, transport, meter.
  - P3-B **Cinema** (nine Afterlight posters), P3-C **Levels** (nine HIVE game-world cards), `light`, `ir`.
  - P4-B **Heartbeat** (`heartbeat.ts`): tokenized agent presence states; P4-C **Glyph** lock board; `sim`; P4-E `live` (`src/data/`: poll, broadcast, websocket, mediaSession); `mirror`.
- **Tooling:** `pnpm snap --ctx '<json>'` for state snapshots; dev latency probe `src/hooks/latencyProbe.ts` (`__dotLatency()`).
- **Docs:** DESIGN.md "Interaction" tokens and "Agent presence".
### Changed
- P3-D lift: `silhouette`, `thermal-puppy`, `vision-camera`, `ev-charge`; P2-D lift: `henry-bear`, `sunburst`.
- `ui-toggle` / `ui-slider` draw hover glow and a marching focus ring; segmented controls pass `optionLabels`.
- Toast becomes a dismissible two-toast notification stack.
- Input commits inside its rAF: input latency p50 ~35 → 16.8 ms, p95 ~65 → 40.4 ms (dev build, headless Chrome).
### Fixed
- P2-F browser and a11y pass: radiogroup focus follows a pointer pick; the WORKSPACE preview honours `springKeys`; cards are `<div>` instead of `<article role=…>`.

## 2026-10-22 · PR #4, part 1: P1 complete, P0 leftovers
### Added
- **Engine:** `splitFlapCells` and a `burst` preset flag with `ctx.since` (live sampling for 1.2 s after the minute tick).
- **Boards:** **Departures** flagship (`src/widgets/boards/departures.ts`): split-flap list, Swiss station clock, platform flip, countdown, line map, service status.
- **App**
  - P1-A board-to-board exit → enter transition (`DotCanvas.exit`, `cardMotion()`, `useExitSwap`, `VIEW_EXIT_MS` = 420 ms).
  - P1-B home-clock split-flap on the minute tick.
  - P1-D data springs (`WidgetPreset.springKeys`) on timer, music, fitness and audio-levels.
  - P1-E messages typewriter, audio-levels peak-hold, weather city decode.
  - P1-F Transition Lab in WORKSPACE (`src/components/playground/TransitionLab.tsx`).
  - LOG: public release 0.6.
### Changed
- **Perf (P0-A):** sampler windows, baked photo fields (`baked()`), static sample cache across board visits; mosaic mount 117–200 → about 30–33 ms (gate borderline).
- P0-B: permanent bounds-vs-no-bounds check in verify §14 (all presets).
- P0-C: site literals use `Layer.size` (`T.dots`, metro `afterlight`); verify lints for it.
- Dev: the Vite watcher ignores agent worktrees.

## 2026-10-14 → 10-19 · `fa47cd9`, `4abf78a`, PR #2: motion tests, merge to main
### Added
- **Tooling:** verify §13, 20 checks on the motion primitives (masks, reveal, springs, easing, decode, split-flap).
- **CI:** first green run on GitHub; Linux goldens match the Windows baselines.
- **Docs:** user priority feedback in `docs/PROGRESS.md` (visible work first).
### Changed
- PR #2 (`feat/tile-boards`) merged to `main` on 2026-10-19: TILE boards, Phase 0 and the Phase 1 motion core.

## 2026-10-14 · Phase 0 foundations + Phase 1 motion core
### Added
- **Engine**
  - `src/engine/math.ts`: deterministic `hash32`/`hash01` (murmur3 finaliser), plus `clamp`/`mix`/`smoothstep`.
  - `src/engine/context.ts`: `FrameContext`, `Pointer`, `LayerSource`; `WidgetContext` is now an alias.
  - `src/engine/clock.ts`: master clock. One shared rAF, per-subscriber fps (`t = frame/fps`), pause on hidden page, never resets, `invalidate()` for next-frame redraw.
  - `src/engine/motion/`:
    - masks: bayer, ign, noise, diagonal, wipe, radial, curtain, scan, `ditherEdge`;
    - easing: `cubicBezier`, M3 tokens, durations;
    - closed-form springs and `DataSprings`;
    - buffer-level `revealDots` / `transitionDots`;
    - `decodeText` / `splitFlapText`.
  - `Layer.size` for site layers (split from `lattice`).
- **App**
  - Board entrance: cards reveal on a diagonal stagger with a Bayer mask, and each card samples only when its turn comes.
  - Change dissolve: any card whose dots change (data, minute tick) dissolves old → new in mask order.
  - Both respect reduced motion.
- **Tooling**
  - `pnpm snap --film` (contact sheet + APNG) and `--bar` (candidate vs liked cards at 1×, 3×, blur, silhouette).
  - `pnpm golden [--check]` with `goldens/hashes.json`.
  - `pnpm fidelity` (gates G1–G3, G5 + metrics) and `pnpm bench` (per-board budgets).
- **CI:** `.github/workflows/ci.yml` (check, build, golden check, perf report).
- **Docs:** `docs/STYLE-BIBLE.md` (10 rules extracted from the liked cards).

### Changed
- Animated cards draw imperatively from the master clock; React no longer re-renders every frame.
- The SVG renderer emits `<defs>` + `<use>` grouped by fill, at 2 dp. Board markup is about 4× smaller (deerflow12: 1.39 MB → 359 KB).
- The canvas renderer is batched: one `Path2D` + `fill()` per colour and opacity, instead of one per dot.
- `bounded()` no longer mutates its argument.
- Cover and visibility are decided on the quantized value, so a dot that quantizes to 0 no longer punches a hole.
- The minute tick re-samples only `clock: true` presets.
- `withChrome()` is cached per preset, so the playground preview stops re-sampling on unrelated changes.
- All board hashes moved from `fract(sin)` to `hash01`, and goldens were re-baselined. Liked cards are unchanged; the mini-game star seeds were retuned.
- Acceptance tests moved from `src/engine/verify-acceptance.ts` to `scripts/verify.ts`, so the engine no longer imports widgets.

### Fixed
- **H1:** mosaic `cells()` returned non-zero outside its box. Every preset now renders identically with or without bounds.
- **H4 Draw:**
  - W/H apply on blur/Enter, and resize is undoable;
  - the canvas is DPR-aware;
  - object URLs are revoked;
  - the advertised shortcuts work.
- **M7:** bad lattice values, NaN sites and empty splines no longer throw or corrupt output.
- `superformulaPath` falls back to a circle instead of throwing.
- **Perf:** thermal-monitor heat is computed once per cell, and apps icons are bounded.
- A broken preset renders blank instead of crashing the board.

## 2026-10-14 · `f748396`, `c8af647`: research, planning, changelog
### Added
- `docs/ADVANCED-PLAN.md`: full audit and roadmap. It covers:
  - a baseline benchmark (per-frame vs mount cost, SVG size);
  - findings H1–H4, M1–M10 and Low;
  - a measured performance plan, technique upgrades (halftone, type, motion, testing) and product direction;
  - a phased roadmap and the open decisions.
- `docs/MOTION-INTERACTION-DEPTH.md`: research on animation (load-in, transitions, springs, afterglow), interaction (pointer, press, focus, ripple, fisheye) and depth (blend modes, occlusion moat, lighting, parallax, bloom). Includes an analysis of why level-03, afterlight, mosaic and components work, and a market scan, with sources.
- `docs/MASTER-PLAN.md` (draft v1): phased plan from widget kit to dot-native interface engine:
  - a fidelity rubric and refinement protocol;
  - an Engine 2.0 architecture (`FrameContext`, Layer 2.0, field algebra, motion, SimField, card spec);
  - phases P0–P7, cross-cutting budgets, risks and decisions.
- `public/lab/motion-lab.html` (served at `/lab/motion-lab.html`): standalone live prototype with four tiles:
  - mask transitions;
  - decode scramble plus a closed-form spring;
  - pointer interaction (fisheye, hover glow, press spring, ripple, keyboard focus);
  - Lambert-lit depth with a pointer torch, shadows, moat and bloom.
- `CHANGELOG.md` (this file).
- **Public changelog in the app:** a LOG tab (deep link `?tab=log`) listing releases v0.1–v0.4 and the upcoming phases, written for visitors (`src/changelog.ts`, `src/components/Changelog.tsx`).
- `docs/PROGRESS.md`: handoff checklist of what's done, pending and skipped, per phase.
### Changed
- `docs/MASTER-PLAN.md` → **v2**, after adversarial review by three critics (engine architecture, design/fidelity, vision/research). Main changes:
  - **Fidelity:** split into gates + visual score + life score, with rank-validity calibration; a style bible; a type-scale ladder; a v0–v5 refinement protocol with variants, bar sheets and a human like on heroes.
  - **Architecture:** a `Raster` kind for neighbourhood ops; a `layers()`/`live()` static split; buffer-level keyed transitions with data springs; a 60 Hz master clock; hit-testing as data; a fixed-rate SimField; an integer hash.
  - **Field IR:** promoted to a core deliverable.
  - **Perception Lab:** a new track (DeviceProfile, HVS-SSIM, halftone ladder, display simulators).
  - **Flagships:** sharper hero boards (Departures, Instrument, Cinema, Levels, Glyph, Agent Heartbeat, Five Surfaces).
  - **Backlog and scope:** a lift backlog for the weakest cards; an explicit cut list.

## 2026-10-13 · `d2bbb22`: rebuild all boards on the 144×144 TILE standard
### Added
- **Engine:**
  - per-layer coarser `lattice` and `origin`, and explicit dot `sites`, so bigger elements use bigger dots instead of clusters;
  - `Field.bounds` (`CellBounds`), so the sampler visits only the cells a layer can light;
  - cell-space layout helpers in `src/engine/layout.ts` (`textAt`, `placeCells`, `ringCells`, `barsAt`, `polylineCells`, `spriteAt`, …);
  - the Scale2x `smooth` display weight for big type;
  - a pure-TS SVG path rasterizer (`fields/svgPath.ts`), so icons render headlessly.
- **Widgets:**
  - all seven reference boards rebuilt as `src/widgets/boards/*` (henry, deerflow12, mosaic, henry3, metro, ride, audio) on `TILE` with dot-drawn chrome (`chrome: 'dots'`);
  - the new **components** board (toggle, pill, slider, icon button, status dot);
  - shared sprites in `src/widgets/sprites.ts`.
- **Tooling:** `pnpm snap`, headless PNG snapshots of cards and boards in `.snapshots/` for reference checks.
- **App:**
  - animations pause off-screen and when the tab is hidden;
  - `prefers-reduced-motion` support;
  - DPR-aware canvas;
  - a responsive 3 → 2 → 1 column grid;
  - card accessibility labels (`role="img"`).
### Changed
- The `gridSampler` composites layers by maximum value, with lattices first and card cells under lit lattice dots and sites covered.
- `DESIGN.md`, `README.md` and `docs/DOT-MATRIX-ENGINE-PLAN.md` document the TILE typography tiers and lattice/sites/bounds.
### Removed
- The 40+ legacy single-file widgets in `src/widgets/*.ts` (replaced by the board files).
- Unused shadcn UI components (`src/components/ui/*`), `ThemeProvider`, `components.json`, and template assets.

## 2026-08-24 · `6c526fe`: verification script, Draw and Gallery tabs
### Added
- `pnpm verify` (`src/engine/verify-acceptance.ts`): engine acceptance tests.
- A **Draw** tab: a grid drawing canvas, toolbar, reference image panel, Bresenham lines and field export (`src/components/draw/*`, `src/hooks/useDrawBoard.ts`, `src/lib/*`).
- A **Gallery** tab and a playground data editor (per-preset sliders).
- A recorder widget.
### Changed
- Corrected the 3D projection maths in `projection3D.ts` and the engine plan.
- Refined the icon SDF, the halftone, polar, scatter and warped fields, and the sampler.
- Updated `ADVERSARIAL-REVIEW.md` (final pass verdict) and `BLOCK-INVENTORY.md` (widget coverage).

## 2026-08-22 · `278cf24`: Dot/480 engine, widgets and docs
### Added
- **Engine** (`src/engine`, framework-free):
  - the `Field → Grid Sampler → Renderer` pipeline;
  - generators: bitmap font, CJK fallback, halftone, heatmap, icon SDF, polar, 3D projection, scatter, spline, warped, waveform;
  - quantize and jitter;
  - squircle dot shapes;
  - SVG and canvas renderers;
  - theme tokens.
- **App:**
  - board view with `DotCanvas` and `DotWidget`;
  - playground (controls, photo upload, export, gallery, preview);
  - `useDotField` hook.
- About 40 widget presets (clock, timer, weather, fitness rings, music, messages, thermal monitor, metro line and more).
- Reference images in `public/images/`.
- Docs: `DOT-MATRIX-ENGINE-PLAN.md`, `ADVERSARIAL-REVIEW.md`, `BLOCK-INVENTORY.md`, the PRD and step handoffs.
- shadcn UI components and Tailwind wiring.
### Changed
- `AGENTS.md` clarifies the engine dependency rule.
- `README.md` describes the architecture and usage.

## 2026-08-22 · `0e5e97a`: Tailwind and import aliases
### Added
- Tailwind CSS v4 via `@tailwindcss/vite`.
- `@/` path aliases in Vite and TypeScript.

## 2026-08-22 · `8002c2d`: first commit
### Added
- Vite + React + TypeScript scaffold, oxlint config.
- `AGENTS.md` (invariants) and `DESIGN.md` (tokens, colours, typography, components).

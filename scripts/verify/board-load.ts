/**
 * What a board does when its chunk loads and before its first draw (#794). The live sweep's slowest board pages each
 * spent 20 ms of a runner's main thread evaluating their board's chunk, at 4x CPU in Lighthouse's count about 80 ms in
 * one task. Pinned here, one check each:
 *   - SQUARES drew the mirror's test portrait and imported it from the MIRROR board, so /squares/ and every
 *     /widget/sq-* page also loaded and ran the mirror board's chunk. The portrait lives in its own module now.
 *   - MIRROR's Hand Pond built its hand mask, and LEVELS' LOCK-ON its whole city, when the module loaded. Both build
 *     on their first draw now, so a page where the card draws in the worker or not at all never pays for it.
 *   - PHYSICS' world cards stepped their whole lead-in (up to 4 s of steps) in the first draw: FLAG's cloth was a
 *     176 ms task at 4x when it came up in ALL's search. They warm up in slices first now (`prepare`), and the first
 *     draw after it steps nothing and shows the frame a cold draw shows.
 *   - LIGHT built every card's rasters (heights, normals, the ON AIR bloom, SECTOR LIGHT's tables) when its chunk
 *     loaded: 62 to 97 ms at 4x in ALL's search, where any key can bring a LIGHT card up. Each builds on first use now.
 *   - HEAL stepped each run's whole lead-in (90 and 42 automaton steps) in the first draw, /heal/'s longest task. Both
 *     cards warm up in slices first now, like PHYSICS.
 *   - WORLD TREE grew its roots, sprigs, bark and blossoms when its chunk loaded: 31 ms of a runner in one task on
 *     /widget/tree-timelines/. Only the crown (the tip controls need it) grows at load now; the rest are bake parts
 *     the card's `prepare` runs in slices, and a draw that comes first finishes them.
 *   - MOSAIC's EV Charge lit its car's 7,200 cells inside its first sample: on /dashboards/ the longest frame a tap
 *     waited in. The card lights them in row slices before the first draw now, and draws the same dots.
 *   - MOSAIC's Vision Camera worked out its desk's 16,272 cells inside its first sample, /widget/vision-camera/'s
 *     longest task. It works them out in row slices before the first draw now (the car's helper), and draws the same dots.
 *   - CINEMA's posters baked their scenes (57 x 57 lattice dots, 9 samples each) in the first draw: up to 190 ms of a
 *     laptop, /widget/cinema-exit-14/'s and /widget/cinema-keeper/'s longest task. They bake in slices first now.
 *   - LOCK's IDLE stepped its Gray-Scott lead-in (about 78 steps) in the first draw. It warms up to the clock in slices.
 *   - MIRROR's Hand Pond built its hand mask in the first draw after its warm-up. The warm-up builds it now.
 *   - MOSAIC's Thermal Monitor worked out its heat and filled its tone ramp in the board's first-draw effect (the dot
 *     estimate reads the ramp's bounds), most of a 58 ms task on /mosaic/ at 4x. Its warm-up does both now, the ramp's
 *     pass in a task of its own, and EV Charge fills its ramp the same way after its rows.
 *   - POND's KOI drew its first frame's scene inside React's commit (54 to 59 ms traced at 4x on /widget/pond-koi/).
 *     Its warm-up draws that scene into the raster now and the frame finds it there, and it warms to the clock.
 *   - WORLD's MOUNTAIN TRAIL built its whole scene (the peak's relief, a 580k-point projection splat run twice, the
 *     sites) in one go, and its hiker's aria-valuetext asked for it during the card's render: /world/'s and
 *     /widget/world-trail/'s longest task. The readout reads the heights only now, and `prepare` bakes the scene in
 *     slices; the sliced scene is the one-go scene, value for value.
 *   - HENRY3's Silhouette worked out all 20,736 halftone cells inside its first sample, /widget/silhouette/'s longest
 *     task. It works them out in row slices before the first draw now, and draws the same dots.
 *   - WORLD's DAY AND NIGHT scanned the 16,200-cell land mask on every draw for its "% of land in daylight", with an
 *     `isLand` call and three trig calls a cell: most of /widget/world-daynight/'s longest task, the card's first draw in
 *     the page's first React render. One pass over the decoded mask now, with the trig worked out a row and a column,
 *     and the share is the same number to the bit. The earth's sites keep their latitude trig, so a draw's daylight test
 *     is one trig call a site, and the earth's tiers skip a `minGap` pass that never dropped a site.
 * Run alone: `pnpm exec tsx scripts/verify/board-load.ts`.
 */
import { execFileSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { dirname, relative, resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import { sampleLayers } from '../../src/engine/sampler/gridSampler'
import { controlValueText } from '../../src/engine/controlText'
import { TWILIGHT, sunHeight } from '../../src/engine/astro/geo'
import { dot480 } from '../../src/engine/theme/tokens'
import type { World } from '../../src/engine/physics'
import { withChrome } from '../../src/widgets/chrome'
import type { WidgetPreset } from '../../src/widgets/types'
import { checker, type Assert } from '../lib/check'

const BOARDS = resolve('src/widgets/boards')

/** Every module a file reaches through relative value imports (type-only imports load nothing). */
function reach(file: string, seen = new Set<string>()): Set<string> {
  if (seen.has(file)) return seen
  seen.add(file)
  const src = readFileSync(file, 'utf8')
  for (const m of src.matchAll(/^\s*(import|export)\s+(type\s+)?[^'"]*?from\s+'(\.[^']+)'/gm)) {
    if (m[2]) continue
    const base = resolve(dirname(file), m[3])
    const next = [`${base}.ts`, `${base}.tsx`, resolve(base, 'index.ts')].find(f => { try { readFileSync(f); return true } catch { return false } })
    if (next) reach(next, seen)
  }
  return seen
}

let loads = 0
/** Fresh instances of a module (each its own copy of every module-level value), as a page that just loaded it has.
 *  Each import names its file, so the verify scan (scripts/lib/import-graph.ts) can follow it, and a counter, not the
 *  clock, keeps two loads in one millisecond apart. The query names this file too: sweep-warm.ts keeps its own counter,
 *  and in one verify worker a shared `?fresh=3` handed this check sweep-warm's warmed copy of light.ts (#794). */
const FRESH = {
  'mirror-pond-rest': () => import(`../../src/widgets/boards/mirror-pond-rest.ts?fresh=board-load-${++loads}`),
  'levels-hud-city': () => import(`../../src/widgets/boards/levels-hud-city.ts?fresh=board-load-${++loads}`),
  'physics-flag': () => import(`../../src/widgets/boards/physics-flag.ts?fresh=board-load-${++loads}`),
  'physics-ink': () => import(`../../src/widgets/boards/physics-ink.ts?fresh=board-load-${++loads}`),
  'physics-pit': () => import(`../../src/widgets/boards/physics-pit.ts?fresh=board-load-${++loads}`),
  'physics-splash': () => import(`../../src/widgets/boards/physics-splash.ts?fresh=board-load-${++loads}`),
  'light': () => import(`../../src/widgets/boards/light.ts?fresh=board-load-${++loads}`),
  'light-sector-scene': () => import(`../../src/widgets/boards/light-sector-scene.ts?fresh=board-load-${++loads}`),
  'heal': () => import(`../../src/widgets/boards/heal.ts?fresh=board-load-${++loads}`),
  'tree-grow': () => import(`../../src/widgets/boards/tree-grow.ts?fresh=board-load-${++loads}`),
  'mosaic-photo': () => import(`../../src/widgets/boards/mosaic-photo.ts?fresh=board-load-${++loads}`),
  'world-trail-scene': () => import(`../../src/widgets/boards/world-trail-scene.ts?fresh=board-load-${++loads}`),
  'henry3': () => import(`../../src/widgets/boards/henry3.ts?fresh=board-load-${++loads}`),
  'cinema': () => import(`../../src/widgets/boards/cinema.ts?fresh=board-load-${++loads}`),
  'glyph': () => import(`../../src/widgets/boards/glyph.ts?fresh=board-load-${++loads}`),
  'mirror-pond': () => import(`../../src/widgets/boards/mirror-pond.ts?fresh=board-load-${++loads}`),
  'pond-koi': () => import(`../../src/widgets/boards/pond/koi.ts?fresh=board-load-${++loads}`),
}
const fresh = <T>(name: keyof typeof FRESH): Promise<T> => FRESH[name]() as Promise<T>
/** Run a warm-up runner's slices to the end (at most `max`); the slices it took. */
function drain(run: unknown, max = 5000): number {
  const r = run as { step?: () => boolean } | undefined
  let n = 0
  while (r?.step && n < max) { n++; if (!r.step()) break }
  return n
}
/** One card frame's dots, sampled with its chrome. */
const dotsOf = (p: WidgetPreset, t: number) => sampleLayers(withChrome(p)({ t, data: { ...p.defaults }, pure: true }), p.grid, p.style, dot480)
const sameDots = (a: ReturnType<typeof dotsOf>, b: ReturnType<typeof dotsOf>) =>
  a.length === b.length && a.every((d, i) => d.x === b[i].x && d.y === b[i].y && d.r === b[i].r && d.color === b[i].color && d.opacity === b[i].opacity)

export async function boardLoadChecks(assert: Assert) {
  // SQUARES reaches the portrait, not the MIRROR board
  {
    const mods = reach(resolve(BOARDS, 'squares.ts'))
    const mirror = [...mods].filter(f => /[\\/]mirror(-pond(-rest)?)?\.ts$/.test(f))
    assert('board-load: SQUARES loads the portrait without the MIRROR board', mods.has(resolve(BOARDS, 'mirror-portrait.ts')) && !mirror.length, mirror.map(f => relative(BOARDS, f)).join(', '))
  }
  // Hand Pond's hand: nothing built at load, built by the first draw
  {
    const rest = await fresh<typeof import('../../src/widgets/boards/mirror-pond-rest')>('mirror-pond-rest')
    const atLoad = rest.restBuilt()
    const hand = rest.restProbe()
    assert('board-load: mirror-pond builds its hand on first use, not at load', !atLoad && rest.restBuilt() && hand.handTiles.length > 0 && hand.outline.some(Boolean), `at load ${atLoad}, tiles ${hand.handTiles.length}`)
  }
  // LOCK-ON's city: nothing built at load, built by the first bake
  {
    const city = await fresh<typeof import('../../src/widgets/boards/levels-hud-city')>('levels-hud-city')
    const atLoad = city.cityBuilt(), out = new Float32Array(48 * 48)
    city.bakeCity({ x: 40, y: 40, scale: .6, alt: 40 }, 3, 48, 72, 72, 70, out)
    assert('board-load: LOCK-ON builds its city on the first bake, not at load', !atLoad && city.cityBuilt() && out.some(v => v > 0), `at load ${atLoad}`)
  }
  // PHYSICS: the lead-in in slices before the first draw; that draw then steps nothing and matches a cold one
  {
    const bad: string[] = [], said: string[] = []
    for (const [file, world, card] of [['physics-flag', 'flagWorld', 'physicsFlag'], ['physics-ink', 'inkWorld', 'physicsInk'], ['physics-pit', 'pitWorld', 'physicsPit'], ['physics-splash', 'splashWorld', 'physicsSplash']] as const) {
      const warm = await fresh<Record<string, unknown>>(file), cold = await fresh<Record<string, unknown>>(file)
      const p = warm[card] as WidgetPreset, w = warm[world] as World, c = cold[card] as WidgetPreset
      const run = p.prepare?.({ ...p.defaults }, false) as { step?: () => boolean } | undefined
      let slices = 0
      while (run?.step && slices < 2000) { slices++; if (!run.step()) break }
      const before = w.sim.head.n, ctx = { t: 0, data: { ...p.defaults } }
      const a = sampleLayers(withChrome(p)(ctx), p.grid, p.style, dot480), stepped = w.sim.head.n - before
      const b = sampleLayers(withChrome(c)({ t: 0, data: { ...c.defaults } }), c.grid, c.style, dot480)
      const same = a.length === b.length && a.every((d, i) => d.x === b[i].x && d.y === b[i].y && d.r === b[i].r && d.color === b[i].color && d.opacity === b[i].opacity)
      said.push(`${p.id} ${slices} slices`)
      if (slices < (p.id === 'phys-flag' ? 2 : 1) || stepped || !same || p.prepare?.({ ...p.defaults }, false) !== undefined) bad.push(`${p.id}: slices ${slices}, first draw stepped ${stepped}, same ${same}`)
    }
    assert('board-load: PHYSICS world cards warm up in slices and their first draw steps nothing', !bad.length, bad.join('; ') || said.join(', '))
  }
  // LIGHT: loading the board builds no raster and no SECTOR LIGHT table; drawing its cards builds them
  {
    const light = await fresh<typeof import('../../src/widgets/boards/light')>('light')
    const scene = await fresh<typeof import('../../src/widgets/boards/light-sector-scene')>('light-sector-scene')
    const atLoad = light.lightBuilt(), sceneAtLoad = scene.sceneBuilt()
    for (const p of light.lightBoard) p.layers({ t: 0, data: { ...p.defaults }, grid: p.grid })
    scene.paint({ t: 0, beams: [1], glare: 0, boat: [44, 63], pitch: 0 })
    assert('board-load: LIGHT builds its rasters and tables on first use, not at load', atLoad === 0 && !sceneAtLoad && light.lightBuilt() === 5 && scene.sceneBuilt() && scene.toneAt(36, 60) >= 0,
      `at load ${atLoad} assets, scene ${sceneAtLoad}; after a draw ${light.lightBuilt()}, scene ${scene.sceneBuilt()}`)
  }
  // HEAL: each run's lead-in in slices before the first draw; that draw then steps nothing and matches a cold one
  {
    const warm = await fresh<typeof import('../../src/widgets/boards/heal')>('heal'), cold = await fresh<typeof import('../../src/widgets/boards/heal')>('heal')
    const bad: string[] = [], said: string[] = []
    warm.healBoard.forEach((p, k) => {
      const run = p.prepare?.({ ...p.defaults }, false) as { step?: () => boolean } | undefined
      let slices = 0
      while (run?.step && slices < 2000) { slices++; if (!run.step()) break }
      const r = warm.healRuns[k], before = r.stepsTaken, c = cold.healBoard[k]
      const a = sampleLayers(withChrome(p)({ t: 0, data: { ...p.defaults } }), p.grid, p.style, dot480), stepped = r.stepsTaken - before
      const b = sampleLayers(withChrome(c)({ t: 0, data: { ...c.defaults } }), c.grid, c.style, dot480)
      const same = a.length === b.length && a.every((d, i) => d.x === b[i].x && d.y === b[i].y && d.r === b[i].r && d.color === b[i].color && d.opacity === b[i].opacity)
      said.push(`${p.id} ${slices} slices to step ${r.start}`)
      if (slices < 1 || stepped || !same || p.prepare?.({ ...p.defaults }, false) !== undefined) bad.push(`${p.id}: slices ${slices}, first draw stepped ${stepped}, same ${same}`)
    })
    assert('board-load: HEAL warms its runs in slices and the first draw steps nothing', !bad.length, bad.join('; ') || said.join(', '))
  }
  // PHYSICS and HEAL mounted with the shared clock at 5 s, and it runs on while they warm: the warm-up chases the time the
  // first live frame asks for (`at`), so that frame steps nothing and shows what a cold draw there shows (#794). On main
  // the warm-up stopped at the loop start and FLAG's first live frame stepped 150 more in one task.
  {
    const bad: string[] = [], said: string[] = []
    type Steps = (m: Record<string, unknown>) => number
    const world = (name: string): Steps => m => (m[name] as World).sim.stepsTaken
    const nca = (k: number): Steps => m => (m.healRuns as { stepsTaken: number }[])[k].stepsTaken
    const cards: [keyof typeof FRESH, string, Steps][] = [['physics-flag', 'physicsFlag', world('flagWorld')], ['physics-ink', 'physicsInk', world('inkWorld')],
      ['physics-pit', 'physicsPit', world('pitWorld')], ['physics-splash', 'physicsSplash', world('splashWorld')], ['heal', 'healMirror', nca(0)], ['heal', 'healXray', nca(1)]]
    for (const [file, card, steps] of cards) {
      const warm = await fresh<Record<string, unknown>>(file), cold = await fresh<Record<string, unknown>>(file)
      const p = warm[card] as WidgetPreset, c = cold[card] as WidgetPreset
      let clock = 5
      const at = () => Math.floor(clock * 12 + 1e-9) / 12 // the shared clock at a 12 fps card's rate, as `warmAt` reads it
      const run = p.prepare?.({ ...p.defaults }, false, at) as { step?: () => boolean } | undefined
      let slices = 0
      while (run?.step && slices < 5000) { slices++; clock += .02; if (!run.step()) break } // 20 ms of board time a slice
      const t = at(), before = steps(warm), again = p.prepare?.({ ...p.defaults }, false, at)
      const a = sampleLayers(withChrome(p)({ t, data: { ...p.defaults }, grid: p.grid }), p.grid, p.style, dot480), stepped = steps(warm) - before
      const b = sampleLayers(withChrome(c)({ t, data: { ...c.defaults } }), c.grid, c.style, dot480)
      const same = a.length === b.length && a.every((d, i) => d.x === b[i].x && d.y === b[i].y && d.r === b[i].r && d.color === b[i].color && d.opacity === b[i].opacity)
      said.push(`${p.id} ${slices} slices to t ${t.toFixed(2)}`)
      if (slices < 2 || stepped || !same || again !== undefined) bad.push(`${p.id}: slices ${slices}, first live draw at t ${t.toFixed(2)} stepped ${stepped}, same ${same}, warm again ${again === undefined}`)
    }
    assert('board-load: PHYSICS and HEAL warm up to the clock\'s time, so a first live draw at 5 s steps nothing', !bad.length, bad.join('; ') || said.join(', '))
  }
  // a card alone on its page starts its runner `ahead`: each slice waits on a `scheduler.yield()` continuation, which
  // goes before the page's other queued work unless input is waiting (React's render passes for the rest of the card page went between FLAG's
  // slices); a grid card's runner keeps plain tasks (#794)
  {
    const { runWarm } = await import('../../src/widgets/slices')
    // plain slices post on a MessageChannel, whose port would keep Node running: hide it, so they fall back to a timer
    const g = globalThis as { scheduler?: unknown; MessageChannel?: unknown }, had = g.scheduler, mc = g.MessageChannel
    let yields = 0
    g.scheduler = { yield: () => { yields++; return Promise.resolve() } }
    g.MessageChannel = undefined
    try {
      const run = (ahead: boolean) => new Promise<number>(res => { let n = 0; const from = yields; runWarm(() => ++n < 3)(() => res(yields - from), ahead) })
      const ahead = await run(true), plain = await run(false)
      // while input waits, a lone card's slices are plain tasks too: a key and its paint go first (#851 review)
      const nav = Object.getOwnPropertyDescriptor(globalThis, 'navigator')
      Object.defineProperty(globalThis, 'navigator', { value: { scheduling: { isInputPending: () => true } }, configurable: true })
      let pending = -1
      try { pending = await run(true) } finally { if (nav) Object.defineProperty(globalThis, 'navigator', nav); else delete (globalThis as { navigator?: unknown }).navigator }
      assert('board-load: a lone card\'s warm-up slices go ahead of queued work (scheduler.yield) unless input waits; a grid card\'s never do', ahead === 3 && plain === 0 && pending === 0,
        `ahead ${ahead} yields, plain ${plain}, with input pending ${pending}`)
    } finally { g.scheduler = had; g.MessageChannel = mc }
  }
  // WORLD TREE: loading tree-grow bakes nothing past the crown; the card's prepare bakes the rest in slices
  {
    const grow = await fresh<typeof import('../../src/widgets/boards/tree-grow')>('tree-grow')
    const left = grow.bakeLeft(), rootsAtLoad = grow.roots
    while (grow.bakeStep());
    const freshOk = left === 3 && rootsAtLoad === undefined && grow.bakeLeft() === 0 && grow.roots.count > 0 && grow.bark.some(v => v > 0)
    const tree = await import('../../src/widgets/boards/tree')
    const p = tree.treeTimelines, run = p.prepare?.({ ...p.defaults }, false) as { step?: () => boolean } | undefined
    let slices = 0
    while (run?.step && slices < 200) { slices++; if (!run.step()) break }
    const { bakeLeft } = await import('../../src/widgets/boards/tree-grow')
    const warmOk = bakeLeft() === 0 && p.prepare?.({ ...p.defaults }, false) === undefined && p.layers({ t: 0, data: { ...p.defaults }, grid: p.grid }).length > 0
    assert('board-load: WORLD TREE bakes past the crown only in its warm-up or first draw', freshOk && warmOk,
      `fresh: ${left} parts left at load, roots at load ${rootsAtLoad === undefined ? 'none' : 'built'}; card: ${slices} slices, ${bakeLeft()} left`)
  }
  // EV Charge: the car's cells lit in slices before the first draw, the same dots as a cold draw
  {
    type Photo = typeof import('../../src/widgets/boards/mosaic-photo')
    const warm = await fresh<Photo>('mosaic-photo'), cold = await fresh<Photo>('mosaic-photo')
    const p = warm.evCharge, c = cold.evCharge, atLoad = warm.carRowsLeft()
    const run = p.prepare?.({ ...p.defaults }, false) as { step?: () => boolean } | undefined
    let slices = 0
    while (run?.step && slices < 500) { slices++; if (!run.step()) break }
    const a = sampleLayers(withChrome(p)({ t: 0, data: { ...p.defaults } }), p.grid, p.style, dot480)
    const b = sampleLayers(withChrome(c)({ t: 0, data: { ...c.defaults } }), c.grid, c.style, dot480)
    const same = a.length === b.length && a.every((d, i) => d.x === b[i].x && d.y === b[i].y && d.r === b[i].r && d.color === b[i].color && d.opacity === b[i].opacity)
    assert('board-load: EV Charge lights its car in slices before the first draw and draws what a cold draw does',
      atLoad === 50 && slices >= 2 && warm.carRowsLeft() === 0 && cold.carRowsLeft() === 0 && same && p.prepare?.({ ...p.defaults }, false) === undefined,
      `${atLoad} rows at load, ${slices} slices, same ${same}, ${a.length} dots`)
  }
  // Vision Camera: the desk's cells worked out in slices before the first draw, the same dots as a cold draw
  {
    type Photo = typeof import('../../src/widgets/boards/mosaic-photo')
    const warm = await fresh<Photo>('mosaic-photo'), cold = await fresh<Photo>('mosaic-photo')
    const p = warm.visionCamera, c = cold.visionCamera, atLoad = warm.deskRowsLeft()
    const run = p.prepare?.({ ...p.defaults }, false) as { step?: () => boolean } | undefined
    let slices = 0
    while (run?.step && slices < 500) { slices++; if (!run.step()) break }
    const a = sampleLayers(withChrome(p)({ t: 0, data: { ...p.defaults } }), p.grid, p.style, dot480)
    const b = sampleLayers(withChrome(c)({ t: 0, data: { ...c.defaults } }), c.grid, c.style, dot480)
    const same = a.length === b.length && a.every((d, i) => d.x === b[i].x && d.y === b[i].y && d.r === b[i].r && d.color === b[i].color && d.opacity === b[i].opacity)
    assert('board-load: Vision Camera works out its desk in slices before the first draw and draws what a cold draw does',
      atLoad === 113 && slices >= 2 && warm.deskRowsLeft() === 0 && cold.deskRowsLeft() === 0 && same && p.prepare?.({ ...p.defaults }, false) === undefined,
      `${atLoad} rows at load, ${slices} slices, same ${same}, ${a.length} dots`)
  }
  // CINEMA: each poster bakes its scene in slices before the first draw (a busy scene's row was 14 ms of a laptop), and
  // draws what a cold draw does
  {
    type Cin = typeof import('../../src/widgets/boards/cinema')
    const warm = (await fresh<Cin>('cinema')).cinemaBoard, cold = (await fresh<Cin>('cinema')).cinemaBoard
    const bad = warm.flatMap((p, i) => {
      const slices = drain(p.prepare?.({}, false)), same = sameDots(dotsOf(p, 1.5), dotsOf(cold[i], 1.5))
      return slices >= 2 && same && p.prepare?.({}, false) === undefined ? [] : [`${p.id}: ${slices} slices, same ${same}`]
    })
    assert('board-load: CINEMA posters bake their scenes in slices before the first draw and draw what a cold draw does', !bad.length, bad.join('; ') || `${warm.length} posters`)
  }
  // LOCK's IDLE: the Gray-Scott lead-in in slices up to the clock's sim time, so the first live draw steps nothing
  {
    type Lock = typeof import('../../src/widgets/boards/glyph')
    const warm = (await fresh<Lock>('glyph')).glyphIdle, cold = (await fresh<Lock>('glyph')).glyphIdle, at = () => 5
    const slices = drain(warm.prepare?.({}, false, at)), again = warm.prepare?.({}, false, at), same = sameDots(dotsOf(warm, 5), dotsOf(cold, 5))
    const still = (await fresh<Lock>('glyph')).glyphIdle, stillSlices = drain(still.prepare?.({}, true))
    assert("board-load: LOCK's IDLE warms its sim to the clock in slices and draws what a cold draw does",
      slices >= 40 && again === undefined && same && stillSlices >= 40 && still.prepare?.({}, true) === undefined, `${slices} slices to t 5, still ${stillSlices}, same ${same}`)
  }
  // Hand Pond: the warm-up builds the rest state's hand mask too (the first draw built it in one go) and chases the clock
  {
    const pond = (await fresh<typeof import('../../src/widgets/boards/mirror-pond')>('mirror-pond')).mirrorPond
    const { restBuilt } = await import('../../src/widgets/boards/mirror-pond-rest'), at = () => 2
    const slices = drain(pond.prepare?.({}, false, at))
    assert('board-load: Hand Pond builds its hand mask and warms its world to the clock before the first draw',
      slices >= 2 && restBuilt() && pond.prepare?.({}, false, at) === undefined, `${slices} slices, hand built ${restBuilt()}`)
  }
  // POND's KOI: the warm-up chases the clock and draws the first frame's scene into the raster; that frame then draws
  // nothing more and shows the dots a cold draw shows, and the next frame draws as before. A minute that turns
  // mid-check changes the hour the scene is drawn for, so the check runs once more then
  {
    type Koi = typeof import('../../src/widgets/boards/pond/koi')
    const minute = () => new Date().getMinutes()
    const run = async () => {
      const m0 = minute(), warm = await fresh<Koi>('pond-koi'), cold = await fresh<Koi>('pond-koi'), p = warm.pondKoi, at = () => 2
      const slices = drain(p.prepare?.({ ...p.defaults }, false, at)), predrawn = warm.koiDraws()
      const a = dotsOf(p, 2), first = warm.koiDraws()
      const b = dotsOf(cold.pondKoi, 2), same = sameDots(a, b)
      dotsOf(p, 2 + 1 / 30)
      const next = warm.koiDraws(), again = p.prepare?.({ ...p.defaults }, false, at)
      return { m0, m1: minute(), slices, predrawn, first, same, next, again, n: a.length }
    }
    let r = await run()
    if (r.m0 !== r.m1) r = await run()
    assert("board-load: POND's KOI warms to the clock and draws its first frame's scene before that frame, which draws what a cold draw does",
      r.slices >= 2 && r.predrawn === 1 && r.first === 1 && r.same && r.next === 2 && r.again === undefined,
      `${r.slices} slices, drawn ahead ${r.predrawn}, after the first frame ${r.first}, after the next ${r.next}, same ${r.same}, ${r.n} dots`)
  }
  // Thermal Monitor: the heat in row slices, then the ramp's pass over its cells in a task of its own, before the first
  // draw; the same dots as a cold draw
  {
    type Photo = typeof import('../../src/widgets/boards/mosaic-photo')
    const warm = await fresh<Photo>('mosaic-photo'), cold = await fresh<Photo>('mosaic-photo')
    const p = warm.thermalMonitor, atLoad = warm.heatRowsLeft()
    const run = p.prepare?.({ ...p.defaults }, false) as { step?: () => boolean } | undefined
    let slices = 0, rowsDoneAt = -1
    while (run?.step && slices < 500) { slices++; const more = run.step(); if (rowsDoneAt < 0 && warm.heatRowsLeft() === 0) rowsDoneAt = slices; if (!more) break }
    const a = sampleLayers(withChrome(p)({ t: 0, data: { ...p.defaults } }), p.grid, p.style, dot480)
    const b = sampleLayers(withChrome(cold.thermalMonitor)({ t: 0, data: { ...p.defaults } }), p.grid, p.style, dot480)
    const same = a.length === b.length && a.every((d, i) => d.x === b[i].x && d.y === b[i].y && d.r === b[i].r && d.color === b[i].color && d.opacity === b[i].opacity)
    assert('board-load: Thermal Monitor works out its heat in slices and fills its ramp in a slice of its own before the first draw, and draws what a cold draw does',
      atLoad === 78 && slices >= 2 && rowsDoneAt === slices - 1 && cold.heatRowsLeft() === 0 && same && p.prepare?.({ ...p.defaults }, false) === undefined,
      `${atLoad} rows at load, ${slices} slices (rows done in ${rowsDoneAt}), same ${same}, ${a.length} dots`)
  }
  // MOUNTAIN TRAIL: the hiker's readout builds no scene (in a process that loaded nothing else: the scene is module state)
  {
    const out = execFileSync(process.execPath, [...process.execArgv, resolve('scripts/verify/board-load.ts'), '--trail-readout'], { encoding: 'utf8' })
    const said = JSON.parse(out.trim().split('\n').pop()!) as { text: string; built: boolean }
    assert("board-load: MOUNTAIN TRAIL's hiker readout (aria-valuetext, in render) builds no scene", !said.built && / km, [\d,]+ m up$/.test(said.text), `${said.text}; scene built ${said.built}`)
  }
  // MOUNTAIN TRAIL: nothing baked at load; the bake runs in slices to the scene a one-go build gives. The peak and the
  // projection are cached in the terrain module, which another group may have built: then only the fit and the sites
  // are left, 3 slices, and 3 is the floor
  {
    type Scene = typeof import('../../src/widgets/boards/world-trail-scene')
    const warm = await fresh<Scene>('world-trail-scene'), atLoad = warm.sceneBuilt()
    let slices = 0
    while (warm.sceneStep() && slices < 5000) slices++
    const a = warm.sceneOf(), b = (await fresh<Scene>('world-trail-scene')).buildScene({ az: .2, tilt: .08, cols: warm.COLS, rows: warm.ROWS, cx: 0, cy: 0, scale: 1, exag: 1.7, dist: 200 }, 1.6, 9)
    const keys = ['sites', 'nx', 'ny', 'nz', 'relief', 'snow', 'fog', 'gx', 'gy'] as const
    const same = keys.every(k => a[k].length === b[k].length && a[k].every((v, i) => Object.is(v, b[k][i]))) && ['gx', 'gy', 'depth'].every(k => {
      const x = a.pr[k as 'gx'], y = b.pr[k as 'gx']
      return x.length === y.length && x.every((v, i) => Object.is(v, y[i]))
    })
    const { worldTrail } = await import('../../src/widgets/boards/world-trail'), run = worldTrail.prepare?.({ ...worldTrail.defaults }, false) as { step?: () => boolean } | undefined
    let cardSlices = 0
    while (run?.step && cardSlices < 5000) { cardSlices++; if (!run.step()) break }
    assert('board-load: MOUNTAIN TRAIL bakes its scene in slices, to the scene a one-go build gives',
      !atLoad && slices >= 3 && same && worldTrail.prepare?.({ ...worldTrail.defaults }, false) === undefined,
      `scene at load ${atLoad}, ${slices} slices, same ${same}, ${a.sites.length} sites`)
  }
  // Silhouette: the halftone in row slices before the first draw, the same dots as a cold draw
  {
    type H3 = typeof import('../../src/widgets/boards/henry3')
    const warm = await fresh<H3>('henry3'), cold = await fresh<H3>('henry3')
    const p = warm.afterSilhouette, c = cold.afterSilhouette, atLoad = warm.silhouetteRowsLeft()
    const run = p.prepare?.({ ...p.defaults }, false) as { step?: () => boolean } | undefined
    let slices = 0
    while (run?.step && slices < 500) { slices++; if (!run.step()) break }
    const a = sampleLayers(withChrome(p)({ t: 0, data: { ...p.defaults } }), p.grid, p.style, dot480)
    const b = sampleLayers(withChrome(c)({ t: 0, data: { ...c.defaults } }), c.grid, c.style, dot480)
    const same = a.length === b.length && a.every((d, i) => d.x === b[i].x && d.y === b[i].y && d.r === b[i].r && d.color === b[i].color && d.opacity === b[i].opacity)
    assert('board-load: Silhouette works out its halftone in slices before the first draw and draws what a cold draw does',
      atLoad === 144 && slices >= 2 && warm.silhouetteRowsLeft() === 0 && cold.silhouetteRowsLeft() === 0 && same && p.prepare?.({ ...p.defaults }, false) === undefined,
      `${atLoad} rows at load, ${slices} slices, same ${same}, ${a.length} dots`)
  }
  // DAY AND NIGHT: the share of land in daylight from the listed land cells is the full scan's number
  {
    const { landInDaylight } = await import('../../src/widgets/boards/world-kit'), { isLand } = await import('../../src/widgets/boards/world-land')
    const scan = (sun: { lat: number; lon: number }) => {
      let lit = 0, all = 0
      for (let lat = 89; lat > -90; lat -= 2) {
        const w = Math.cos((lat * Math.PI) / 180)
        for (let lon = -179; lon < 180; lon += 2) if (isLand(lat, lon)) { all += w; if (sunHeight(lat, lon, sun) > 0) lit += w }
      }
      return all ? lit / all : 0
    }
    const suns = [{ lat: 0, lon: 0 }, { lat: 23.4, lon: 120 }, { lat: -23.4, lon: -75 }, { lat: 10.2, lon: 179.9 }]
    const off = suns.filter(s => landInDaylight(s) !== scan(s))
    assert('board-load: DAY AND NIGHT reads its land off the mask in one pass, with the full scan\'s share to the bit', !off.length, off.map(s => `${s.lat},${s.lon}`).join('; '))
    // the per-cell scan (an isLand and a sunHeight call for each of 16,200 cells, ~1.3 ms a warm draw) stays gone: the
    // share and the earth's light test read the mask and the sites' own trig. Read off the source: a wall-clock budget
    // can't gate in a group that shares the runner
    const kitSrc = readFileSync(resolve(BOARDS, 'world-kit.ts'), 'utf8')
    const body = (name: RegExp) => { const at = kitSrc.search(name); return at < 0 ? '' : kitSrc.slice(at, kitSrc.indexOf('\n}', at) + 2) }
    const share = body(/^export function landInDaylight/m), light = kitSrc.match(/^const lightOf = .*$/m)?.[0] ?? ''
    const calls = [...`${share}\n${light}`.matchAll(/\b(isLand|sunHeight)\(/g)].map(m => m[1])
    assert('board-load: DAY AND NIGHT\'s share and the earth\'s light test call no isLand or sunHeight a cell', !!share && !!light && !calls.length, calls.join(', ') || 'none')
  }
  // WORLD's earth: each site's daylight step is `sunHeight`'s, from the latitude trig kept on the site, and the tiers keep
  // every site `minGap` would keep (they skip its hash: the lattice is wider than any tier's gap)
  {
    const kit = await import('../../src/widgets/boards/world-kit'), { GAP, minGap } = await import('../../src/widgets/sites')
    const views = [kit.mapSites({ x0: 1, y0: 16, k: 142 / 360, top: 80, bottom: -58 }), kit.globeSites({ cx: 72, cy: 70, r: 43, lat0: 20, lon0: -40 })]
    const bad: string[] = []
    for (const [v, sites] of views.entries()) for (const sun of [{ lat: 23.4, lon: 120 }, { lat: -11.5, lon: -47.2 }, null]) {
      const layers = kit.earth(sites, sun, [[50, 40, 7.5]]) as { sites?: [number, number][]; size?: number }[]
      for (const [i, l] of layers.entries()) if (minGap(l.sites!, GAP * l.size!).length !== l.sites!.length) bad.push(`view ${v} tier ${i} drops sites`)
      if (sun) {
        const step = (h: number) => (h > .02 ? 0 : h > TWILIGHT ? 1 : 2), want = new Map<string, number>()
        for (const s of sites) want.set(`${s.at}`, (s.land ? 0 : 3) + step(sunHeight(s.lat, s.lon, sun)))
        for (const [i, l] of layers.entries()) for (const p of l.sites!) if (want.get(`${p}`) !== i) bad.push(`view ${v} site ${p} in tier ${i}, not ${want.get(`${p}`)}`)
      }
    }
    assert('board-load: WORLD\'s earth lights each site as sunHeight does and keeps every site without a minGap pass', !bad.length, bad.slice(0, 4).join('; '))
  }
}

/** `--trail-readout`: in this fresh process, the trail hiker's aria-valuetext, and whether it built the scene. */
async function trailReadout() {
  const { worldTrail } = await import('../../src/widgets/boards/world-trail'), { sceneBuilt } = await import('../../src/widgets/boards/world-trail-scene')
  const walk = worldTrail.controls!.find(c => c.key === 'walk')!
  console.log(JSON.stringify({ text: controlValueText(walk, { ...worldTrail.defaults }, 'walk'), built: sceneBuilt() }))
}

if (import.meta.url === pathToFileURL(process.argv[1]).href && process.argv.includes('--trail-readout')) await trailReadout()
else if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  const { assert, done } = checker('board-load')
  await boardLoadChecks(assert)
  done('board-load checks pass')
}

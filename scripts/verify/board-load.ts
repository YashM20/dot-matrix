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
 * Run alone: `pnpm exec tsx scripts/verify/board-load.ts`.
 */
import { readFileSync } from 'node:fs'
import { dirname, relative, resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import { sampleLayers } from '../../src/engine/sampler/gridSampler'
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
 *  clock, keeps two loads in one millisecond apart. */
const FRESH = {
  'mirror-pond-rest': () => import(`../../src/widgets/boards/mirror-pond-rest.ts?fresh=${++loads}`),
  'levels-hud-city': () => import(`../../src/widgets/boards/levels-hud-city.ts?fresh=${++loads}`),
  'physics-flag': () => import(`../../src/widgets/boards/physics-flag.ts?fresh=${++loads}`),
  'physics-ink': () => import(`../../src/widgets/boards/physics-ink.ts?fresh=${++loads}`),
  'physics-pit': () => import(`../../src/widgets/boards/physics-pit.ts?fresh=${++loads}`),
  'physics-splash': () => import(`../../src/widgets/boards/physics-splash.ts?fresh=${++loads}`),
  'light': () => import(`../../src/widgets/boards/light.ts?fresh=${++loads}`),
  'light-sector-scene': () => import(`../../src/widgets/boards/light-sector-scene.ts?fresh=${++loads}`),
  'heal': () => import(`../../src/widgets/boards/heal.ts?fresh=${++loads}`),
  'tree-grow': () => import(`../../src/widgets/boards/tree-grow.ts?fresh=${++loads}`),
  'mosaic-photo': () => import(`../../src/widgets/boards/mosaic-photo.ts?fresh=${++loads}`),
}
const fresh = <T>(name: keyof typeof FRESH): Promise<T> => FRESH[name]() as Promise<T>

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
  // goes before the page's other queued work (React's render passes for the rest of the card page went between FLAG's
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
      assert('board-load: a lone card\'s warm-up slices go ahead of queued work (scheduler.yield), a grid card\'s don\'t', ahead === 3 && plain === 0, `ahead ${ahead} yields, plain ${plain}`)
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
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  const { assert, done } = checker('board-load')
  await boardLoadChecks(assert)
  done('board-load checks pass')
}

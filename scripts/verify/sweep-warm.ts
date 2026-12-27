/**
 * Live sweep round 5 (#794): two card pages whose first draw did a one-time job in React's commit get a warm-up
 * (`prepare`) that does it in slices before that draw.
 * - SIM's Reaction-Diffusion steps its Gray-Scott run to the board clock, two steps a slice; the warmed card draws the
 *   same dots as a cold one.
 * - OPTICS' Viewfinder bakes the scenes its first frame shows (the next one too in the shutter's wipe), rows of a level
 *   a slice; the sliced bake is the same arrays as the bake in one go, for every scene.
 *
 * Round 6: four more cards whose first draw baked something in one go, each with a warm-up that does it in slices and a
 * first draw that then draws what a cold one does: FRACTALS' Flame (its chaos game, sliced in `engine/fractal`), SQUARES'
 * Stack (the game, `tetrisRun`) and Arctic (the shuffle, `aztecRun`, then the frame at the clock), LIGHT's Torch (the
 * button's rasters, a stage a slice). The engine's sliced runs give what their one-go calls give.
 *
 * The sweep after #889: three more, the same way. OLDSCHOOL's Echo steps its feedback texture to the clock (it starts 6 s
 * in, so a cold first draw stepped 120 frames or more), SQUARES' Hat bakes its floor (the tiling, rows of cells, the
 * groups) and LIGHT's Sector Light builds its scene tables (the noise table, rows of cells, the lighthouse). The sliced
 * floor and tables are the ones a draw builds in one go.
 *
 * On its own: `node_modules/.bin/tsx scripts/verify/sweep-warm.ts`.
 */
import { pathToFileURL } from 'node:url'
import { dot480 } from '../../src/engine/theme/tokens'
import { sampleLayers } from '../../src/engine/sampler/gridSampler'
import { withChrome } from '../../src/widgets/chrome'
import type { WidgetPreset } from '../../src/widgets/types'
import { checker, type Assert } from '../lib/check'

let loads = 0
type Sim = typeof import('../../src/widgets/boards/sim')
type View = typeof import('../../src/widgets/boards/optics-view')
const freshSim = () => import(`../../src/widgets/boards/sim.ts?fresh=sweep-warm-${++loads}`) as Promise<Sim>
const freshView = () => import(`../../src/widgets/boards/optics-view.ts?fresh=sweep-warm-${++loads}`) as Promise<View>
/** A warm-up runner's slices, run to the end (at most `max`). */
function drain(run: unknown, max = 5000): number {
  const r = run as { step?: () => boolean } | undefined
  let n = 0
  while (r?.step && n < max) { n++; if (!r.step()) break }
  return n
}
const fresh = <M>(file: string) => import(`../../src/widgets/boards/${file}.ts?fresh=sweep-warm-${++loads}`) as Promise<M>
type Fractals = typeof import('../../src/widgets/boards/fractals-density')
type Squares = typeof import('../../src/widgets/boards/squares')
type Arctic = typeof import('../../src/widgets/boards/squaresArctic')
type Light = typeof import('../../src/widgets/boards/light')
type Echo = typeof import('../../src/widgets/boards/oldschool-echo')
type Hat = typeof import('../../src/widgets/boards/squaresHat')
type Sector = typeof import('../../src/widgets/boards/light-sector')
type SectorScene = typeof import('../../src/widgets/boards/light-sector-scene')
const dotsOf = (p: WidgetPreset, t: number) => sampleLayers(withChrome(p)({ t, data: { ...p.defaults }, pure: true }), p.grid, p.style, dot480)
const sameDots = (a: ReturnType<typeof dotsOf>, b: ReturnType<typeof dotsOf>) =>
  a.length === b.length && a.every((d, i) => d.x === b[i].x && d.y === b[i].y && d.r === b[i].r && d.color === b[i].color && d.opacity === b[i].opacity)

export async function sweepWarmChecks(assert: Assert) {
  // SIM · Reaction-Diffusion
  {
    const warm = (await freshSim()).simRd, cold = (await freshSim()).simRd, at = () => 7
    const slices = drainOne(warm.prepare?.({}, false, at)), again = warm.prepare?.({}, false, at)
    const same = sameDots(dotsOf(warm, 7), dotsOf(cold, 7))
    assert("sweep warm: SIM's Reaction-Diffusion steps its run to the clock in slices and draws what a cold draw does",
      slices >= 20 && again === undefined && same, `${slices} slices to t 7, same ${same}`)
  }
  // OPTICS · Viewfinder: the sliced bake against the one-go bake, every scene
  {
    const sliced = await freshView(), whole = await freshView(), { scenes } = await import('../../src/widgets/boards/optics-scenes')
    const bad: string[] = []
    for (let k = 0; k < scenes.length; k++) {
      let n = 0
      while (sliced.bakeStep(k)) n++
      const a = sliced.levelsOf(k), b = whole.levelsOf(k)
      if (n < 10 || a.length !== b.length || a.some((l, i) => l.length !== b[i].length || l.some((v, j) => !Object.is(v, b[i][j])))) bad.push(`scene ${k} (${n} slices)`)
    }
    assert("sweep warm: OPTICS bakes a scene in slices to the same levels as in one go", !bad.length, bad.join(', ') || `${scenes.length} scenes`)
  }
  // OPTICS · Viewfinder: the warm-up bakes what the first frame at the clock shows. The card reads the view module the
  // app loads, which another group in this process may have baked already: a scene baked before needs no slices
  {
    const view = await import('../../src/widgets/boards/optics-view')
    const { SEG, FIRE, prepareOptics } = await import('../../src/widgets/boards/optics'), { scenes } = await import('../../src/widgets/boards/optics-scenes')
    const mid = SEG + 5, wipe = SEG + FIRE + .2, k = Math.floor(mid / SEG), k2 = (k + 1) % scenes.length, had = [view.isBaked(k), view.isBaked(k2)]
    const slices = drainOne(prepareOptics({}, false, () => mid)), first = view.isBaked(k) && (had[0] || slices >= 10)
    const slices2 = drainOne(prepareOptics({}, false, () => wipe)), next = view.isBaked(k2) && (had[1] || slices2 >= 10)
    assert("sweep warm: OPTICS' warm-up bakes the scene at the clock, and the next one in its shutter's wipe, before the first draw",
      first && next && prepareOptics({}, false, () => wipe) === undefined, `${slices} tasks for scene ${k}, ${slices2} for scene ${k2}, baked before ${had.join(' ')}`)
  }
  await sweepWarmRound6(assert)
  await sweepWarmAfter889(assert)
}

/**
 * `drain` on a clock that moves 5 ms a read: each task's 4 ms budget then runs one slice, so the count is the card's
 * slices on any runner (a warm JIT runs several in one real budget).
 */
function drainOne(run: unknown): number {
  let fake = 0
  Object.defineProperty(performance, 'now', { value: () => (fake += 5), configurable: true, writable: true })
  try { return drain(run) } finally { delete (performance as { now?: unknown }).now }
}
/**
 * Round 6: a card warmed by its own `prepare` (to the clock `t`) draws the dots a cold copy draws, the warm-up took more
 * than one task, and a second `prepare` has nothing left to do.
 */
async function warmCard(assert: Assert, label: string, load: () => Promise<WidgetPreset>, ts: number[], minSlices: number) {
  const warm = await load(), cold = await load(), said: string[] = []
  let ok = true
  for (const t of ts) {
    const slices = drainOne(warm.prepare?.({ ...warm.defaults }, false, () => t)), again = warm.prepare?.({ ...warm.defaults }, false, () => t)
    const same = sameDots(dotsOf(warm, t), dotsOf(cold, t))
    if (slices < (t === ts[0] ? minSlices : 0) || again !== undefined || !same) ok = false
    said.push(`t ${t}: ${slices} slices, same ${same}`)
  }
  assert(`sweep warm: ${label} warms up in slices before the first draw and draws what a cold draw does`, ok, said.join('; '))
}

/** Round 6's four cards, and the engine's sliced runs against their one-go calls. */
export async function sweepWarmRound6(assert: Assert) {
  {
    const { chaosGame, chaosGameRun } = await import('../../src/engine/fractal')
    const o = { maps: [[.5, 0, 0, .5, 0, 0], [.5, 0, 0, .5, .5, 0], [.5, 0, 0, .5, .25, .5]] as const, w: 40, h: 30, window: [0, 0, 1, 1] as const, steps: 9000, seed: 5, address: true, variation: { kind: 'twist', amp: .3, omega: .4 } as const }
    const one = chaosGame(o), run = chaosGameRun(o)
    let n = 0
    while (run.step(777)) n++
    const same = n === 11 && one.hits.every((v, i) => v === run.hist.hits[i]) && one.address!.every((v, i) => Object.is(v, run.hist.address![i])) && one.max === run.hist.max && one.covered === run.hist.covered
    const { tetris, tetrisRun } = await import('../../src/engine/squares/tetris'), to = { w: 10, h: 18, seed: 3, max: 400, garbage: 6, rise: 12 }
    const tg = tetris(to), tr = tetrisRun(to)
    while (tr.step(7)) { /* 7 placements a slice */ }
    const th = tr.history!, tsame = th.count === tg.count && th.boards.every((v, i) => v === tg.boards[i]) && th.colour.every((v, i) => v === tg.colour[i]) && th.score.every((v, i) => v === tg.score[i])
    const { aztecShuffle, aztecRun, tilingAt } = await import('../../src/engine/squares/aztec'), ag = aztecShuffle(29, 1992), ar = aztecRun(29, 1992)
    while (ar.step()) { /* an order a slice */ }
    const key = (h: typeof ag) => JSON.stringify([h.bad, tilingAt(h, 29), h.steps.map(s => [...s.dead])])
    const asame = key(ag) === key(ar.history)
    assert('sweep warm: the chaos game, the falling-blocks game and the domino shuffle in slices match their one-go runs',
      same && tsame && asame, `chaos ${same} (${n} slices), game ${tsame} (${th.count} placements), shuffle ${asame}`)
  }
  await warmCard(assert, "FRACTALS' Flame", async () => (await fresh<Fractals>('fractals-density')).frFlame, [3, 40], 40)
  await warmCard(assert, "SQUARES' Stack", async () => (await fresh<Squares>('squares')).sqStack, [3, 61.7], 40)
  await warmCard(assert, "SQUARES' Arctic", async () => (await fresh<Arctic>('squaresArctic')).sqArctic, [0, 5.3, 11.1], 25)
  await warmCard(assert, "LIGHT's Torch", async () => (await fresh<Light>('light')).lightTorch, [3, 9], 4)
}

/** The sweep after #889: Echo, Hat and Sector Light, and the sliced hat floor and scene tables against one-go builds. */
export async function sweepWarmAfter889(assert: Assert) {
  {
    const sliced = await fresh<Hat>('squaresHat'), whole = await fresh<Hat>('squaresHat')
    const a = drainOne(sliced.prepareHat()), f = sliced.hatFloor(), g = whole.bakeHatFloor()
    const same = f.shown === g.shown && f.shownMirrored === g.shownMirrored && f.reach === g.reach && f.hat.every((v, i) => v === g.hat[i]) &&
      f.hatGroup.every((v, i) => v === g.hatGroup[i]) && f.clusterGroup.every((v, i) => v === g.clusterGroup[i]) && f.clusterDist.every((v, i) => Object.is(v, g.clusterDist[i]))
    const scene = await fresh<SectorScene>('light-sector-scene'), one = await fresh<SectorScene>('light-sector-scene')
    let b = 0
    while (scene.sceneStep()) b++
    const s = { t: 3.2, beams: [1, 2.5, 4.1], glare: .3, boat: [40, 62] as [number, number], pitch: .02 }
    scene.paint(s); one.paint(s)
    let cells = scene.sceneBuilt() && one.sceneBuilt()
    for (let y = 0; y < scene.ROWS; y++) for (let x = 0; x < scene.COLS; x++) if (!Object.is(scene.valAt(x, y), one.valAt(x, y)) || scene.toneAt(x, y) !== one.toneAt(x, y)) cells = false
    assert("sweep warm: Hat's floor and Sector Light's scene tables built in slices match the ones built in one go",
      same && a >= 8 && cells && b >= 8, `floor ${same} (${a} slices), scene ${cells} (${b} slices)`)
  }
  await warmCard(assert, "OLDSCHOOL's Echo", async () => (await fresh<Echo>('oldschool-echo')).osEcho, [0, 20.3], 25)
  await warmCard(assert, "SQUARES' Hat", async () => (await fresh<Hat>('squaresHat')).sqHat, [2, 7.5], 8)
  // the card's scene module is the one the app loads, which another group in this process may have built already
  const { sceneBuilt } = await import('../../src/widgets/boards/light-sector-scene')
  await warmCard(assert, "LIGHT's Sector Light", async () => (await fresh<Sector>('light-sector')).lightSector, [3], sceneBuilt() ? 0 : 8)
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  const { assert, done } = checker('sweep-warm')
  await sweepWarmChecks(assert)
  done('sweep warm checks pass')
}

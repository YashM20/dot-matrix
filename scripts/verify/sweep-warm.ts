/**
 * Live sweep round 5 (#794): two card pages whose first draw did a one-time job in React's commit get a warm-up
 * (`prepare`) that does it in slices before that draw.
 * - SIM's Reaction-Diffusion steps its Gray-Scott run to the board clock, two steps a slice; the warmed card draws the
 *   same dots as a cold one.
 * - OPTICS' Viewfinder bakes the scenes its first frame shows (the next one too in the shutter's wipe), rows of a level
 *   a slice; the sliced bake is the same arrays as the bake in one go, for every scene.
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
const freshSim = () => import(`../../src/widgets/boards/sim.ts?fresh=${++loads}`) as Promise<Sim>
const freshView = () => import(`../../src/widgets/boards/optics-view.ts?fresh=${++loads}`) as Promise<View>
/** A warm-up runner's slices, run to the end (at most `max`). */
function drain(run: unknown, max = 5000): number {
  const r = run as { step?: () => boolean } | undefined
  let n = 0
  while (r?.step && n < max) { n++; if (!r.step()) break }
  return n
}
const dotsOf = (p: WidgetPreset, t: number) => sampleLayers(withChrome(p)({ t, data: { ...p.defaults }, pure: true }), p.grid, p.style, dot480)
const sameDots = (a: ReturnType<typeof dotsOf>, b: ReturnType<typeof dotsOf>) =>
  a.length === b.length && a.every((d, i) => d.x === b[i].x && d.y === b[i].y && d.r === b[i].r && d.color === b[i].color && d.opacity === b[i].opacity)

export async function sweepWarmChecks(assert: Assert) {
  // SIM · Reaction-Diffusion
  {
    const warm = (await freshSim()).simRd, cold = (await freshSim()).simRd, at = () => 7
    const slices = drain(warm.prepare?.({}, false, at)), again = warm.prepare?.({}, false, at)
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
    const slices = drain(prepareOptics({}, false, () => mid)), first = view.isBaked(k) && (had[0] || slices >= 3)
    const slices2 = drain(prepareOptics({}, false, () => wipe)), next = view.isBaked(k2) && (had[1] || slices2 >= 3)
    assert("sweep warm: OPTICS' warm-up bakes the scene at the clock, and the next one in its shutter's wipe, before the first draw",
      first && next && prepareOptics({}, false, () => wipe) === undefined, `${slices} tasks for scene ${k}, ${slices2} for scene ${k2}, baked before ${had.join(' ')}`)
  }
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  const { assert, done } = checker('sweep-warm')
  await sweepWarmChecks(assert)
  done('sweep warm checks pass')
}

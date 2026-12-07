/**
 * Checks for the world tree board (#454, src/widgets/boards/tree*.ts):
 * - Determinism: the same t gives the same dots in any call order; the growth is the same on a second bake.
 * - The loop: t, t + 30 s and t + 3600 s give bit-equal dots (the wrap is seamless), every frame of a loop.
 * - The red: one hue (the accent and its dim step) for the core glow, the pulse heads, the blossoms a pulse reaches and
 *   the newest timeline's tip. Every frame has exactly one tip, and the red stays under 8 % of the dots.
 * - Input: a tip button press splits a new timeline (new dots round its tip, the caption counts it, the red moves to it); a
 *   pointer press splits at the branch under it; at most four splits live; a split prunes away; a fresh board clock
 *   forgets them; hover lights the path to the foot in `value`, never red; focus draws a ring; reduced motion holds still.
 * - The growth: five timelines, seven tips left to right, no engine-specific Math in the tree files.
 * - Frame time (warn-only).
 * Called from verify.ts (`treeChecks(assert)`); also alone: `pnpm exec tsx scripts/tree.ts`.
 */
import { createHash } from 'node:crypto'
import { sampleLayers } from '../src/engine/sampler/gridSampler'
import { dot480 } from '../src/engine/theme/tokens'
import type { Pointer } from '../src/engine/context'
import type { DotInstance } from '../src/engine/types'
import { withChrome, type WidgetContext } from '../src/widgets/types'
import { RED } from '../src/widgets/boards/tree-draw'
import { P, resetTree, treeTimelines, MAX_SPLITS, SPLIT_GONE, SPLIT_PRUNE } from '../src/widgets/boards/tree'
import { TIPS, crown, timelines } from '../src/widgets/boards/tree-grow'
import { colonise } from '../src/engine/life/grow'
import { detLint } from './lib/detLint'

type Assert = (name: string, cond: boolean, detail?: string) => void
const card = withChrome(treeTimelines), active = dot480.dotActive, value = dot480.value
let tips = 0, tipAt: [number, number] = [0, 0]
const frame = (t: number, extra: Partial<WidgetContext> = {}): DotInstance[] => {
  // a live frame carries the card's grid, as DotCanvas sends it (a call without one only draws, #565)
  const layers = card({ t, grid: treeTimelines.grid, ...extra, data: { ...treeTimelines.defaults, ...extra.data } })
  const tl = layers.filter(l => l.tone === 'active' && l.size === RED && l.sites?.length === 1)
  tips = tl.length
  if (tl.length) tipAt = tl[0].sites![0]
  return sampleLayers(layers, treeTimelines.grid, treeTimelines.style, dot480)
}
const hash = (d: DotInstance[]) => createHash('sha1').update(d.map(x => `${x.x.toFixed(3)},${x.y.toFixed(3)},${x.r.toFixed(3)},${x.opacity.toFixed(3)},${x.color}`).join(';')).digest('hex')
const isRed = (x: DotInstance) => (x.color === active || x.color === dot480.dotActiveDim) && x.opacity > 0 && x.r > 0
/** One red tip this frame and the red under 8 % of the dots: 1, else 0 (as a count, so the old checks read the same). */
const reds = (d: DotInstance[]) => (tips === 1 && d.filter(isRed).length <= .08 * d.length ? 1 : 0)
const pointer = (x: number, y: number, down: boolean, t: number): Pointer => ({ id: 1, x, y, inside: true, down, tDown: t, tUp: 0, vx: 0, vy: 0, pressure: down ? .5 : 0 })

export async function treeChecks(assert: Assert): Promise<void> {
  resetTree()
  // the growth
  assert('tree: five looping timelines, each a side branch of the crown', timelines.length === 5 && timelines.every(t => t.nodes.length >= 14 && t.iters >= 1), timelines.map(t => t.nodes.length).join(','))
  assert('tree: seven tips, left to right', TIPS.length === 7 && TIPS.every((t, k) => k === 0 || crown.x[t] > crown.x[TIPS[k - 1]]))
  const again = colonise({ seed: 1, root: [[0, 0]], attractors: [[0, -10], [4, -14], [-4, -14]], influence: 12, kill: 2, step: 2, maxNodes: 50, maxIterations: 20 })
  assert('tree: the colony is cached and stable', again === colonise({ seed: 1, root: [[0, 0]], attractors: [[0, -10], [4, -14], [-4, -14]], influence: 12, kill: 2, step: 2, maxNodes: 50, maxIterations: 20 }))

  // determinism and the loop
  const times = Array.from({ length: P * 6 }, (_, f) => f / 6)
  const first = new Map<number, string>()
  for (const t of [...times].reverse()) first.set(t, hash(frame(t)))
  const firstAt = (t: number) => first.get(Math.round(t * 6) / 6)
  let order = 0, wrap = 0, red = 0
  const bad: string[] = []
  for (const t of times) {
    const d = frame(t), h = hash(d)
    if (h !== first.get(t)) order++
    if (hash(frame(t + P)) !== h || (t % 1 === 0 && hash(frame(t + 120 * P)) !== h)) { wrap++; if (bad.length < 3) bad.push(`t=${t}`) }
    if (reds(d) !== 1) { red++; if (bad.length < 3) bad.push(`t=${t} reds=${reds(d)}`) }
  }
  assert('tree: the same t gives the same dots in any call order', order === 0, `${order} frames differ`)
  assert('tree: t, t + 30 s and t + 3600 s are bit-equal (a seamless wrap)', wrap === 0, `${wrap} frames: ${bad.join(' ')}`)
  assert('tree: one red tip and the red under 8 % of the dots in every frame of the loop', red === 0, `${red} frames: ${bad.join(' ')}`)
  assert('tree: the loop moves (pulses, growth)', new Set(first.values()).size > P * 4)

  // input: a keyboard press on a tip button, just after an auto timeline sprouted (so the split stays the newest)
  resetTree()
  const t0 = 3 * P + .5, k = 3
  const caption = (t: number) => card({ t, data: { ...treeTimelines.defaults } }).map(l => l.field.text ?? '').find(s => s.includes('TIMELINES')) ?? ''
  const plainCaption = caption(t0 + 3.5 - P), base = frame(t0 + 3.5 - P)
  frame(t0)
  const pressed = frame(t0 + .1, { data: { [`tip${k}`]: 1 }, focus: `tip${k}` })
  frame(t0 + .2) // released
  const grown = frame(t0 + 3.5), withSplit = caption(t0 + 3.6)
  // the new branch grows inside the canopy, so it pushes blossom dots aside: count the dots round its tip that the
  // same loop time without the split doesn't have
  const redAt = (_d: DotInstance[]) => ({ x: tipAt[0] * 2.25, y: tipAt[1] * 2.25 })
  const r0 = redAt(grown), had = new Set(base.map(x => `${x.x.toFixed(2)},${x.y.toFixed(2)},${x.color}`))
  const fresh = grown.filter(x => Math.hypot(x.x - r0.x, x.y - r0.y) < 25 * 2.25 && !had.has(`${x.x.toFixed(2)},${x.y.toFixed(2)},${x.color}`)).length
  assert('tree: Enter on a tip splits a new timeline (new dots round its tip, one red)', fresh > 10 && reds(grown) === 1 && reds(pressed) === 1, `${fresh} new dots, reds ${reds(pressed)} ${reds(grown)}`)
  assert('tree: the caption counts the split', plainCaption !== withSplit && /TIMELINES/.test(withSplit), `${plainCaption} → ${withSplit}`)
  const tipPx = [crown.x[TIPS[k]] * 2.25, crown.y[TIPS[k]] * 2.25], r = redAt(grown)
  assert('tree: the red moves to the new timeline, near the tip it split from', Math.hypot(r.x - tipPx[0], r.y - tipPx[1]) < 30 * 2.25, `${r.x.toFixed(0)},${r.y.toFixed(0)} vs ${tipPx.map(v => v.toFixed(0))}`)
  // a pointer press splits at the branch under it
  const [px, py] = [crown.x[TIPS[1]], crown.y[TIPS[1]] + 4]
  frame(t0 + 5, { data: { tip1: 1 }, pointers: [pointer(px, py, true, t0 + 5)], pressed: 'tip1' })
  frame(t0 + 5.1)
  const after = frame(t0 + 9), r2 = redAt(after)
  assert('tree: a tap splits at the branch under the pointer', Math.hypot(r2.x / 2.25 - px, r2.y / 2.25 - py) < 32 && reds(after) === 1)
  // at most four live, then they prune away
  for (let n = 0; n < 4; n++) { frame(t0 + 10 + n, { data: { [`tip${n}`]: 1 } }); frame(t0 + 10.05 + n) }
  const busy = frame(t0 + 15)
  assert('tree: one red with six splits made', reds(busy) === 1)
  const tg = t0 + 14.5 + SPLIT_PRUNE + SPLIT_GONE + 1, gone = hash(frame(tg))
  assert(`tree: at most ${MAX_SPLITS} splits live, and they all prune away`, gone === firstAt(tg % P))
  // a fresh board clock forgets the splits
  frame(t0 + 50, { data: { tip2: 1 } }); frame(t0 + 50.1)
  assert('tree: a fresh board clock forgets the splits', hash(frame(2)) === firstAt(2))
  // hover and focus
  resetTree()
  const hover = frame(8, { hover: 'tip3', pointers: [pointer(crown.x[TIPS[3]], crown.y[TIPS[3]], false, 0)] })
  const plain = frame(8)
  assert('tree: hover lights the path to the foot of the trunk in value, never red', hover.filter(x => x.color === value).length > plain.filter(x => x.color === value).length + 10 && reds(hover) === 1)
  assert('tree: keyboard focus draws a ring around the tip', frame(8, { focus: 'tip3' }).length > plain.length)
  // reduced motion: the settled tree, still
  const still = (t: number) => hash(frame(t, { reducedMotion: true }))
  assert('tree: reduced motion holds still, with one red', still(3) === still(17) && reds(frame(9, { reducedMotion: true })) === 1)

  // frame time (warn-only)
  resetTree()
  const ms: number[] = []
  for (let f = 0; f < 60; f++) { const a = performance.now(); frame(200 + f / 12); ms.push(performance.now() - a) }
  ms.sort((a, b) => a - b)
  if (ms[30] > 12) console.warn(`⚠ tree: median frame ${ms[30].toFixed(1)} ms (budget 12 ms, warn only)`)
  else console.log(`  tree: median frame ${ms[30].toFixed(1)} ms`)

  const det = detLint(['src/widgets/boards/tree'])
  assert('det: no engine-specific Math in the tree board', !det.violations.length && det.scanned.length >= 3, det.violations.map(x => `${x.file}:${x.line} ${x.rule}`).join('; ') + ` (${det.scanned.length} scanned)`)
}

const self = process.argv[1]?.replace(/\\/g, '/')
if (self && import.meta.url.endsWith(self.split('/').slice(-2).join('/'))) {
  const { assert, done } = (await import('./lib/check')).checker('tree')
  await treeChecks(assert)
  done()
}

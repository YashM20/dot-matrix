/**
 * Board · WORLD TREE (#454): a world tree drawn in dots, after the ash of Norse myth whose roots and branches hold the
 * worlds, where every branch is a timeline. Roots spread under the ground, a trunk rises, limbs fork toward the crown.
 * Grown once by space colonisation (`./tree-grow.ts`); drawn by `./tree-draw.ts`.
 *
 * The loop (30 s, one growth cycle): every 6 s one of five side branches sprouts and regrows by birth iteration,
 * then dims as newer ones come and is pruned back, newest growth first. The red is one hue used as glow: the core
 * low in the braided trunk breathes red between its strands, three pulses a loop climb from the root tips up the trunk
 * and out along the branches (a red head, a white tail), two thirds of the blossom clumps catch the red as a pulse
 * arrives, and the newest timeline's growing tip is a red dot (`./tree-bloom.ts`). Without input the card is a pure
 * function of t mod 30, so the wrap is seamless and goldens are stable.
 *
 * Input: seven tip buttons split the card into columns. A tap or click splits a new timeline from the branch nearest
 * the pointer; the arrow keys step the focus along the tips (the buttons' roving tab stop) and Enter splits there.
 * Splits are a small colony grown from that branch; up to four live at once, then the oldest is pruned. Hover lights
 * the path from the branch under the pointer down to the trunk's foot. Reduced motion shows the settled tree, no
 * pulses, and a split appears fully grown.
 *
 * The splits are card state on the main thread (like the pond board): the worker build resolves this module to
 * `./tree-worker-stub.ts`, so the worker never samples it.
 */
import type { Control } from '../../engine/context'
import type { Layer, Tone } from '../../engine/types'
import { TILE, pureDraw, tileStyle, type WidgetContext, type WidgetPreset } from '../types'
import { caption } from '../captions'
import { pad2 } from '../numbered'
import { circle, marching, ui } from '../dot-controls'
import { SEED, TIPS, bakeAll, bakeLeft, bakeStep, crown, owner, roots, sprigsOf, splitColony, timelines, type Branches, type Sprigs, type Timeline } from './tree-grow'
import { warmSlices, type WarmRunner } from '../slices'
import { drawTree, type Shown } from './tree-draw'

// ── the loop ──────────────────────────────────────────────────────────────────
/** Loop length (s), the gap between sprouts, a sprout's growth time; the settled moment reduced motion shows. */
export const P = 30, EVERY = P / timelines.length, GROW = 4, SETTLED = 5.5
/** Loop time of board time t, on a 1/120 s grid so t and t + P give the same value. */
export const loopTime = (t: number) => Math.round((((t % P) + P) % P) * 120) / 120 % P
/** Age (s) → [fraction of the iterations shown, tone], or null once pruned away. */
function autoPhase(a: number, still: boolean): [number, Tone] | null {
  const tone: Tone = a < EVERY ? 'value' : a < 14 ? 'idle' : a < 21 ? 'mid' : 'faint'
  if (still) return [1, tone]
  if (a < GROW) return [a / GROW, tone]
  if (a < 26) return [1, tone]
  const k = 1 - (a - 26) / 3.5
  return k > 0 ? [k, 'faint'] : null
}
const shownOf = (tl: Timeline, frac: number) => (frac >= 1 ? tl.iters : Math.floor(frac * tl.iters))

// ── splits: the visitor's timelines ───────────────────────────────────────────
export const SPLIT_GROW = 3, SPLIT_PRUNE = 20, SPLIT_GONE = 2.5, MAX_SPLITS = 4
interface Split { t0: number; cut: number; tl: Timeline; sprigs: Sprigs }
const S = { splits: [] as Split[], held: new Set<string>(), lastT: -Infinity, n: 0 }
/** Forget every split (a fresh board clock, and the checks). */
export function resetTree() { S.splits = []; S.held.clear(); S.lastT = -Infinity; S.n = 0 }
function splitPhase(s: Split, now: number, still: boolean): [number, Tone] | null {
  const a = now - s.t0, cut = Math.min(s.cut, s.t0 + SPLIT_PRUNE)
  const tone: Tone = a < 8 ? 'idle' : a < 14 ? 'mid' : 'faint'
  if (now >= cut) { const k = 1 - (now - cut) / SPLIT_GONE; return k > 0 ? [still ? 1 : k, 'faint'] : null }
  return [still ? 1 : Math.min(1, a / SPLIT_GROW), tone]
}
const timelineOf = (b: Branches): Timeline => {
  const nodes = Int32Array.from({ length: Math.max(0, b.count - 1) }, (_, k) => k + 1), local = Uint16Array.from(nodes, i => b.born[i])
  return { set: b, nodes, local, iters: Math.max(1, ...local) }
}
/** The standing node (crown or roots) nearest (x, y) within `r` cells. */
function nearest(x: number, y: number, r: number): { set: Branches; i: number } | null {
  let best: { set: Branches; i: number } | null = null, bd = r * r
  for (const set of [crown, roots]) for (let i = 1; i < set.count; i++) {
    if (set === crown && owner[i] >= 0) continue
    const dx = set.x[i] - x, dy = set.y[i] - y, d = dx * dx + dy * dy
    if (d < bd) { bd = d; best = { set, i } }
  }
  return best
}
function split(ctx: WidgetContext, tip: number) {
  const p = ctx.pointers?.find(q => q.down) ?? ctx.pointers?.find(q => q.up)
  const at = (p && nearest(p.x, p.y, 14)) || { set: crown, i: TIPS[tip] }, { set, i } = at, q = set.parent[i]
  const hx = set.x[i] - set.x[q], hy = set.y[i] - set.y[q], l = Math.sqrt(hx * hx + hy * hy) || 1, n = ++S.n
  const b = splitColony([set.x[i], set.y[i]], [hx / l, hy / l], n % 2 ? 1 : -1, n, set.dist[i])
  const live = S.splits.filter(s => s.cut > ctx.t)
  if (live.length >= MAX_SPLITS) live[0].cut = ctx.t
  S.splits.push({ t0: ctx.t, cut: Infinity, tl: timelineOf(b), sprigs: sprigsOf(b, SEED + 1000 + n) })
}
const IN_WORKER = typeof (globalThis as { WorkerGlobalScope?: unknown }).WorkerGlobalScope !== 'undefined'
function input(ctx: WidgetContext) {
  if (IN_WORKER) throw new Error('the world tree keeps its splits on the main thread')
  if (ctx.t < S.lastT - .5) resetTree()
  S.lastT = ctx.t
  TIPS.forEach((_, k) => {
    const key = `tip${k}`, on = (ctx.data[key] ?? 0) >= .5 || ctx.pressed === key
    if (on && !S.held.has(key)) { S.held.add(key); split(ctx, k) } else if (!on) S.held.delete(key)
  })
}

// ── hover: the path from a branch down to the foot ───────────────────────────
const marks = { crown: new Uint8Array(crown.count), roots: new Uint8Array(0) }
function hoverPath(ctx: WidgetContext): typeof marks | null {
  const p = ctx.pointers?.find(q => q.inside && !q.down && !q.up)
  if (!p || !ctx.hover?.startsWith('tip')) return null
  const hit = nearest(p.x, p.y, 10)
  if (!hit) return null
  if (marks.roots.length !== roots.count) marks.roots = new Uint8Array(roots.count)
  marks.crown.fill(0); marks.roots.fill(0)
  const m = hit.set === crown ? marks.crown : marks.roots
  for (let i = hit.i; i >= 0; i = hit.set.parent[i]) m[i] = 1
  return marks
}

// ── the card ──────────────────────────────────────────────────────────────────
/** Seven columns, one per tip: every point of the card is some tip's button, so a tap anywhere finds a branch. */
const edges = TIPS.map((t, k) => (k === 0 ? 0 : Math.round((crown.x[TIPS[k - 1]] + crown.x[t]) / 2)))
export const treeControls: Control[] = TIPS.map((_, k) => {
  const x0 = edges[k], x1 = k + 1 < TIPS.length ? edges[k + 1] : 144
  return { key: `tip${k}`, kind: 'button', box: [x0, 10, x1 - x0, 134], label: `Split a new timeline from branch ${k + 1} of ${TIPS.length}` }
})

/**
 * The warm-up before the first draw (`WidgetPreset.prepare`, #794): the tree's bake parts (`./tree-grow.ts`) in slices
 * of about 4 ms. A draw that comes first bakes what is left at once, so the frame is the same either way.
 */
export const prepareTree = (): WarmRunner | undefined => (bakeLeft() ? warmSlices(bakeStep, 4) : undefined)

export function treeLayers(ctx: WidgetContext): Layer[] {
  bakeAll()
  // a pure draw (#565: describe(), an export, X-ray) draws the splits as they stand and keeps nothing
  const live = !pureDraw(ctx)
  if (live) input(ctx)
  const still = !!ctx.reducedMotion, lt = still ? SETTLED : loopTime(ctx.t), shows: Shown[] = []
  let newest: Shown | null = null, newestAge = Infinity
  timelines.forEach((tl, k) => {
    const a = (((lt - k * EVERY) % P) + P) % P, ph = autoPhase(a, still)
    if (!ph) return
    const s: Shown = { tl, sprigs: null, shown: shownOf(tl, ph[0]), tone: ph[1] }
    shows.push(s)
    if (a < newestAge) { newestAge = a; newest = s }
  })
  const kept = S.splits.filter(sp => {
    const ph = splitPhase(sp, ctx.t, still)
    if (!ph) return false
    const s: Shown = { tl: sp.tl, sprigs: sp.sprigs, shown: shownOf(sp.tl, ph[0]), tone: ph[1] }
    shows.push(s)
    if (ctx.t - sp.t0 <= newestAge && ph[1] !== 'faint') { newestAge = ctx.t - sp.t0; newest = s }
    return true
  })
  if (live) S.splits = kept
  // one timeline is the newest: it alone draws in `value` and carries the red tip
  for (const s of shows) if (s.tone === 'value' && s !== newest) s.tone = 'idle'
  if (newest) (newest as Shown).tone = 'value'
  const focus = TIPS.findIndex((_, k) => ui(ctx, `tip${k}`).focus), tip = TIPS[focus]
  return [
    caption(`${pad2(shows.length)} TIMELINES`),
    ...drawTree({ lt: still ? null : lt, shows, newest, path: hoverPath(ctx) }),
    ...(focus >= 0 ? [marching(circle(crown.x[tip], crown.y[tip], 4.5), still ? 0 : ctx.t, 0)] : []),
  ]
}

export const treeTimelines: WidgetPreset = {
  id: 'tree-timelines', name: 'World Tree', label: 'WORLD TREE', group: 'composite', chrome: 'dots', grid: TILE, style: tileStyle, animated: true,
  defaults: Object.fromEntries(TIPS.map((_, k) => [`tip${k}`, 0])),
  controls: treeControls,
  prepare: prepareTree,
  credit: [
    { by: ['Adam Runions', 'Brendan Lane', 'Przemyslaw Prusinkiewicz'], title: 'Modeling trees with a space colonization algorithm (2007)', source: 'https://algorithmicbotany.org/papers/colonization.egwnp2007.html', note: 'how the crown, the roots and every new timeline grow' },
    { by: ['Przemyslaw Prusinkiewicz', 'Aristid Lindenmayer'], title: 'The Algorithmic Beauty of Plants (1990)', source: 'https://algorithmicbotany.org/papers/#abop', note: 'the L-system sprigs on the twig tips' },
  ],
  layers: treeLayers,
}
export const treeBoard: WidgetPreset[] = [treeTimelines]

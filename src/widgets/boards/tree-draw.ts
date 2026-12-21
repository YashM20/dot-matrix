/**
 * The world tree's frame (#454, #456): the bark lattice, the twigs, canopy and sprigs as sites, the pulses, the glow.
 * Pure in its input: the card (`./tree.ts`) decides what is shown when; this file only draws it.
 * - Bark: the baked braid (`tree-grow.ts`): on the trunk the rope in front `idle`, the ones behind `mid`, the grooves
 *   `faint`; crown limbs a step darker than the blossoms they hold; roots fading to `faint`. The glow (the core, and
 *   each pulse as it climbs) is `active` at its heart and `activeDim` round it, in the grooves and on the ropes behind,
 *   and lights the ropes in front `value`; the hovered path is `value`.
 * - Canopy, backlight and mist (`tree-bloom.ts`) fill the crown and the air, in greys; drawn after the branches, so
 *   the stout branches show through the blossoms (thin twigs inside a clump hide under it).
 * - Twigs: one site per node, sized by pipe thickness in five steps; a pulse's head is `active`, then `activeDim`, then
 *   a `value` tail. Sprigs: fine sites, `mid` and `faint` mixed.
 * - A timeline draws in its own tone (the newest `value`, then `idle`, `mid`, `faint` as it ages).
 * - Every site is kept clear of the ones placed before it (`Cull`), so dots of any layer never touch.
 */
import { hash01 } from '../../engine/math'
import { dsin } from '../../engine/noise'
import type { Field, Layer, Tone } from '../../engine/types'
import { TILE, layer, layoutFor } from '../types'
import { GROUND, K, LIMB_R, NX, NY, ORIGIN, ROOT_R, addBake, bakeAll, bark, barkAcross, barkDist, barkNode, crown, crownSprigs, onBark, owner, radiusOf, roots, xOf, yOf, type Branches, type Pt, type Sprigs, type Timeline } from './tree-grow'
import { backlight, canopy, core, covered, mist } from './tree-bloom'

const T = layoutFor(TILE)

// ── pulses ────────────────────────────────────────────────────────────────────
/** Three pulses a loop, 10 s apart: each rises from the root tips, climbs the trunk and runs out to the crown. */
export const PULSE_EVERY = 10, PULSE_SPEED = 30, PULSE_W = 12, PULSE_HEAD = 3
/** The core breathes on a 10 s cycle (three a loop); a blossom keeps a pulse's red this far behind the front (cells). */
export const CORE_BREATH = 10, BLOOM_CATCH = 24
/** Above this row the bark is crown limbs, drawn a step darker than the blossoms they hold. */
const FORK = 70
let rootDepth = 0, crownReach = 0
/** How long a pulse runs (s), from the deepest root tip to the farthest twig: a bake part, after the roots. */
export let PULSE_DUR = 0
addBake(() => {
  for (let i = 0; i < roots.count; i++) rootDepth = Math.min(rootDepth, roots.dist[i])
  for (let i = 0; i < crown.count; i++) crownReach = Math.max(crownReach, crown.dist[i])
  PULSE_DUR = (crownReach - rootDepth + PULSE_W) / PULSE_SPEED
})
/** Fronts (path distance) of the pulses running at loop time `lt`. */
export function pulseFronts(lt: number): number[] {
  const out: number[] = []
  for (let k = 0; k < 3; k++) { const a = lt - k * PULSE_EVERY; if (a >= 0 && a < PULSE_DUR) out.push(rootDepth + a * PULSE_SPEED) }
  return out
}

// ── site sizes and culling ────────────────────────────────────────────────────
/** Twig size from pipe thickness, five steps. */
export const twigSize = (th: number) => (th < 1.2 ? .8 : th < 1.7 ? 1 : th < 2.4 ? 1.25 : th < 3.2 ? 1.5 : 1.8)
export const SPRIG = .7, RED = 2.4
/** A site's diameter in card cells is about .84 × its size; keep a little air between neighbours. */
const clearOf = (a: number, b: number) => .42 * (a + b) + .2
class Cull {
  private cells = new Map<number, number[]>()
  /** Keep (x, y, size) unless it would touch a site kept before. */
  keep(x: number, y: number, s: number): boolean {
    const bx = Math.floor(x / 3), by = Math.floor(y / 3)
    for (let j = -1; j <= 1; j++) for (let k = -1; k <= 1; k++) {
      const c = this.cells.get((bx + j + 64) * 512 + by + k + 64)
      if (!c) continue
      for (let q = 0; q < c.length; q += 3) { const dx = c[q] - x, dy = c[q + 1] - y, m = clearOf(c[q + 2], s); if (dx * dx + dy * dy < m * m) return false }
    }
    const key = (bx + 64) * 512 + by + 64, c = this.cells.get(key)
    if (c) c.push(x, y, s); else this.cells.set(key, [x, y, s])
    return true
  }
}
/** Would a site of size `s` at (x, y) touch a bark lattice dot (radius about .42 K)? */
function onBarkDot(x: number, y: number, s: number): boolean {
  const c0 = Math.round((x + .5 - ORIGIN[0]) / K - .5), r0 = Math.round((y + .5 - ORIGIN[1]) / K - .5), m = .42 * K + .42 * s + .2
  for (let r = r0 - 1; r <= r0 + 1; r++) for (let c = c0 - 1; c <= c0 + 1; c++) {
    if (r < 0 || c < 0 || r >= NY || c >= NX || !bark[r * NX + c]) continue
    const dx = xOf(c) - x, dy = yOf(r) - y
    if (dx * dx + dy * dy < m * m) return true
  }
  return false
}
class Buckets {
  readonly cull = new Cull()
  private map = new Map<string, Pt[]>()
  add(x: number, y: number, s: number, tone: Tone) {
    if (y < 11 || x < .5 || x > 143.5 || y > 143.5 || onBarkDot(x, y, s) || !this.cull.keep(x, y, s)) return
    const key = `${tone}|${s}`, l = this.map.get(key)
    if (l) l.push([x, y]); else this.map.set(key, [[x, y]])
  }
  layers(): Layer[] {
    const out: Layer[] = []
    for (const tone of ['faint', 'mid', 'idle', 'value', 'activeDim', 'active'] as Tone[]) for (const [key, pts] of this.map) {
      const [t, s] = key.split('|')
      if (t === tone) out.push(layer(T.dots(pts, +s, undefined, 0), tone))
    }
    return out
  }
}

// ── the frame ─────────────────────────────────────────────────────────────────
export interface Shown { tl: Timeline; sprigs: Sprigs | null; shown: number; tone: Tone }
export interface TreeFrame {
  /** Loop time (s) for the pulses; null = no pulses (reduced motion). */
  lt: number | null
  shows: Shown[]
  /** The newest timeline: its growing tip is the one red. */
  newest: Shown | null
  /** Marks on crown / root nodes of the hovered path (lit `value`). */
  path: { crown: Uint8Array; roots: Uint8Array } | null
}
const step = (t: Tone): Tone => (t === 'value' ? 'idle' : t === 'idle' ? 'mid' : 'faint')
/** The visible node of a shown timeline that grew last and reaches farthest: the red tip. */
export function tipOf(s: Shown): number {
  let best = -1
  const { tl } = s
  for (let k = 0; k < tl.nodes.length; k++) {
    if (tl.local[k] > s.shown) continue
    const i = tl.nodes[k]
    if (best < 0 || tl.local[k] > tl.local[best] || (tl.local[k] === tl.local[best] && tl.set.dist[i] > tl.set.dist[tl.nodes[best]])) best = k
  }
  // a split that has not grown yet: the red sits on the branch it splits from (its colony's root)
  return best >= 0 ? tl.nodes[best] : tl.set === crown ? -1 : 0
}

const TONES: Tone[] = ['faint', 'mid', 'idle', 'value']
/** Per crown node this frame: its tone index in TONES, or −1 while hidden (a timeline not grown that far). */
const vis = new Int8Array(crown.count)
/** Pulse at path distance d: 3 = the head (red), 2 = just behind it (dim red), 1 = the tail, 0 = none. */
const pulseAt = (fronts: number[], d: number) => { let p = 0; for (const f of fronts) if (d <= f && d > f - PULSE_W) p = Math.max(p, f - d < PULSE_HEAD ? 3 : f - d < 2.2 * PULSE_HEAD ? 2 : 1); return p }
/** A pulse's glow on the bark at path distance d: 1 at its front, fading behind it. */
const pulseGlow = (fronts: number[], d: number) => { let g = 0; for (const f of fronts) if (d <= f + 1.5 && d > f - PULSE_W) g = Math.max(g, 1 - Math.max(0, f - d) / PULSE_W); return g }

export function drawTree(f: TreeFrame): Layer[] {
  bakeAll()
  const still = f.lt === null, fronts = still ? [] : pulseFronts(f.lt!), b = new Buckets(), out: Layer[] = []
  const breathe = still ? .9 : .8 + .2 * dsin(f.lt! * 6.2832 / CORE_BREATH)
  // the red tip first, so nothing grey lands on it
  let red: Pt | null = null
  if (f.newest) {
    const i = tipOf(f.newest), set = f.newest.tl.set
    if (i >= 0) { red = [set.x[i], set.y[i]]; b.cull.keep(red[0], red[1], RED) }
  }
  // bark lattice: braided bark, the glowing core, pulses climbing it, the hovered path
  const idx = (u: number, v: number) => Math.round(v * (NY - 1)) * NX + Math.round(u * (NX - 1))
  const toneAt = (at: number): Tone | null => {
    const n = barkNode[at]
    if (n < 0) return null
    // the glow (the core, and a pulse as it climbs) is red in the grooves between the strands, hot at its heart and
    // dim round it, and lights the strands beside it
    const w = bark[at], groove = w < .3, behind = w < .55, front = w >= .66, h = hash01(at, 5, 454), jit = .8 + .2 * h
    const g = core[at] * breathe * jit
    const pg = fronts.length ? pulseGlow(fronts, barkDist[at]) * Math.max(0, 1 - Math.abs(barkAcross[at]) / .55) * jit : 0
    // red in the grooves and on the ropes behind: hot at the heart, dim round it, a sparse dim fringe as it fades
    if ((groove && (g > .5 || pg > .65)) || (behind && g > .5)) return 'active'
    if ((behind && (g > .22 || pg > .3)) || (groove && g > .08 && h < .55)) return 'activeDim'
    // the ropes beside the glow catch its light
    if (g > .3 || pg > .3) return 'value'
    if (f.path && (n < crown.count ? f.path.crown[n] : f.path.roots[n - crown.count]) === 1) return 'value'
    // a braid: the strand in front idle, the one behind mid, the grooves between them faint
    if (n >= crown.count) return yOf((at / NX) | 0) > GROUND + 14 || groove ? 'faint' : 'mid'
    return yOf((at / NX) | 0) < FORK ? (front ? 'mid' : 'faint') : front ? 'idle' : groove ? 'faint' : 'mid'
  }
  const field: Field = (u, v) => {
    const at = idx(u, v), w = bark[at]
    if (!w) return 0
    const t = toneAt(at)
    return t === 'active' ? .85 : t === 'activeDim' ? .7 : t === 'value' ? Math.max(w, .6) : w
  }
  out.push({ field, lattice: K, origin: ORIGIN, toneOf: (_v, u, v) => toneAt(idx(u, v)) ?? undefined })
  // which crown nodes show this frame, in what tone
  for (let i = 0; i < crown.count; i++) vis[i] = owner[i] >= 0 ? -1 : 2
  const twigTone = (base: Tone, d: number): Tone => { const p = pulseAt(fronts, d); return p === 3 ? 'active' : p === 2 ? 'activeDim' : p === 1 && base !== 'faint' ? 'value' : base }
  // timelines (newest first, so their dots win the space)
  const shows = [...f.shows].sort((a, c) => (a.tone === 'value' ? -1 : 0) - (c.tone === 'value' ? -1 : 0))
  for (const s of shows) {
    const { tl } = s
    for (let k = 0; k < tl.nodes.length; k++) {
      if (tl.local[k] > s.shown) continue
      const i = tl.nodes[k]
      if (tl.set === crown) vis[i] = TONES.indexOf(s.tone)
      b.add(tl.set.x[i], tl.set.y[i], twigSize(tl.set.thick[i]), twigTone(s.tone, tl.set.dist[i]))
    }
  }
  // the standing tree's twigs
  const twigs = (set: Branches, cover: Uint8Array, marks: Uint8Array | undefined, base: Tone, skip?: Int8Array) => {
    for (let i = 1; i < set.count; i++) {
      if ((skip && skip[i] >= 0) || cover[i]) continue
      if (set === crown && covered[i] > .3 && set.thick[i] < 2.4 && marks?.[i] !== 1) continue
      const th = set.thick[i], deep = set === roots && set.y[i] > GROUND + 14
      const tone = marks?.[i] === 1 ? 'value' : th >= 2.4 || radiusOf(set, i) >= (set === roots ? ROOT_R : LIMB_R) * .8 ? base : step(base)
      b.add(set.x[i], set.y[i], twigSize(th), twigTone(deep ? 'faint' : tone, set.dist[i]))
    }
  }
  twigs(crown, onBark.crown, f.path?.crown, 'mid', owner)
  // the canopy: a clump's heart idle, brighter toward the backlight, its rim faint; blossoms on an ageing timeline dim
  // with it; a clump that catches a pulse glows red from its heart out, then fades back to grey as the pulse passes
  for (let q = 0; q < canopy.x.length; q++) {
    const a = canopy.node[q], v = vis[a]
    if (v < 0) continue
    const d = canopy.d[q], l = canopy.l[q], h = hash01(q, 3, 454)
    const t = Math.min(l > .55 ? 3 : 2, Math.floor(.8 + d * 1.9 + l * 2.1 + (h - .5) * .7)) - (v === 1 ? 1 : v === 0 ? 2 : 0)
    let glow: Tone | null = null
    if (canopy.red[canopy.clump[q]]) for (const fr of fronts) {
      const age = (fr - crown.dist[a]) / BLOOM_CATCH
      if (age >= 0 && age < 1 && d > .3 + .55 * age) glow = d > .62 + .3 * age && h < .6 ? 'active' : 'activeDim'
    }
    if (glow) b.add(canopy.x[q], canopy.y[q], canopy.size[q], glow)
    else if (t >= 0) b.add(canopy.x[q], canopy.y[q], canopy.size[q], TONES[t])
  }
  twigs(roots, onBark.roots, f.path?.roots, 'mid')
  // the visitor's timelines' sprigs, then the standing crown's
  for (const s of shows) if (s.sprigs) for (let k = 0; k < s.tl.nodes.length; k++) {
    if (s.tl.local[k] > s.shown) continue
    const i = s.tl.nodes[k]
    for (let q = s.sprigs.start[i]; q < s.sprigs.end[i]; q++) b.add(s.sprigs.x[q], s.sprigs.y[q], SPRIG, step(s.tone))
  }
  for (let i = 1; i < crown.count; i++) if (vis[i] >= 0 && covered[i] < .2) for (let q = crownSprigs.start[i]; q < crownSprigs.end[i]; q++) b.add(crownSprigs.x[q], crownSprigs.y[q], SPRIG, hash01(q, 7, 454) < .4 ? 'mid' : 'faint')
  // backlight behind the crown's centre, the ground, then the mist
  for (let q = 0; q < backlight.x.length; q++) { const k = backlight.k[q]; b.add(backlight.x[q], backlight.y[q], k < .35 ? 1 : k < .65 ? .8 : .6, k < .25 ? 'value' : k < .5 ? 'idle' : k < .8 ? 'mid' : 'faint') }
  for (let x = 2; x <= 142; x += 2.2) b.add(x, GROUND + .5, hash01(Math.round(x * 10), 5, 454) < .3 ? .8 : .6, hash01(Math.round(x * 10), 9, 454) < .3 ? 'mid' : 'faint')
  for (let q = 0; q < mist.x.length; q++) b.add(mist.x[q], mist.y[q], mist.k[q] > .7 ? .8 : mist.k[q] > .45 ? .6 : .5, 'faint')
  out.push(...b.layers())
  if (red) out.push(layer(T.dots([red], RED), 'active'))
  return out
}

/**
 * Checks for the OPTICS board's viewfinder (#459, src/widgets/boards/optics*.ts):
 * - Determinism: the same t gives the same dots in any call order; t, t + the loop and t + 100 loops are bit-equal.
 * - The split: off focus the circle's two halves part sideways by whole dots in opposite directions (the lamp post
 *   breaks at the split line); at focus they line up with the ground glass.
 * - The one red: lit only while the halves line up (the readout and the centre dot), never during the drift or the
 *   shutter's wipe, and in every scene's hold.
 * - The loop steps through every scene; the shutter blacks the window out between them.
 * - Input: the keys and a drag take the ring from where the loop had it (no jump) and rack it; a tap or Space fires
 *   the shutter and steps to the next scene; focus rings draw.
 * - Reduced motion: a sharp still with its red; a shutter press runs the clock for its wipe (`playing`), then stops.
 * - Frame time: layers + sample ≤ 4 ms (median, warm × load).
 * Called from verify.ts (`opticsChecks(assert)`); also alone: `pnpm exec tsx scripts/optics.ts`.
 */
import { createHash } from 'node:crypto'
import { sampleLayers } from '../src/engine/sampler/gridSampler'
import { dot480 } from '../src/engine/theme/tokens'
import type { Pointer } from '../src/engine/context'
import type { DotInstance } from '../src/engine/types'
import { withChrome, type WidgetContext } from '../src/widgets/types'
import { FIRE, P, SEG, STILL, WIPE, opticsPlaying, opticsState, opticsViewfinder as card, resetOptics, shotAt, loopTime } from '../src/widgets/boards/optics'
import { MR, NX, SHARP, collarSites, compose, levelsOf, region, split } from '../src/widgets/boards/optics-view'
import { CX, CY, scenes } from '../src/widgets/boards/optics-scenes'
import { fmtLoaded, medianLoaded } from './lib/load'

type Assert = (name: string, cond: boolean, detail?: string) => void
const draw = withChrome(card), active = dot480.dotActive, pitch = card.grid.pitch ?? 2.25
// a live frame carries the card's grid, as DotCanvas sends it (a call without one only draws, #565)
const ctxOf = (t: number, extra: Partial<WidgetContext> = {}): WidgetContext => ({ t, grid: card.grid, ...extra, data: { ...card.defaults, ...extra.data } })
const frame = (t: number, extra: Partial<WidgetContext> = {}): DotInstance[] => sampleLayers(draw(ctxOf(t, extra)), card.grid, card.style, dot480)
const hash = (d: DotInstance[]) => createHash('sha1').update(d.map(x => `${x.x.toFixed(3)},${x.y.toFixed(3)},${x.r.toFixed(3)},${x.opacity.toFixed(3)},${x.color}`).join(';')).digest('hex')
const redDots = (d: DotInstance[]) => d.filter(x => x.color === active && x.r > 0)
const reds = (d: DotInstance[]) => redDots(d).length
/** Red dots off the readout line (rows 130 to 140) and the centre dot. */
const strayRed = (d: DotInstance[]) => redDots(d).filter(x => !(x.y >= 130 * pitch && x.y <= 140 * pitch) && Math.hypot(x.x - CX * pitch, x.y - CY * pitch) > 3 * pitch).length
const pointer = (x: number, y: number, down: boolean, t: number, tDown = t): Pointer => ({ id: 1, x, y, inside: true, down, tDown, tUp: down ? 0 : t, vx: 0, vy: 0, pressure: down ? .5 : 0 })
const ringOf = (t: number, extra: Partial<WidgetContext> = {}) => shotAt(ctxOf(t, extra), loopTime(t)).ring

export function opticsChecks(assert: Assert): void {
  resetOptics()
  // ── determinism and the loop ──
  const times = Array.from({ length: P * 4 }, (_, f) => f / 4), first = new Map<number, string>()
  for (const t of [...times].reverse()) first.set(t, hash(frame(t)))
  let order = 0, wrap = 0, redBad = 0, holds = 0
  const bad: string[] = [], badRed: string[] = [], seen = new Set<string>()
  for (const t of times) {
    const d = frame(t), h = hash(d), s = shotAt(ctxOf(t), loopTime(t)), sharp = !s.wipe && Math.abs(s.ring - scenes[s.scene].sharp) < SHARP
    if (h !== first.get(t)) order++
    if (hash(frame(t + P)) !== h || (t % 2 === 0 && hash(frame(t + 100 * P)) !== h)) { wrap++; if (bad.length < 3) bad.push(`wrap t=${t}`) }
    const n = reds(d)
    if (sharp !== n > 0 || strayRed(d)) { redBad++; if (badRed.length < 3) badRed.push(`t=${t} red ${n} stray ${strayRed(d)} sharp ${sharp}`) }
    if (sharp) holds++
    seen.add(scenes[s.scene].name)
  }
  assert('optics: the same t gives the same dots in any call order', order === 0, `${order} frames differ`)
  assert('optics: t, t + the loop and t + 100 loops are bit-equal (a seamless wrap)', wrap === 0, `${wrap} frames: ${bad.join(' ')}`)
  assert('optics: the red is lit exactly while the halves line up, and only in the readout and the centre dot', redBad === 0, `${redBad} frames: ${badRed.join(' ')}`)
  assert('optics: every scene holds sharp for a while, and the loop shows every scene', holds >= scenes.length * 4 * 4 && seen.size === scenes.length, `${holds} sharp frames, ${seen.size} scenes`)
  const black = frame(FIRE + .26).filter(x => x.r > 0 && x.y > 11 * 2.25 && x.y < 127 * 2.25).length
  assert('optics: the shutter blacks the window out between scenes, the reticle with it', black === 0, `${black} dots in the window`)
  assert('optics: the loop drifts out of focus at the start of a scene', reds(frame(1.3)) === 0 && reds(frame(SEG + 1.3)) === 0)

  // ── the split: halves part sideways by whole dots, opposite ways, and line up at focus ──
  const out = new Float32Array(NX * NX), ring = new Float32Array(collarSites.length), sharp = levelsOf(0)[0]
  const above = MR - 2, below = MR + 2
  /** The darkest column (the lamp post) in lattice row r between columns 22 and 34, the reticle's dark gaps (-1) left out. */
  const post = (a: Float32Array, r: number) => { let best = -1; for (let c = 22; c <= 34; c++) if (a[r * NX + c] >= 0 && (best < 0 || a[r * NX + c] < a[r * NX + best])) best = c; return best }
  const tops: number[] = [], bottoms: number[] = []
  for (const d of [-.3, -.1, 0, .1, .3]) { compose({ scene: 0, d, shimmer: 0 }, out, ring); tops.push(post(out, above)); bottoms.push(post(out, below)) }
  const base = post(sharp, above)
  assert('optics: the lamp post sits in the split circle on both sides of the split line', region[above * NX + base] === 3 && region[below * NX + post(sharp, below)] === 4 && region[MR * NX + base] === 2, `${base}`)
  const parted = [-.3, -.1, 0, .1, .3].every((d, k) => tops[k] - bottoms[k] === -2 * split(d))
  assert('optics: off focus the two halves part sideways by whole dots, opposite ways, and line up at focus', parted && split(.3) >= 4 && tops[2] === bottoms[2], `top ${tops} bottom ${bottoms}`)
  compose({ scene: 0, d: 0, shimmer: 0 }, out, ring)
  let same = true
  for (let i = 0; i < out.length; i++) if (region[i] && (region[i] === 2 ? out[i] !== -1 : out[i] !== sharp[i])) same = false
  assert('optics: at focus the window is the sharp scene, the collar band and the split line stay dark', same)
  // the collar is always there: its sites never drop under a third, in focus or out
  let faint = 0
  for (const d of [-.5, -.1, 0, .2, .5]) { compose({ scene: 1, d, shimmer: 1 }, out, ring); for (const v of ring) if (v < .33) faint++ }
  assert('optics: the microprism collar shows in every focus state, by day and at night', faint === 0, `${faint} faint sites`)
  // #514: at focus the collar is one even ring, as bright below the split line as above it, whatever the scene
  const uneven = scenes.map((_, k) => { compose({ scene: k, d: 0, shimmer: k & 1 }, out, ring); return Math.max(...ring) - Math.min(...ring) })
  assert('optics: at focus the collar is one even ring, top and bottom alike, in every scene', uneven.every(u => u === 0), uneven.join(' '))

  // ── input ──
  // the keys: the ring moves on from where the loop had it, by the key's step
  resetOptics()
  const t0 = 2.5, k0 = card.defaults!.ring
  frame(t0)
  const auto = ringOf(t0 + .1)
  frame(t0 + .1, { data: { ring: k0 + .02 }, focus: 'ring' })
  const keyed = ringOf(t0 + .1, { data: { ring: k0 + .02 } })
  assert('optics: the arrow keys take the ring from where the loop had it and rack it a step', opticsState().own && Math.abs(keyed - (auto + .02)) < 1e-9, `${auto} → ${keyed}`)
  const held = ringOf(t0 + 4, { data: { ring: k0 + .02 } })
  assert('optics: once held the drift stops', held === keyed)
  // a drag racks across the card's width
  resetOptics()
  frame(t0); frame(t0 + .05, { pointers: [pointer(40, 60, true, t0 + .05)] })
  const r0 = ringOf(t0 + .05)
  frame(t0 + .1, { pointers: [pointer(50, 60, true, t0 + .1, t0 + .05)] }); frame(t0 + .15, { pointers: [pointer(76, 60, true, t0 + .15, t0 + .05)] })
  const r1 = ringOf(t0 + .15)
  assert('optics: a sideways drag racks the ring (the card width is the whole scale)', Math.abs(r1 - r0 - 26 / 144) < .02, `${r0} → ${r1}`)
  // a tap fires the shutter: the next scene after the wipe
  resetOptics()
  frame(t0); frame(t0 + .05, { pointers: [pointer(70, 60, true, t0 + .05)] }); frame(t0 + .15, { pointers: [{ ...pointer(70, 60, false, t0 + .15, t0 + .05), up: true }] })
  const fired = opticsState()
  frame(t0 + .15 + WIPE + .05)
  assert('optics: a tap fires the shutter and steps to the next scene and frame', fired.fire !== null && fired.scene === 1 && opticsState().frame === 8 && shotAt(ctxOf(t0 + .2 + WIPE), 0).scene === 1, JSON.stringify(fired))
  // Space on the shutter fires too
  resetOptics()
  frame(t0); frame(t0 + .1, { data: { shutter: 1 }, focus: 'shutter' })
  assert('optics: Space / Enter on the shutter fires it', opticsState().fire !== null)
  // focus rings
  resetOptics()
  const rings = ['ring', 'shutter'].map(k => frame(3, { focus: k }).length - frame(3).length)
  assert('optics: the focus ring and the shutter each draw a focus ring', rings.every(n => n > 8), `${rings}`)

  // ── reduced motion ──
  resetOptics()
  const still = frame(0, { reducedMotion: true })
  assert('optics: reduced motion holds the first scene sharp, red lit, the same at any t', reds(still) > 0 && hash(frame(7, { reducedMotion: true })) === hash(still) && STILL < FIRE)
  frame(0, { reducedMotion: true, data: { shutter: 1 }, focus: 'shutter' })
  const waiting = opticsPlaying()
  frame(5, { reducedMotion: true, playing: true, data: { shutter: 1 } })
  const wiping = opticsPlaying()
  frame(5 + WIPE + .1, { reducedMotion: true, playing: true })
  assert('optics: under reduced motion the shutter runs the clock for its wipe, then stops on the next scene', waiting && wiping && !opticsPlaying() && opticsState().scene === 1)
  // one tap on a still fires once, though it comes as a pointer and as the button's value, and another caller with
  // no pointers draws in between (the bug: the counter stepped twice, 09 after one tap)
  resetOptics()
  const rm = { reducedMotion: true }
  frame(0, rm)
  frame(0, { ...rm, pointers: [pointer(70, 60, true, 0, 0)], data: { shutter: 1 }, pressed: 'shutter' })
  frame(0, rm)
  frame(0, { ...rm, pointers: [{ ...pointer(70, 60, false, .12, 0), up: true }], data: { shutter: 1 }, focus: 'shutter' })
  for (const t of [.05, .1, .3, .5, .7, .9]) frame(t, { ...rm, playing: true, data: { shutter: t < .3 ? 1 : 0 }, pointers: t < .3 ? [{ ...pointer(70, 60, false, .12, 0), up: true }] : [] })
  // a caller drawing with the defaults, then the page's still with the button's value still up and no focus
  frame(0, rm)
  frame(0, { ...rm, data: { shutter: 1 } })
  const after = shotAt(ctxOf(0, rm), STILL)
  assert('optics: one tap on a reduced-motion still fires the shutter once (one frame on, one scene on)', opticsState().frame === 8 && opticsState().scene === 1 && !opticsPlaying(), JSON.stringify(opticsState()))
  assert('optics: after the wipe the still shows the new scene, not the wipe', after.scene === 1 && after.wipe === null && after.frame === 8, JSON.stringify(after))
  resetOptics()
  frame(0, { reducedMotion: true })
  frame(0, { reducedMotion: true, data: { ring: 0 }, focus: 'ring' })
  assert('optics: under reduced motion the keys rack the still out of focus (its red goes out)', reds(frame(0, { reducedMotion: true, data: { ring: 0 } })) === 0)

  // ── frame time ──
  resetOptics()
  frame(0); frame(SEG)
  const r = medianLoaded(i => sampleLayers(draw(ctxOf(1.5 + i * .37)), card.grid, card.style, dot480).length, 15)
  assert('optics: a frame (layers + sample) in ≤ 4 ms (median, warm × load)', r.ms <= 4 * r.load, fmtLoaded(r))
  resetOptics()
}

const self = process.argv[1]?.replace(/\\/g, '/')
if (self && import.meta.url.endsWith(self.split('/').slice(-2).join('/'))) {
  const { assert, done } = (await import('./lib/check')).checker('optics')
  opticsChecks(assert)
  done()
}

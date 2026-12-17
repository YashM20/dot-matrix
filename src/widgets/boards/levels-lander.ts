/**
 * LEVELS · LANDER (#653): a descent onto a crater plain under the banded hive moon. The plain is a ray-plane floor
 * (the HIVE hall caster, `src/engine/scene`): craters are bowls with raised rims, lit from the left by the same sun
 * as the moon, and fogged into the horizon, so depth is tone and size falling with distance. It never changes, so it
 * bakes once per card cell. The lander's shadow slides in from the right and tightens as it comes down.
 * The one red is the pad's two beacons, the thing the moment is about: they blink while you fall and hold steady once
 * you are down. Touchdown kicks dust both ways along the ground; a crash throws the lander apart.
 *
 * The game is `src/game/mini/lander.ts`, a pure sim at 60 Hz; the arcade board's session (`./arcade-kit.ts`) runs it
 * (attract loop from seed `SEED` until the first press, presses timed to the step, pause on a clock jump, reduced
 * motion as a still until a press, `playing` (#495), a pure draw (#565) that changes nothing). Each press is a burn.
 * Keys: the card is one button (Space or Enter when it has focus); the card page adds Space, Up and W. The sampling
 * worker draws the attract loop while nobody plays (`localState`, #707).
 */
import type { Field, Layer } from '../../engine/types'
import { clamp, hash01 } from '../../engine/math'
import { latticeGrid } from '../../engine/sampler/gridSampler'
import { HALL_FLOOR, castHall, fog, type Hall } from '../../engine/scene'
import { FUEL_MAX, SAFE, lander, type Lander } from '../../game/mini/lander'
import { TILE, baked, layer, layoutFor, type LatticeField, type WidgetContext, type WidgetPreset } from '../types'
import { PLAY_BOX, focusRing, message, session, type View } from './arcade-kit'
import { lift, scene, score, title, valued } from './levels-kit'

const T = layoutFor(TILE)
const N = TILE.cols - 1
type V3 = [number, number, number]
const KEY = 'burn'

// ── the plain and the sky: one baked field ──────────────────────────────────────────────────────────────
/** The ground plane: horizon at row 70; the pad sits `PZ` units in, centred. */
const PLAIN: Hall = { vx: 72, vy: 70, f: 56, floor: 1, far: 15 }
export const PZ = 1.2, PAD_R = .2
/** Row of the pad's centre, and its screen half width. */
export const PAD_Y = Math.round(PLAIN.vy + PLAIN.f / PZ), PAD_HW = Math.round((PLAIN.f * PAD_R) / PZ)
/** Light comes from the upper left and a little from behind (unit vector toward the sun; y is down). */
const SUN: V3 = (() => { const v: V3 = [-.62, -.6, .5], n = Math.hypot(...v); return [v[0] / n, v[1] / n, v[2] / n] })()
const lambert = (nx: number, ny: number, nz: number) => { const n = Math.hypot(nx, ny, nz); return Math.max(0, (nx * SUN[0] + ny * SUN[1] + nz * SUN[2]) / n) }
const FLAT = lambert(0, -1, 0)
/** Crater cells are `CC` units square; a cell holds at most one crater, kept inside it. */
const CC = .6
function ground(x: number, z: number): number {
  // a slow two-way ripple of albedo, so the flats are not one grey
  const alb = 1 + .15 * Math.sin(x * 3.1 + z * 1.7) * Math.sin(z * 4.3 - x * .9) + .08 * Math.sin(x * 9.7 - z * 7.3)
  let lit = FLAT
  const i = Math.floor(x / CC), j = Math.floor(z / CC)
  if (hash01(i * 7 + 3, j) < .65 && Math.hypot(x, z - PZ) > PAD_R + .3) {
    const r = .06 + .07 * hash01(i, j * 5 + 1), cx = (i + .3 + .4 * hash01(i * 3, j)) * CC, cz = (j + .3 + .4 * hash01(i, j * 3 + 2)) * CC
    const ox = (x - cx) / r, oz = (z - cz) / r, d = Math.hypot(ox, oz)
    // the bowl tilts toward its middle, the rim away from it
    if (d < 1) lit = lambert(-ox * 1.3, -1, -oz * 1.3)
    else if (d < 1.3) lit = lambert(ox * 1.1, -1, oz * 1.1) * 1.1
  }
  // flats sit low and dark; a sunward slope lights up, a slope turned away goes void
  return .14 * alb * (lit / FLAT) ** 3
}
/** The hive moon, upper left: a banded sphere lit from the left; and its ring, a thin ellipse in front. */
export const MOON = { x: 26, y: 38, r: 13 }
function sky(px: number, py: number): number {
  const mx = (px - MOON.x) / MOON.r, my = (py - MOON.y) / MOON.r, rr = mx * mx + my * my
  const ring = Math.abs(Math.hypot(mx / 1.9, my / .38) - 1) < .07 && !(rr < 1 && my < 0)
  if (ring) return .45
  if (rr >= 1) return 0
  const nz = Math.sqrt(1 - rr), lam = Math.max(0, -.7 * mx - .3 * my + .65 * nz)
  return clamp((.05 + .85 * lam) * (.78 + .22 * Math.sin(my * 9)))
}
const plain: Field = baked(TILE, (u, v) => {
  const px = u * N, py = v * N
  if (py < PLAIN.vy) return py < 15 ? 0 : lift(sky(px, py))
  // the HUD's bottom row reads on black
  if (py > 130) return 0
  const h = castHall(PLAIN, px, py)
  if (!h || h.s !== HALL_FLOOR) return 0
  return lift(clamp(ground(h.x, h.z) * fog(h.z, PLAIN.far, 1.1)))
})
/** Stars: fixed, clear of the moon and the HUD row. */
const STARS: V3[] = Array.from({ length: 40 }, (_, n): V3 => [Math.round(3 + hash01(n, 71) * 138), Math.round(16 + hash01(n, 72) * 50), .2 + .4 * hash01(n, 73)])
  .filter(([x, y]) => Math.hypot(x - MOON.x, (y - MOON.y) * 2) > MOON.r * 2.1 && y < PLAIN.vy - 3)
/** The pad: a ring of dots laid on the ground in perspective. */
const PAD: V3[] = Array.from({ length: 22 }, (_, i): V3 => {
  const a = (i / 22) * Math.PI * 2, X = PAD_R * Math.cos(a), Z = PZ + PAD_R * Math.sin(a)
  return [Math.round(PLAIN.vx + (PLAIN.f * X) / Z), Math.round(PLAIN.vy + PLAIN.f / Z), .75]
})

// ── the lander ──────────────────────────────────────────────────────────────────────────────────────────
/** 9 / 6 / 3 = lit side, body, shade (lit from the left); `.` = nothing. The window is the hole in the body. */
const SHIP = [
  '....996....',
  '...96663...',
  '..9666663..',
  '..96.6663..',
  '..9666663..',
  '.966666633.',
  '..6.....3..',
  '.6.......3.',
  '96.......33',
]
const SK = 1.6, SW = SHIP[0].length, SH = SHIP.length
/** Cells the lander's feet are above the pad per unit of height. */
const ALT_K = .86
const feetY = (y: number) => PAD_Y - 2 - Math.round(y * ALT_K)
function ship(x: number, y: number): LatticeField {
  const ox = Math.round(x - (SW * SK) / 2), oy = Math.round(y - SH * SK), g = latticeGrid(TILE, SK, [ox, oy])
  return {
    lattice: SK, origin: [ox, oy],
    field: (u, v) => { const ch = SHIP[Math.round(v * (g.rows - 1))]?.[Math.round(u * (g.cols - 1))]; return !ch || ch === '.' ? 0 : lift(+ch / 9) },
  }
}

export function landerLayers(s: Lander, mode: View<Lander>['mode'], t: number, still: boolean): Layer[] {
  const out: Layer[] = [], fy = feetY(s.y), age = (s.frame - s.downAt) / 60, crashed = s.over
  // the shadow: off to the right of the pad by the height (the sun is low on the left), tighter as it comes down
  const sx = 72 + s.y * .3, sw = 9 + s.y * .05, sh = 2.4
  const shade = !crashed && s.y < 75
  out.push(layer(shade ? Object.assign((u: number, v: number) => {
    const px = u * N, py = v * N, d = Math.hypot((px - sx) / sw, (py - PAD_Y) / sh)
    return d < 1 ? plain(u, v) * (.2 + .6 * d * d) : plain(u, v)
  }, { bounds: plain.bounds }) : plain, 'value'))
  out.push(layer(valued(STARS, .9), 'value'))
  out.push(layer(valued(PAD, 1.5), 'value'))
  // the beacons: blink while falling, steady once down, out after a crash
  const beacon = !crashed && (s.landed || still || t % 1 < .5)
  if (beacon) out.push(layer(T.dots([[72 - PAD_HW - 3, PAD_Y], [72 + PAD_HW + 3, PAD_Y]], 2.6), 'active'))
  if (!crashed) {
    out.push(layer(ship(72, fy), 'value'))
    if (s.burn > 0) {
      // the flame under the bell: longer early in a burn, flickering on the step count (no clock in the sim)
      const len = 3 + Math.round(3 * (s.burn / 14) + 1.2 * Math.sin(s.frame * 1.9)), flame: V3[] = []
      for (let k = 0; k < len; k++) flame.push([72, fy + 2 + k * 2, .95 - (.6 * k) / len])
      flame.push([71, fy + 3, .5], [73, fy + 3, .5])
      out.push(layer(valued(flame, 1.7), 'value'))
    }
  }
  // dust kicked both ways along the ground at touchdown, or the lander thrown apart in a crash
  if (s.downAt > 0 && age < 1.2) {
    const bits: V3[] = []
    if (crashed) for (let n = 0; n < 16; n++) {
      const a = Math.PI * (1.05 + .9 * hash01(n, 81)), sp = 30 + 40 * hash01(n, 82)
      const x = 72 + Math.cos(a) * sp * age, y = PAD_Y - 6 + Math.sin(a) * sp * age + 60 * age * age
      if (y < PAD_Y + 4) bits.push([Math.round(x), Math.round(y), clamp(.9 - age * .6)])
    }
    else for (let n = 0; n < 8; n++) for (const side of [-1, 1]) {
      const sp = 22 + 26 * hash01(n, side + 90), x = 72 + side * (6 + sp * age), y = PAD_Y + 1 - Math.round(4 * Math.sin(Math.min(1, age * 1.6) * Math.PI) * hash01(n, 91))
      bits.push([Math.round(x), y, clamp(.55 - age * .45)])
    }
    out.push(layer(valued(bits, 1.6), 'value'))
  }
  // the HUD: fuel steps bottom left, the falling speed bottom right (white past a safe landing, never red)
  out.push(layer(T.text('FUEL', 5, 134), 'idle'))
  out.push(layer(T.dots(Array.from({ length: s.fuel }, (_, i) => [33 + i * 3.4, 137] as [number, number]), 1.9), 'value'))
  out.push(layer(T.dots(Array.from({ length: FUEL_MAX - s.fuel }, (_, i) => [33 + (s.fuel + i) * 3.4, 137] as [number, number]), 1.9), 'faint'))
  const v = Math.round(s.landed ? s.hit : s.vy)
  out.push(layer(T.text(`V ${Math.max(0, v)}`, 139, 134, { align: 'right' }), !s.landed && !crashed && s.vy >= SAFE ? 'value' : 'idle'))
  out.push(title('LANDER'), score(String(Math.min(99999, s.score)).padStart(5, '0')))
  const blink = still || t % 1.2 < .8
  if (mode === 'attract' && blink) out.push(layer(T.text('PUSH START', 72, 18, { align: 'center' }), 'value'))
  if (mode === 'play' && s.landed) out.push(layer(T.text(`LANDED +${s.paid}`, 72, 18, { align: 'center' }), 'value'))
  if (mode === 'paused') out.push(...message(['PAUSED', 'TAP TO GO ON'], 18))
  return out
}

export const SEED = 41, LOOP = 24, STILL_T = 5.5
export const landerSession = session(lander, { key: KEY, kind: 'press', loop: LOOP, seed: SEED, still: STILL_T })

function frame(ctx: WidgetContext): Layer[] {
  const v = landerSession.frame(ctx), still = !!ctx.reducedMotion && !ctx.playing
  const out = landerLayers(v.s, v.mode, still ? 0 : ctx.t, still)
  if (v.mode === 'over') out.push(...message(['CRASHED', `${v.record ? 'NEW BEST' : 'SCORE'} ${v.s.score}`, 'TAP TO PLAY AGAIN'], 18))
  return [...out, ...focusRing(ctx, KEY)]
}

export const lvLander: WidgetPreset = {
  id: 'lv-lander', name: 'Lander', ...scene, animated: true, fps: 30, concept: false,
  defaults: { [KEY]: 0 },
  controls: [{ key: KEY, kind: 'button', box: PLAY_BOX, label: 'Lander: press to fire the engine' }],
  keys: { Space: KEY, ArrowUp: KEY, KeyW: KEY },
  layers: frame,
  playing: () => landerSession.playing(),
  localState: () => landerSession.local(),
}

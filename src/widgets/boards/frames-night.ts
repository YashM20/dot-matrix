/**
 * FRAMES · the night city (#468): the scene, built once. `./frames-night-paint.ts` draws a frame of it.
 *
 * A city across a river at night, seen clearly. Back to front:
 * - Sky: dark up high, a halftone glow toward the skyline, a slow band of cloud lit from below, two searchlights.
 * - Far towers: a continuous skyline of faint window grids, small dim red beacons.
 * - Mid towers: solid dark silhouettes with setbacks and window grids, vertical signs, the tallest tower with its
 *   spire and lift, rooftop lights.
 * - A viaduct in front of them with a train crossing once a loop.
 * - The embankment: shop fronts, lamps, a road with white head-light trails one way and red tail-light trails the other.
 * - The river: everything above it reflected, broken by ripples.
 * - Two near towers framing the shot, with big window dots, floor slabs and a red beacon each; soft bokeh of lights
 *   nearer still, in the bottom corners.
 *
 * The accent is the city's red light: aircraft beacons out of phase (bigger and brighter the nearer they are), tail
 * lights, a few signs, a faint haze over the street, and their reflections. White and grey carry the picture.
 * All of it is built from fixed seeds; a frame is a pure function of loop time, the pan and the visitor's switches.
 */
import { hash01 } from '../../engine/math'
import { dsin, TAU } from '../../engine/noise/dmath'
import { H, W, plane, skyRow, tower, type Plane, type Tower } from './frames-skyline'

/** Loop length (s), and the most the near plane pans either way (cells). */
export const P = 24, PAN = 28
/** Plane margin: the near plane pans PAN and drifts a little; the others move less. */
export const M = PAN + 6
/** Rows: the far and mid towers stand on the embankment, the viaduct deck, the road lanes, the river. */
export const STREET = 82, VIA = 72, LANE_E = 84, LANE_W = 86, BANK = 88, RIVER = 89
/** Depth codes for the per-frame occupancy table, back to front. */
export const SKY = 0, FAR = 1, MID = 2, STREET_D = 3, VIA_D = 4, NEAR = 5
/** How far each depth moves for a cell of pan (and of drift): sky, far, mid, street, viaduct, near; and the bokeh. */
export const DEPTH = [.12, .3, .55, .55, .72, 1] as const, FG = 1.2
/** The slow drift of the planes over the loop, in near-plane cells (added to the pan). */
export const driftAt = (lt: number) => 2.4 * dsin(TAU * lt / P)

// ── towers ────────────────────────────────────────────────────────────────────
export const far = plane(W, H, M), mid = plane(W, H, M), near = plane(W, H, M)
export const planes = [far, mid, near] as const
/** Depth code of plane index d (0 far, 1 mid, 2 near). */
export const depthOf = (d: number) => (d === 2 ? NEAR : d + 1)
/** The tallest tower, in the mid plane, drawn first so the row stands behind it. Its spire carries the brightest red. */
export const LANDMARK: Tower = tower(mid, 118, 17, 14, STREET, [[6, 5], [8, 3], [12, 1]], 9, { px: 2, py: 3, lit: .62, v0: .55, darkFloors: .12 }, 4680)
skyRow(mid, { seed: 4682, base: STREET, width: [8, 16], top: [46, 68], gap: [5, 16], tall: { 2: 32, 8: 38 }, setback: .45, windows: { px: 2, py: 3, lit: .55, v0: .5 } })
skyRow(far, { seed: 4684, base: STREET, width: [5, 12], top: [30, 45], gap: [-3, 0], tall: { 4: 20, 12: 24, 19: 22 }, setback: .3, windows: { px: 2, py: 2, lit: .6, v0: .35, darkFloors: .22 } })
// a lower row further back fills the far row's gaps, so the sky never reaches the street
skyRow(far, { seed: 4685, base: STREET, width: [6, 14], top: [48, 58], gap: [-2, 0], windows: { px: 2, py: 2, lit: .5, v0: .3, darkFloors: .3 } })
const NEAR_WIN = { px: 3, py: 4, lit: .66, v0: .62 }
tower(near, -26, 46, 18, H, [[5, 4], [7, 2]], 0, NEAR_WIN, 4686)
tower(near, 170, 50, 28, H, [[6, 3]], 5, NEAR_WIN, 4687)

/** Towers a visitor can switch from the keys, left to right: the near pair, the tallest, the mid row. */
const centre = (d: number, id: number) => { const t = planes[d].towers[id]; return t.x0 + t.w / 2 }
export const pickable: [plane: number, id: number][] = [...near.towers.map(t => [2, t.id] as [number, number]), ...mid.towers.map(t => [1, t.id] as [number, number])]
  .filter(([d, id]) => { const t = planes[d].towers[id]; return t.x0 + t.w > 2 && t.x0 < W - 2 })
  .sort((a, b) => centre(...a) - centre(...b))

// ── lights ────────────────────────────────────────────────────────────────────
/**
 * A rooftop light: depth code, plane x, row, period (s, divides the loop), phase (s), red, how bright, and `keep`:
 * a red light shows while `keep` < the look's red share, so a lighter-red look drops about half of them.
 */
export interface Beacon { d: number; x: number; y: number; period: number; phase: number; red: boolean; v: number; keep: number }
export const beacons: Beacon[] = []
for (const [d, p] of planes.entries()) for (const t of p.towers) {
  if (t === LANDMARK) continue
  const h = (k: number) => hash01(t.id, d * 8 + k, 4690), tall = t.tip[1] < (d === 0 ? 32 : 42)
  // most towers carry a red warning light, out of phase with the others; some a white roof light; a few none
  const red = tall || d === 2 || h(0) < (d === 0 ? .5 : .65), white = !red && h(0) < .82
  if (!red && !white) continue
  const period = red ? [2, 3, 4, 6][Math.floor(h(1) * 4)] : 2
  beacons.push({ d: depthOf(d), x: t.tip[0], y: t.tip[1], period, phase: h(2) * period, red, v: d === 0 ? .55 : d === 1 ? .85 : 1, keep: tall ? 0 : h(3) })
}
/** The landmark's warning light: on for a second in every four, a cluster that fades up and down. */
export const RED_TIP = LANDMARK.tip
/** Vertical signs low on some mid towers: plane x, top row, length, and a share: red while it is under the look's red share. */
export const signs: [number, number, number, number][] = mid.towers.filter(t => t !== LANDMARK && hash01(t.id, 1, 4702) < .6)
  .map(t => [hash01(t.id, 2, 4702) < .5 ? t.x0 + 1 : t.x0 + t.w - 2, STREET - 13 - Math.floor(hash01(t.id, 3, 4702) * 10), 5 + Math.floor(hash01(t.id, 4, 4702) * 5), hash01(t.id, 5, 4702)])
/** Lamps along the embankment (street-plane x), and shop fronts as lit runs at the towers' feet: x, width, value. */
export const lamps = Array.from({ length: 18 }, (_, i) => -M + 6 + i * 15 + Math.floor(hash01(i, 1, 4692) * 5))
export const shops: [number, number, number][] = []
for (let x = -M; x < W + M;) { const w = 3 + Math.floor(hash01(x, 1, 4693) * 7); if (hash01(x, 2, 4693) < .62) shops.push([x, w, .55 + .4 * hash01(x, 3, 4693)]); x += w + 1 + Math.floor(hash01(x, 4, 4693) * 4) }
/** Cars: lane row, start x, speed in cells/s (speed × loop is a whole number of spans, so the flow wraps exactly). */
export const SPAN = W + 2 * M
export const cars: [number, number, number][] = [
  ...Array.from({ length: 7 }, (_, i): [number, number, number] => [LANE_E, Math.floor(hash01(i, 1, 4694) * SPAN), SPAN * 2 / P]),
  ...Array.from({ length: 9 }, (_, i): [number, number, number] => [LANE_W, Math.floor(hash01(i, 2, 4694) * SPAN), -SPAN * 3 / P]),
]
/** Soft bokeh of lights nearer than the near towers: x, y, radius, brightness (scene cells, bokeh pan). */
export const bokeh: [number, number, number, number][] = [[-4, 90, 9, .85], [16, 95, 6, .75], [32, 92, 3.5, .65], [172, 92, 4, .7], [188, 94, 8, .85], [212, 88, 7, .75], [-28, 93, 8, .7], [96, 100, 5, .55], [60, 99, 4, .5], [140, 99, 4.5, .55]]
/** Searchlights: plane x of the foot (far plane), the sweep's centre and reach (radians from straight up), phase (s). */
export const searchlights: [number, number, number, number][] = [[52, -.62, .22, 0], [146, .58, .2, 9]]

// ── windows ───────────────────────────────────────────────────────────────────
/** A visitor's switch on a tower: dark (or lit again) from time `t`, floor by floor. */
export interface Switch { dark: boolean; t: number }
/**
 * Look variants for the owner to compare (PR shots): sky glow, window share, red share, bokeh gain, how far the glow
 * fades out below the roofline (0 keeps it full down to the street), the widest gap (half, in cells) the roofline
 * bridges, and the street haze's height.
 */
export interface Look { sky: number; windows: number; red: number; bokeh: number; fade: number; bridge: number; haze: number }
export const LOOK: Look = { sky: 1, windows: 1, red: 1, bokeh: 1, fade: .85, bridge: 12, haze: 1 }
const wrap = (x: number) => ((x % P) + P) % P
/**
 * Is window slot c of plane p (index d) lit at loop time lt? Its default, then a few windows and whole floors that
 * switch on their own schedules, then the visitor's switch on its tower (floors go dark top down, and light again
 * bottom up, 45 ms a floor).
 */
export function litAt(p: Plane, d: number, c: number, x: number, y: number, lt: number, sw: Switch | undefined, now: number, look: Look): boolean {
  let on = p.lit[c] === 1 && (look.windows >= 1 || hash01(x, y, 4695) < look.windows)
  if (hash01(x, y, 4696 + d) < .05 && wrap(lt - hash01(x, y, 4697) * P) < 3 + 9 * hash01(x, y, 4698)) on = !on
  const t = p.mask[c] - 1, f = p.floor[c]
  if (hash01(t, f, 4699 + d) < .07 && wrap(lt - hash01(t, f, 4700) * P) < 6) on = !on
  if (sw) {
    const tw = p.towers[t], floors = Math.max(1, Math.ceil((tw.base - tw.top) / 2)), passed = now - sw.t >= .045 * (sw.dark ? f : floors - f)
    if (sw.dark ? passed : !passed) on = false
  }
  return on
}
/** A window with a television on: its value flickers at 6 Hz on its own beat (a whole number of beats a loop), else 0. */
export const tvAt = (x: number, y: number, lt: number) => (hash01(x, y, 4703) < .03 ? .5 + .45 * hash01(x, y, Math.floor(lt * 6)) : 0)

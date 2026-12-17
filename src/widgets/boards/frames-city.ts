/**
 * FRAMES · the rain window (#457): the city behind the glass, and the window it is seen through.
 *
 * - A skyline along the lower half: far towers and nearer blocks as dark silhouettes against a sky that glows toward
 *   the street, each with a regular grid of lit windows (some off, some floors dark), a few rooftop lights, two tall
 *   towers that break the line. Windows are the only sharp part of the city: the camera focuses on the glass.
 * - Lights are soft round bokeh discs on a 2-cell lattice with a smooth halftone falloff to the edge: a row of street
 *   lights, bigger soft discs at street level (shops, cars), a few signs up the towers, and the one red traffic light.
 * - Three planes (far towers, blocks, the street) sway a few cells over the loop, nearer planes more.
 * - The window: a faint frame edge, a mullion and a sill. Water sits only on the panes.
 * - Each drop on the glass sees the city flipped and sharp: `lensAt` reads a dilated copy of every plane, so a light
 *   still lands on a cell after the drop shrinks it.
 *
 * All of it is static or a pure function of loop time (`lt`), so the frame wraps bit-equal.
 */
import { createRaster, type Raster } from '../../engine/raster/raster'
import { dilate } from '../../engine/raster/ops'
import { hash01, smoothstep } from '../../engine/math'
import { dsin, TAU } from '../../engine/noise/dmath'
import { H, W, Y0, disc, plane, skyRow, type Plane } from './frames-skyline'

/** The glass in card cells: 192 wide, 98 tall, from card row 10 (`./frames-skyline.ts`). The loop is 20 s. */
export { W, H, Y0 }
export const P = 20
/** Plane margin (cells) either side, so a swaying plane never shows its edge. */
const M = 8, WW = W + 2 * M
/** The street line (towers stand on it) and the sill (the panes end above it). */
export const STREET = 80, SILL = 89
/** The mullion between the two panes: its two edge columns. */
export const MULLION: readonly [number, number] = [125, 129]
/** Is glass cell (x, y) on a pane (not the mullion or the sill)? */
export const onPane = (x: number, y: number) => y < SILL - 1 && (x < MULLION[0] - 1 || x > MULLION[1] + 1) && x >= 1 && x <= W - 2
/** Sway amplitude (cells) of the far, block and street planes. */
const SWAY = [.8, 1.8, 3.4]
export const sway = (d: number, lt: number) => SWAY[d] * dsin(TAU * lt / P)
/** Whole-cell sway for the planes drawn on card cells (windows), so a window never smears across two cells. */
export const swayCell = (d: number, lt: number) => Math.round(sway(d, lt))

// ── the planes: towers and their windows (the shared skyline) ─────────────────
interface Lens { lens: Raster }
const far = plane(W, H, M), mid = plane(W, H, M), near = plane(W, H, M)
export const planes: (Plane & Lens)[] = [far, mid, near].map(p => Object.assign(p, { lens: createRaster({ cols: WW, rows: H }) }))
// far towers: narrow and dimmer, windows every 2 rows, setbacks on some; two tall ones break the line
const farRow = skyRow(far, { seed: 457, base: STREET, width: [6, 12], top: [34, 54], gap: [0, 4], tall: { 3: 20, 10: 24 }, setback: .4, windows: { px: 2, py: 2, lit: .55, v0: .6, darkFloors: .18 } })
// blocks: wider and lower, in front; brighter windows every 3 rows
const midRow = skyRow(mid, { seed: 461, base: STREET, x0: -M + 4, width: [12, 22], top: [48, 66], gap: [5, 13], setback: .5, windows: { px: 2, py: 3, lit: .5, v0: .8 } })
/** Rooftop lights: white, blinking 0.5 s in every 2.5 s (2.5 s divides the loop), each on its own phase. */
export const beacons: [number, number, number][] = [
  ...farRow.filter(t => t.tip[1] < 30 || hash01(t.id, 3, 457) < .3).map((t): [number, number, number] => [t.tip[0], t.tip[1], hash01(t.id, 4, 457) * 2.5]),
  ...midRow.filter(t => hash01(t.id, 3, 461) < .35).map((t): [number, number, number] => [t.tiers[0][0] + 1, t.top - 1, hash01(t.id, 4, 461) * 2.5]),
]
/** Signs on the blocks: bokeh discs part way up. */
const signs: [number, number][] = midRow.filter(t => hash01(t.id, 5, 461) < .4).map(t => [hash01(t.id, 6, 461) < .5 ? t.x0 + 1 : t.x0 + t.w - 2, t.top + 6])

// ── lights: bokeh discs on the lattice ───────────────────────────────────────
/** A light: centre (glass cells), disc radius, brightness, plane, and how it moves (cars). */
export interface Light { x: number; y: number; r: number; v: number; d: number; red?: boolean; car?: [speed: number, span: number] }
export const lights: Light[] = []
/** The one red: a traffic light on a street corner, clear of the runs' paths. */
export const RED_LIGHT: Light = { x: 70, y: 63, r: 6, v: 1, d: 2, red: true }
{
  for (const [x, y] of signs) lights.push({ x, y, r: 3.2, v: .75, d: 1 })
  // the row of street lights along the street, small and bright
  for (let i = 0; i < 14; i++) lights.push({ x: 4 + i * 14.2 + hash01(i, 1, 465) * 3, y: STREET - 3, r: 3.8 + 1.4 * hash01(i, 2, 465), v: 1, d: 2 })
  // big soft discs at street level: shop fronts and nearer lamps, a few sizes, overlapping the row
  for (const [x, y, r, v] of [[14, 78, 15, 1], [50, 86, 10, .85], [82, 74, 8, .8], [152, 80, 17, 1], [184, 70, 10, .85], [112, 86, 9, .75], [66, 60, 6, .7], [172, 50, 5, .6], [32, 74, 7, .85], [98, 79, 12, .9], [134, 84, 8, .8], [140, 72, 6, .75], [118, 70, 5, .7], [4, 68, 5, .65]]) lights.push({ x, y, r, v, d: 2 })
  // one lamp just above the frame: a huge dim disc in the top corner
  lights.push({ x: 168, y: 2, r: 15, v: .3, d: 2 })
  // two lanes of cars, crossing in whole loops (speed × loop = a whole number of spans, so the wrap is exact)
  for (let i = 0; i < 3; i++) for (const dx of [0, 5]) lights.push({ x: i * 80 + dx, y: STREET + 4, r: 2.4, v: .85, d: 2, car: [12, 240] })
  lights.push(RED_LIGHT)
}
/** Where light `l` is at loop time `lt` (glass cells). */
export function lightAt(l: Light, lt: number): [number, number] {
  if (!l.car) return [l.x + sway(l.d, lt), l.y]
  const [v, span] = l.car, x = (((l.x + v * lt) % span) + span) % span - (span - W) / 2
  return [x + sway(l.d, lt), l.y]
}
export { disc }

// ── the lens image: every plane sharp, lights as points, dilated (lazy on first use / prepare) ─────────────
let lensBuilt = false
function ensureLens() {
  if (lensBuilt) return
  lensBuilt = true
  for (const [i, p] of planes.entries()) {
    const d = p.lens.data
    for (let k = 0; k < d.length; k++) d[k] = p.lit[k] ? p.win[k] : 0
    for (const l of lights) if (l.d === i && !l.car && !l.red) {
      const s = Math.max(1.2, l.r * .3)
      for (let y = Math.floor(l.y - s); y <= l.y + s; y++) for (let x = Math.floor(l.x - s); x <= l.x + s; x++) {
        const c = x + M
        if (c >= 0 && c < WW && y >= 0 && y < H && (x - l.x) ** 2 + (y - l.y) ** 2 <= s * s) d[y * WW + c] = Math.max(d[y * WW + c], l.v)
      }
    }
    p.lens = dilate(p.lens, 1)
  }
}
export const lensReady = (): boolean => lensBuilt
export const warmLens = (): void => { ensureLens() }
let swLt = NaN, sw0 = 0, sw1 = 0, sw2 = 0
function sways(lt: number) {
  if (swLt !== lt) { swLt = lt; sw0 = sway(0, lt); sw1 = sway(1, lt); sw2 = sway(2, lt) }
}
/** What a drop shows of the city at glass point (x, y): −1 for the red light, else brightness 0..1 (zero-alloc hot path). */
export function lensVal(x: number, y: number, lt: number): number {
  ensureLens()
  sways(lt)
  const rx = RED_LIGHT.x + sw2, dx = x - rx, dy = y - RED_LIGHT.y
  if (dx * dx + dy * dy < 6.5) return -1
  const row = Math.round(y)
  if (row < 0 || row >= H) return 0
  const base = row * WW
  let v = 0, c: number, q: number
  c = Math.round(x - sw0) + M; if (c >= 0 && c < WW) { q = planes[0].lens.data[base + c]; if (q > v) v = q }
  c = Math.round(x - sw1) + M; if (c >= 0 && c < WW) { q = planes[1].lens.data[base + c]; if (q > v) v = q }
  c = Math.round(x - sw2) + M; if (c >= 0 && c < WW) { q = planes[2].lens.data[base + c]; if (q > v) v = q }
  return v
}
/** What a drop shows of the city at glass point (x, y): the brightest plane there, and whether it is the red light. */
export function lensAt(x: number, y: number, lt: number): [v: number, red: boolean] {
  const v = lensVal(x, y, lt)
  return v < 0 ? [1, true] : [v, false]
}
/** Window value at glass cell (x, y), with each plane at its whole-cell sway `off` (0 = no window). */
export function windowAt(x: number, y: number, off: readonly number[]): number {
  const i = y * WW + M, b = mid.lit[i + x - off[1]] ? mid.win[i + x - off[1]] : 0
  return mid.mask[i + x - off[1]] ? b : far.lit[i + x - off[0]] ? far.win[i + x - off[0]] : 0
}
/** Is glass cell (x, y) inside a tower's silhouette? */
export const builtAt = (x: number, y: number, off: readonly number[]) => !!(far.mask[y * WW + x - off[0] + M] || mid.mask[y * WW + x - off[1] + M])
/** Sky glow over the city (a halftone value): faint up high, strongest toward the street. */
export const skyGlow = (y: number) => (y >= STREET ? .3 : .12 + .72 * smoothstep(8, 54, y))

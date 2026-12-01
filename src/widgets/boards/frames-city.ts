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

/** The glass in card cells: 192 wide, 98 tall, from card row 10. The loop is 20 s. */
export const W = 192, H = 98, Y0 = 10, P = 20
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

// ── the planes: towers and their windows ──────────────────────────────────────
interface Plane { mask: Uint8Array; win: Float32Array; lens: Raster }
const plane = (): Plane => ({ mask: new Uint8Array(WW * H), win: new Float32Array(WW * H), lens: createRaster({ cols: WW, rows: H }) })
const far = plane(), mid = plane(), near = plane()
export const planes = [far, mid, near]
const put = (p: Plane, x: number, y: number, v: number) => {
  const c = x + M
  if (c >= 0 && c < WW && y >= 0 && y < H) p.win[y * WW + c] = Math.max(p.win[y * WW + c], v)
}
/** A tower: its silhouette, then a regular window grid (2 cells across, `pitch` down), some floors dark, some windows off. */
function tower(p: Plane, x0: number, w: number, top: number, pitch: number, lit: number, v0: number, k: number) {
  for (let y = Math.max(0, top); y < STREET; y++) for (let x = Math.max(-M, x0); x < Math.min(W + M, x0 + w); x++) p.mask[y * WW + x + M] = 1
  for (let y = top + 2, f = 0; y < STREET - 2; y += pitch, f++) {
    const floor = hash01(k, f, 458) < .82
    for (let x = x0 + 1 + (w & 1); x < x0 + w - 1; x += 2) if (floor && hash01(x, y, 459) < lit) put(p, x, y, v0 + (1 - v0) * hash01(x, y, 460))
  }
}
/** Rooftop lights: white, blinking 0.5 s in every 2.5 s (2.5 s divides the loop), each on its own phase. */
export const beacons: [number, number, number][] = []
{
  // far towers: narrow, dimmer, windows every 2 rows; two tall ones break the line
  let x = -M, k = 0
  while (x < W + M) {
    const w = 6 + Math.floor(hash01(k, 1, 457) * 7), tall = k === 3 || k === 10, top = tall ? 20 + Math.floor(hash01(k, 2, 457) * 6) : 36 + Math.floor(hash01(k, 2, 457) * 20)
    tower(far, x, w, top, 2, .55, .6, k)
    if (tall || hash01(k, 3, 457) < .3) beacons.push([x + (w >> 1), top - 1, hash01(k, 4, 457) * 2.5])
    if (tall) for (let y = top - 6; y < top; y++) far.mask[y * WW + x + (w >> 1) + M] = 1
    x += w + 2 + Math.floor(hash01(k, 5, 457) * 6); k++
  }
}
/** Signs on the blocks: bokeh discs part way up. */
const signs: [number, number][] = []
{
  // blocks: wider and lower, in front; brighter windows every 3 rows
  let x = -M + 4, k = 0
  while (x < W + M) {
    const w = 12 + Math.floor(hash01(k, 1, 461) * 11), top = 48 + Math.floor(hash01(k, 2, 461) * 18)
    tower(mid, x, w, top, 3, .5, .8, 100 + k)
    if (hash01(k, 3, 461) < .35) beacons.push([x + 2, top - 1, hash01(k, 4, 461) * 2.5])
    if (hash01(k, 5, 461) < .4) signs.push([x + (hash01(k, 6, 461) < .5 ? 1 : w - 2), top + 6])
    x += w + 5 + Math.floor(hash01(k, 7, 461) * 9); k++
  }
}

// ── lights: bokeh discs on the lattice ───────────────────────────────────────
/** A light: centre (glass cells), disc radius, brightness, plane, and how it moves (cars). */
export interface Light { x: number; y: number; r: number; v: number; d: number; red?: boolean; car?: [speed: number, span: number] }
export const lights: Light[] = []
/** The one red: a traffic light on a street corner, clear of the runs' paths. */
export const RED_LIGHT: Light = { x: 70, y: 63, r: 6, v: 1, d: 2, red: true }
{
  for (const [x, y] of signs) lights.push({ x, y, r: 3.2, v: .75, d: 1 })
  // the row of street lights along the street, small and bright
  for (let i = 0; i < 14; i++) lights.push({ x: 4 + i * 14.2 + hash01(i, 1, 465) * 3, y: STREET - 3, r: 3.2 + 1.2 * hash01(i, 2, 465), v: 1, d: 2 })
  // big soft discs at street level: shop fronts and nearer lamps, a few sizes, overlapping the row
  for (const [x, y, r, v] of [[14, 78, 15, 1], [50, 86, 10, .85], [82, 74, 8, .8], [152, 80, 17, 1], [184, 70, 10, .85], [112, 86, 9, .75], [66, 60, 6, .7], [172, 50, 5, .6]]) lights.push({ x, y, r, v, d: 2 })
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
/** A bokeh disc's value at distance q (in radii) from its centre: a bright core falling smoothly to nothing at the rim. */
export const disc = (q: number, r: number) => (q >= 1 + .8 / r ? 0 : 1 - smoothstep(.1, 1 + .8 / r, q))

// ── the lens image: every plane sharp, lights as points, dilated ─────────────
{
  for (const [i, p] of planes.entries()) {
    const d = p.lens.data
    for (let k = 0; k < d.length; k++) d[k] = p.win[k]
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
/** What a drop shows of the city at glass point (x, y): the brightest plane there, and whether it is the red light. */
export function lensAt(x: number, y: number, lt: number): [v: number, red: boolean] {
  const r = RED_LIGHT, rx = r.x + sway(2, lt)
  if ((x - rx) ** 2 + (y - r.y) ** 2 < 6.5) return [1, true]
  const row = Math.round(y)
  if (row < 0 || row >= H) return [0, false]
  let v = 0
  for (let d = 0; d < 3; d++) {
    const c = Math.round(x - sway(d, lt)) + M
    if (c >= 0 && c < WW) v = Math.max(v, planes[d].lens.data[row * WW + c])
  }
  return [v, false]
}
/** Window value at glass cell (x, y), with each plane at its whole-cell sway `off` (0 = no window). */
export function windowAt(x: number, y: number, off: readonly number[]): number {
  const i = y * WW + M, b = mid.win[i + x - off[1]] ?? 0
  return mid.mask[i + x - off[1]] ? b : far.win[i + x - off[0]] ?? 0
}
/** Is glass cell (x, y) inside a tower's silhouette? */
export const builtAt = (x: number, y: number, off: readonly number[]) => !!(far.mask[y * WW + x - off[0] + M] || mid.mask[y * WW + x - off[1] + M])
/** Sky glow over the city (a halftone value): faint up high, strongest toward the street. */
export const skyGlow = (y: number) => (y >= STREET ? .3 : .1 + .42 * smoothstep(4, 66, y))

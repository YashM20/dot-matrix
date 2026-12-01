/**
 * FRAMES · the rain window (#457): the city behind the glass. Three depth planes (far towers, mid blocks, the street)
 * sway a few cells over the loop, nearer planes more, like a slow camera pan.
 *
 * - Tower and block windows are tiny clusters on the card's own cells (1 cell far, 2 × 2 mid), with a little sky glow
 *   round the skyline. They are the only sharp part of the city: the camera focuses on the glass.
 * - Every light (street lamps, shop fronts, signs, cars, their wet reflections and the one red traffic light) is a
 *   soft bokeh disc on the coarse lattice, nearer lights bigger, with a slightly brighter rim like a real lens.
 * - Each drop on the glass sees the city flipped and sharp: `lensAt` reads a dilated copy of every plane, so a light
 *   still lands on at least one cell after the drop shrinks it.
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
/** The street line: blocks stand on it, reflections hang under it. */
export const STREET = 74
/** Sway amplitude (cells) of the far, mid and street planes. */
const SWAY = [.8, 1.8, 3.6]
export const sway = (d: number, lt: number) => SWAY[d] * dsin(TAU * lt / P)
/** Whole-cell sway for the planes drawn on card cells (windows), so a window never smears across two cells. */
export const swayCell = (d: number, lt: number) => Math.round(sway(d, lt))

// ── the planes: buildings and their windows ───────────────────────────────────
interface Plane { mask: Uint8Array; win: Float32Array; lens: Raster }
const plane = (): Plane => ({ mask: new Uint8Array(WW * H), win: new Float32Array(WW * H), lens: createRaster({ cols: WW, rows: H }) })
const far = plane(), mid = plane(), near = plane()
export const planes = [far, mid, near]
const put = (p: Plane, x: number, y: number, v: number) => {
  const c = x + M
  if (c >= 0 && c < WW && y >= 0 && y < H) p.win[y * WW + c] = Math.max(p.win[y * WW + c], v)
}
const block = (p: Plane, x0: number, x1: number, top: number, bottom: number) => {
  for (let y = Math.max(0, top); y < Math.min(H, bottom); y++) for (let x = Math.max(-M, x0); x < Math.min(W + M, x1); x++) p.mask[y * WW + x + M] = 1
}
/** Aviation lights on the tallest far towers: they blink white, 0.4 s every 2 s (2 s divides the loop). */
export const beacons: [number, number, number][] = []
{
  // far towers: thin, tall, one-cell windows on a 2 × 3 pitch, lit in floor bands; a few lit crowns
  let x = -M, k = 0
  while (x < W + M) {
    const w = 7 + Math.floor(hash01(k, 1, 457) * 9), tall = hash01(k, 2, 457), top = Math.round(3 + 26 * tall), lit = .45 + .35 * hash01(k, 3, 457)
    block(far, x, x + w, top, STREET)
    for (let y = top + 2; y < STREET - 4; y += 3) {
      const band = hash01(k, Math.floor(y / 9), 458) < .75 ? 1 : .35
      for (let c = x + 1; c < x + w - 1; c += 2) if (hash01(c, y, 459) < lit * band) put(far, c, y, .72 + .24 * hash01(c, y, 460))
    }
    if (hash01(k, 4, 457) < .35) for (let c = x + 1; c < x + w - 1; c++) put(far, c, top, .9)
    if (top < 12) beacons.push([x + (w >> 1), top - 2, hash01(k, 5, 457) * 2])
    x += w + Math.floor(hash01(k, 6, 457) * 4); k++
  }
}
/** Signs on the mid blocks: columns of bokeh discs. */
const signs: [number, number, number][] = []
{
  // mid blocks: wider, 2 × 2 window clusters on a 4 × 4 pitch, some with only the top row lit (blinds)
  let x = -M + 3, k = 0
  while (x < W + M) {
    const w = 16 + Math.floor(hash01(k, 1, 461) * 13), top = 24 + Math.floor(hash01(k, 2, 461) * 22), lit = .3 + .3 * hash01(k, 3, 461)
    block(mid, x, x + w, top, STREET)
    for (let y = top + 3; y < STREET - 3; y += 4) for (let c = x + 2; c < x + w - 2; c += 4) {
      const h = hash01(c, y, 462)
      if (h >= lit) continue
      const v = .8 + .2 * hash01(c, y, 463), blind = hash01(c, y, 464) < .3
      put(mid, c, y, v); put(mid, c + 1, y, v)
      if (!blind) { put(mid, c, y + 1, v * .85); put(mid, c + 1, y + 1, v * .85) }
    }
    if (hash01(k, 4, 461) < .45) signs.push([x + (hash01(k, 5, 461) < .5 ? 1 : w - 2), top + 3, top + 12 + Math.floor(hash01(k, 6, 461) * 10)])
    x += w + 2 + Math.floor(hash01(k, 7, 461) * 5); k++
  }
}

// ── lights: bokeh discs on the lattice ───────────────────────────────────────
/** A light: centre (glass cells), disc radius, brightness, plane, and how it moves (cars). */
export interface Light { x: number; y: number; r: number; v: number; d: number; red?: boolean; refl?: boolean; car?: [speed: number, span: number] }
export const lights: Light[] = []
/** The one red: a traffic light on the street corner, right of centre. */
export const RED_LIGHT: Light = { x: 134, y: 47, r: 7, v: 1, d: 2, red: true }
{
  for (const [x, y0, y1] of signs) for (let y = y0; y <= y1; y += 3.5) lights.push({ x, y, r: 3.2, v: .92, d: 1 })
  // the far city: a scatter of small lights down to the street, and a row of street lamps along it
  for (let i = 0; i < 24; i++) lights.push({ x: hash01(i, 1, 467) * (W + 16) - 8, y: 50 + 22 * Math.sqrt(hash01(i, 2, 467)), r: 1.8 + 1.2 * hash01(i, 3, 467), v: .35 + .25 * hash01(i, 4, 467), d: 1 })
  for (let i = 0; i < 12; i++) lights.push({ x: 4 + i * 16.5 + hash01(i, 1, 465) * 6, y: STREET - 1, r: 2.2 + hash01(i, 2, 465), v: .62 + .25 * hash01(i, 3, 465), d: 1 })
  for (const [x, y, r] of [[22, 30, 16], [98, 24, 13], [170, 36, 17]]) lights.push({ x, y, r, v: 1, d: 2 })
  for (let i = 0; i < 6; i++) lights.push({ x: 10 + i * 33 + hash01(i, 1, 466) * 12, y: 64 + hash01(i, 2, 466) * 7, r: 7 + hash01(i, 3, 466) * 4, v: .55 + .3 * hash01(i, 4, 466), d: 2 })
  // two big soft lights right at the glass's lower corners: a lamp just out of the frame
  lights.push({ x: -4, y: 90, r: 14, v: .42, d: 2 }, { x: 198, y: 8, r: 13, v: .36, d: 2 })
  // wet street: every light above the street hangs a long, dim copy under it (not the red: it stays rare)
  for (const l of [...lights]) if ((l.d === 2 && l.y > 40 && l.r < 13) || l.y > STREET - 12) lights.push({ ...l, y: Math.min(H - 2, STREET + (STREET - l.y) * .45 + 4), r: l.r * .6, v: l.v * .28, refl: true })
  // two lanes of cars, crossing in whole loops (speed × loop = a whole number of spans, so the wrap is exact)
  for (let i = 0; i < 3; i++) for (const dx of [0, 6]) lights.push({ x: i * 80 + dx, y: 83, r: 3.4, v: .9, d: 2, car: [12, 240] })
  for (let i = 0; i < 2; i++) for (const dx of [0, 5]) lights.push({ x: 40 + i * 120 + dx, y: 78, r: 2.6, v: .55, d: 2, car: [-12, 240] })
  lights.push(RED_LIGHT)
}
/** Where light `l` is at loop time `lt` (glass cells). */
export function lightAt(l: Light, lt: number): [number, number] {
  if (!l.car) return [l.x + sway(l.d, lt), l.y]
  const [v, span] = l.car, x = (((l.x + v * lt) % span) + span) % span - (span - W) / 2
  return [x + sway(l.d, lt), l.y]
}
/**
 * A bokeh disc's value at distance q (in radii) from its centre: a soft halftone ramp over the outer half (so the
 * disc grows from small dots at its edge to full ones inside), a slightly brighter ring near the rim like a real lens.
 */
export const disc = (q: number, r: number) => (q >= 1 + 1.2 / r ? 0 : (.9 + .1 * smoothstep(.35, .8, q)) * (1 - smoothstep(.45, 1 + 1.2 / r, q)))

// ── the lens image: every plane sharp, lights as points, dilated ─────────────
{
  for (const [i, p] of planes.entries()) {
    const d = p.lens.data
    for (let k = 0; k < d.length; k++) d[k] = p.win[k]
    for (const l of lights) if (l.d === i && !l.car && !l.red) {
      const s = Math.max(1.2, l.r * .28)
      for (let y = Math.floor(l.y - s); y <= l.y + s; y++) for (let x = Math.floor(l.x - s); x <= l.x + s; x++) {
        const c = x + M
        if (c >= 0 && c < WW && y >= 0 && y < H && (x - l.x) ** 2 + (y - l.y) ** 2 <= s * s) d[y * WW + c] = Math.max(d[y * WW + c], l.refl ? l.v * 2 : l.v)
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
  const a = far.win[y * WW + x - off[0] + M] ?? 0, b = mid.win[y * WW + x - off[1] + M] ?? 0
  return mid.mask[y * WW + x - off[1] + M] ? b : a
}
/** Is glass cell (x, y) behind a far or mid building (no sky glow there)? */
export const builtAt = (x: number, y: number, off: readonly number[]) => !!(far.mask[y * WW + x - off[0] + M] || mid.mask[y * WW + x - off[1] + M])
/** Sky glow density over the city: faint up high, strongest just above the street; the street itself is dark. */
export const skyGlow = (y: number) => (y >= STREET ? .04 : .04 + .42 * smoothstep(6, STREET, y) ** 2)

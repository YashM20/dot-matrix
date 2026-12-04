/**
 * LEVELS · LOCK-ON (#462): the city below, as a wrapping height map, and two ways to see it.
 * - `aerial`: a column caster (one ray per buffer column, front to back, like a height-map flight sim): roofs, lit
 *   and shaded walls with window rows, streets, haze to the horizon. Bank rolls the buffer around the card centre.
 * - `plan`: straight down, rotated and scrolled: roofs by height, cast shadows, street lanes.
 * Both return a value per card cell (dot size = luminance, the LEVELS scene style). Pure functions of their inputs.
 */
import { hash01 } from '../../engine/math'

/** World tile size in texels (wraps). One texel is about 2 m. */
export const WS = 256
const BLOCK = 32, STREET = 7
/** Height per texel (world units, 0 = street) and a roof tone. */
export const HEIGHT = new Float32Array(WS * WS)
const ROOF = new Float32Array(WS * WS)
/** 0 street, 1 building, 2 lane mark, 3 park. */
const KIND = new Uint8Array(WS * WS)
;(() => {
  for (let by = 0; by < WS / BLOCK; by++) for (let bx = 0; bx < WS / BLOCK; bx++) {
    const park = hash01(bx, by, 7) < .04
    // split the block's lot into 2×2 or 3×2 buildings with their own heights
    const nx = hash01(bx, by, 1) < .5 ? 2 : 3, ny = 2, lot = BLOCK - STREET
    for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) {
      const tower = hash01(bx * 7 + i, by * 5 + j, 3) < .12
      const h = park ? 0 : tower ? 26 + 22 * hash01(bx + i, by + j, 4) : 5 + 12 * hash01(bx * 3 + i, by * 9 + j, 5)
      const tone = .55 + .35 * hash01(bx + i * 13, by + j * 17, 6)
      const x0 = bx * BLOCK + STREET + Math.round((i * lot) / nx), x1 = bx * BLOCK + STREET + Math.round(((i + 1) * lot) / nx) - 1
      const y0 = by * BLOCK + STREET + Math.round((j * lot) / ny), y1 = by * BLOCK + STREET + Math.round(((j + 1) * lot) / ny) - 1
      for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) {
        const k = y * WS + x
        HEIGHT[k] = h; ROOF[k] = tone * (.86 + .2 * hash01(x >> 1, y >> 1, 11)); KIND[k] = park ? 3 : 1
        // a roof edge rim and a plant box on the bigger roofs
        if (!park && (x === x0 || y === y0 || x === x1 - 1 || y === y1 - 1)) ROOF[k] = tone * .7
        if (!park && x > x0 + 2 && x < x0 + 6 && y > y0 + 2 && y < y0 + 5) { HEIGHT[k] = h + 2; ROOF[k] = .95 }
      }
    }
  }
  // lane marks down the middle of each street
  for (let y = 0; y < WS; y++) for (let x = 0; x < WS; x++) {
    const k = y * WS + x
    if (KIND[k]) continue
    const sx = x % BLOCK, sy = y % BLOCK, mid = Math.floor((STREET - 1) / 2)
    if ((sx === mid && y % 6 < 3) || (sy === mid && x % 6 < 3)) KIND[k] = 2
  }
})()

const idx = (x: number, y: number) => ((Math.floor(y) & (WS - 1)) * WS) + (Math.floor(x) & (WS - 1))
export const heightAt = (x: number, y: number) => HEIGHT[idx(x, y)]

export interface View {
  /** Camera position on the map (texels) and height. */
  x: number; y: number; h: number
  /** Heading (radians, 0 = −y on the map, clockwise). */
  yaw: number
  /** Horizon row in card rows (lower = looking down more) and focal length in cells. */
  hor: number; f: number
  /** Bank (radians, clockwise). */
  bank: number
}

const BUF = 204, FAR = 230, HAZE = .14
const buf = new Float32Array(BUF * BUF)
const ybuf = new Float32Array(BUF)
/** Render the aerial view into the buffer (BUF × BUF, the card's 144 centred in it so a bank never shows an edge). */
function cast(v: View) {
  buf.fill(-1)
  ybuf.fill(BUF)
  const sin = Math.sin(v.yaw), cos = Math.cos(v.yaw), half = BUF / 2
  const hor = v.hor + (BUF - 144) / 2
  let zPrev = 1.5
  for (let z = 2; z < FAR; z += .35 + z * .012) {
    // the row of map texels at depth z: centre ahead of the camera, spread across the columns
    const cx = v.x + sin * z, cy = v.y - cos * z, rx = cos * z / v.f, ry = sin * z / v.f
    const fog = Math.min(1, (z / FAR) ** 1.3), pz = zPrev
    for (let i = 0; i < BUF; i++) {
      const top = ybuf[i]
      if (top <= 0) continue
      const o = i - half, mx = cx + rx * o, my = cy + ry * o, k = idx(mx, my), h = HEIGHT[k]
      const sy = hor + ((v.h - h) * v.f) / z
      if (sy >= top) continue
      const y0 = Math.max(0, Math.ceil(sy)), roofEnd = Math.min(top, hor + ((v.h - h) * v.f) / pz)
      const kind = KIND[k]
      // the wall's face: the step from the last depth crossed an x edge (east or west face) or a y edge; sun from the west
      const pmx = v.x + sin * pz + (cos * pz / v.f) * o, xFace = HEIGHT[idx(pmx, my)] < h
      const wall = xFace ? (pmx < mx ? .58 : .2) : .36
      for (let y = y0; y < top; y++) {
        let val: number
        if (kind !== 1) val = kind === 2 ? .3 : kind === 3 ? .18 + .1 * hash01(Math.floor(mx / 2), Math.floor(my / 2), 2) : .05
        else if (y <= roofEnd + .5) val = ROOF[k]
        else {
          // the wall below the roof's front edge: a band of windows on every floor, the odd one dark
          const wy = v.h - ((y - hor) * z) / v.f, floor = Math.floor(wy / 3), along = Math.floor((mx + my) / 2.5)
          const win = wy - floor * 3 > 1.1 && hash01(along, floor, k & 255) > .25
          val = wall * (win ? 1.3 : .55)
        }
        buf[y * BUF + i] = val + (HAZE - val) * fog
      }
      ybuf[i] = Math.max(0, y0)
    }
    zPrev = z
  }
  return hor
}

/** The aerial view as a value per card cell (x, y ∈ 0..143); the sky gets a dim glow over the horizon. */
export function aerial(v: View): (x: number, y: number) => number {
  const hor = cast(v), s = Math.sin(-v.bank), c = Math.cos(-v.bank), m = (BUF - 144) / 2, ctr = 71.5
  return (x, y) => {
    const dx = x - ctr, dy = y - ctr, bx = Math.round(ctr + dx * c - dy * s + m), by = Math.round(ctr + dx * s + dy * c + m)
    const b = bx < 0 || by < 0 || bx >= BUF || by >= BUF ? -1 : buf[by * BUF + bx]
    if (b >= 0) return b
    const above = hor - by
    return above < 0 ? HAZE : Math.max(0, .34 * Math.exp(-above / 9)) * (by % 2 === 0 ? 1 : .6)
  }
}

/**
 * Straight down from `alt` texels up: card cell to map texel through scale (texels per cell at street level), heading
 * and centre. Roofs sit nearer, so the towers lean out from the centre and show their inner walls; sun from the top left.
 */
export function plan(cx: number, cy: number, yaw: number, scale: number, alt = 90): (x: number, y: number) => number {
  const s = Math.sin(yaw), c = Math.cos(yaw)
  return (x, y) => {
    const dx = (x - 71.5) * scale, dy = (y - 71.5) * scale, gx = dx * c - dy * s, gy = dx * s + dy * c
    // march down from the tallest roof: the first height whose map texel stands that tall is what this cell sees
    for (let z = 50; z > 0; z -= 2) {
      const f = (alt - z) / alt, k = idx(cx + gx * f, cy + gy * f), h = HEIGHT[k]
      if (h < z) continue
      if (h - z < 2) return Math.min(1, ROOF[k] * (.6 + h / 70))
      const floor = Math.floor(z / 3), win = z - floor * 3 > 1 && hash01(k & 1023, floor, 3) > .3
      return (Math.abs(gx) > Math.abs(gy) ? .42 : .26) * (win ? 1.2 : .6)
    }
    const mx = cx + gx, my = cy + gy, k = idx(mx, my), kind = KIND[k]
    let shade = 1
    for (let d = 2; d < 16; d += 2) if (HEIGHT[idx(mx - d * .6, my - d)] > d * 1.6) { shade = .4; break }
    return (kind === 2 ? .35 : kind === 3 ? .22 + .15 * hash01(Math.floor(mx / 2), Math.floor(my / 2), 9) : .06) * shade
  }
}

/**
 * OPTICS · the scenes the viewfinder looks at (#459). Each is a luma function in card cells over the viewfinder
 * window, ray cast from a camera at eye height into a few planes (a facade, the ground, the sky), so it reads as a
 * street at card size. `./optics-view.ts` bakes them onto the halftone lattice once.
 *
 * Every scene puts one strong vertical through the split circle (a lamp post, a building's lit corner), because a
 * broken vertical is what a split-image screen shows best. Original scenes: no signs, logos or places.
 * Pure and seeded: no engine-specific Math (`scripts/lib/detLint.ts`).
 */
import { clamp, hash01, smoothstep } from '../../engine/math'

/** A scene's luma at card cell (x, y), 0 void to 1 white. */
export type Luma = (x: number, y: number) => number
export interface Scene {
  /** The footer's name for it. */
  name: string
  luma: Luma
  /** Where the focus ring is sharp for it, 0 (nearest) to 1 (far). */
  sharp: number
  /** The exposure the readout shows: shutter speed and aperture. */
  shutter: string; stop: string
}

/** The split circle's centre in card cells (the lattice's middle column, between its two middle rows). */
export const CX = 71.5, CY = 57.75
const frac = (x: number) => x - Math.floor(x)
const band = (x: number, a: number, b: number) => x >= a && x < b

// ── STREET: a street that opens onto a bright square ─────────────────────────
// Camera 1.6 m up, looking down the street into the afternoon light. Shaded facades run down the left side; on the
// right one near building ends, and past it the street opens onto a sunlit square under a pale sky with a far
// skyline. A lamp post on the right pavement stands in the middle of the frame, dark against that bright gap.
const S1 = { vx: 46, vy: 62, f: 70, eye: 1.6, left: -6, right: 5.4, kerbL: -4.4, kerbR: 2, end: 11, post: 6, far: 34 }
/** Left facades (in shade): segments along the street, [start Z, roof height m, wall tone]. */
const LEFT: [number, number, number][] = [[0, 12, .3], [9, 9, .36], [16, 13, .28], [25, 10, .34]]
const RIGHT: [number, number, number][] = [[0, 14, .38]]
const segOf = (segs: [number, number, number][], z: number) => { let s = segs[0]; for (const q of segs) if (z >= q[0]) s = q; return s }
/** A facade at depth z (m along the street) and height h (m): storeys of windows, a shopfront at street level. */
function facade(z: number, h: number, tone: number, roof: number): number {
  if (h > roof - .6) return tone + .35 // the cornice, catching the sky
  if (h < 3.4) {
    // the shopfront: panes that mirror the bright square, a dark fascia over them
    const bay = frac(z / 4.5)
    return h > 2.7 ? .04 : band(bay, .1, .9) && h > .4 ? .62 : .04
  }
  // upper storeys: big dark windows, three to a facade bay
  const st = frac((h - 3.4) / 3.2), bay = frac(z / 3)
  return band(st, .2, .75) && band(bay, .25, .75) ? 0 : tone
}
/** The far skyline across the square: rows (cells) it rises above the horizon at column x. */
const skyline = (x: number) => { const b = Math.floor(x / 7); return 2.5 + 6 * hash01(b, 1, 4595) + (b % 5 === 2 ? 5 : 0) }
export const street: Luma = (x, y) => {
  const { vx, vy, f, eye } = S1, dx = (x - vx) / f, dy = (y - vy) / f
  // the lamp post: a column, an arm out over the road and the lamp's housing at its end
  const pz = S1.post, px = CX, top = vy - f * (5 - eye) / pz, foot = vy + f * eye / pz
  if (Math.abs(x - px) < 2.5 && y > top && y < foot) return 0
  if (y > top - 2.5 && y <= top + .5 && x > px - 16 && x < px + 2.5) return 0
  if (x > px - 18 && x < px - 9 && y > top && y < top + 3) return y > top + 2 ? .9 : 0
  const zg = dy > 0 ? eye / dy : Infinity
  const zr = dx > 0 ? S1.right / dx : Infinity, zl = dx < 0 ? S1.left / dx : Infinity
  if (zr < zg && zr < S1.end) { const h = eye - dy * zr; if (h <= RIGHT[0][1]) return facade(zr, h, RIGHT[0][2], RIGHT[0][1]) }
  if (zl < zg && zl < S1.far) { const h = eye - dy * zl, [, roof, tone] = segOf(LEFT, zl); if (h <= roof) return facade(zl, h, tone, roof) }
  if (zg < Infinity) {
    const gx = dx * zg
    // the square: sunlit paving in big slabs
    if (zg > S1.end + 1) return .74 + (frac(zg / 3) < .1 ? -.2 : 0)
    if (gx > S1.kerbR || gx < S1.kerbL) return Math.abs(gx - (gx > 0 ? S1.kerbR : S1.kerbL)) < .2 ? .95 : frac(zg / 1.6) < .08 ? .3 : .5
    // the road: asphalt, the zebra crossing where it meets the square, the dashed centre line
    if (zg > S1.end - 2.5 && frac((gx + 5) / 1.2) < .5) return 1
    if (Math.abs(gx + 1.2) < .14 && frac(zg / 4) < .45) return .95
    return .2 + .06 * (frac(zg / 2.3) < .5 ? 1 : 0)
  }
  // the far skyline across the square, hazy; the sky above it
  if (vy - y < skyline(x)) return .5
  return .92 + .08 * smoothstep(0, vy, y)
}

// ── CORNER: a corner building at night, its lit corner in the middle ─────────
// Two facades meet at the corner, each going away at 45°. The corner's stone trim is lit from a lamp below, so it
// stands as a bright vertical through the split. Lit windows in a dark wall; a lit shop on the ground floor.
const S2 = { vy: 82, f: 62, eye: 1.6, dist: 7.5, roof: 15.5 }
/** Lit windows: per facade, a seeded set, a little warmer near the corner. */
const lit = (side: number, col: number, floor: number) => hash01(col, floor, 4600 + side) < (col < 2 ? .7 : .42)
function cornerFacade(s: number, h: number, side: number): number {
  if (h > S2.roof) return 0
  if (h > S2.roof - .6) return .3 // the parapet's lit edge
  if (s < .45) return .95 - .25 * smoothstep(9, S2.roof, h) // the corner trim, lit from below
  if (h < 3.4) {
    // the shop: a lit window in bays under a dark fascia
    if (h > 2.7) return .12
    const bay = frac((s - .45) / 3.1)
    return band(bay, .08, .9) && h > .4 ? .78 + .14 * (1 - h / 2.7) : .1
  }
  const st = frac((h - 3.4) / 3), col = Math.floor((s - .45) / 2.2), bay = frac((s - .45) / 2.2)
  if (band(st, .14, .84) && band(bay, .14, .84)) return lit(side, col, Math.floor((h - 3.4) / 3)) ? 1 : .06
  return side ? .17 : .22
}
export const corner: Luma = (x, y) => {
  const { vy, f, eye, dist } = S2, q = (x - CX) / f, side = q < 0 ? 0 : 1, a = Math.abs(q)
  // a facade at 45° from the corner (distance `dist` ahead): s = q·d / (c − q·s) along it, with c = s = √½
  const c = .7071, den = c - a * c
  const dy = (y - vy) / f
  if (den > 0) {
    const s = a * dist / den, z = dist + s * c, h = eye - dy * z
    if (h >= 0 && h <= S2.roof) return cornerFacade(s, h, side)
    if (h < 0) {
      // the pavement: dark, with the shop's light pooled on it near the wall
      const near = clamp(1 - (y - (vy + f * eye / z)) / 14)
      return .55 * near * near
    }
  }
  if (dy > 0) return 0
  // a night sky
  return 0
}

export const scenes: Scene[] = [
  { name: 'HIGH STREET', luma: street, sharp: .4, shutter: '1/125', stop: 'F5.6' },
  { name: 'CORNER', luma: corner, sharp: .72, shutter: '1/30', stop: 'F2' },
]

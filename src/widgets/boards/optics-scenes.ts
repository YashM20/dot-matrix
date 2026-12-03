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

// ── STREET: a shopping street by day, the near pavement on the right ─────────
// Camera 1.6 m up, looking down the street. The right facade runs from the frame edge to the vanishing point; a
// lamp post on the right kerb stands in the middle of the frame, dark against the sunlit wall.
const S1 = { vx: 40, vy: 50, f: 70, eye: 1.6, left: -7, right: 5.4, kerbL: -5, kerbR: 2.6, post: 5.6 }
/** Right facade: segments along the street, [start Z, roof height m, wall tone]. */
const RIGHT: [number, number, number][] = [[0, 15, .6], [8.5, 11, .5], [15, 17, .62], [24, 10, .52], [33, 13, .58], [46, 9, .5]]
/** Left facade (in shade): [start Z, roof height, tone]. */
const LEFT: [number, number, number][] = [[0, 8, .3], [16, 10, .36], [27, 7, .28], [38, 9, .34]]
const segOf = (segs: [number, number, number][], z: number) => { let s = segs[0]; for (const q of segs) if (z >= q[0]) s = q; return s }
/** A facade at depth z (m along the street) and height h (m): storeys of windows, a shopfront at street level. */
function facade(z: number, h: number, tone: number, shade: boolean): number {
  const far = smoothstep(30, 12, z)
  const roof = segOf(shade ? LEFT : RIGHT, z)[1]
  if (h > roof - .6) return tone + .3 // the cornice, catching the sky
  let v = tone
  if (h < 3.4) {
    // the shopfront: big panes that mirror the bright street, a dark fascia over them
    const bay = frac(z / 4.5)
    v = h > 2.7 ? .04 : band(bay, .1, .9) && h > .4 ? (shade ? .5 : .86) : .04
  } else {
    // upper storeys: big dark windows, three to a facade bay
    const st = frac((h - 3.4) / 3.2), bay = frac(z / 3)
    if (band(st, .2, .75) && band(bay, .25, .75)) v = 0
  }
  // far down the street the windows melt into the wall's average
  return v * far + (tone - .1) * (1 - far)
}
export const street: Luma = (x, y) => {
  const { vx, vy, f, eye } = S1, dx = (x - vx) / f, dy = (y - vy) / f
  // the lamp post at Z 5 on the right kerb: a column, a cross arm toward the road and a lamp under its end
  const pz = S1.post, px = vx + f * (CX - vx) / f, top = vy - f * (4.4 - eye) / pz, foot = vy + f * eye / pz
  if (Math.abs(x - px) < 2.6 && y > top && y < foot) return 0
  if (y > top - 2.6 && y <= top + .5 && x > px - 15 && x < px + 2.6) return 0
  if (x > px - 16 && x < px - 7 && y > top && y < top + 3.5) return 1
  const zg = dy > 0 ? eye / dy : Infinity
  const zr = dx > 0 ? S1.right / dx : Infinity, zl = dx < 0 ? S1.left / dx : Infinity
  for (const [zw, segs, shade] of [[zr, RIGHT, false], [zl, LEFT, true]] as const) {
    if (!(zw < zg) || zw <= 0) continue
    const h = eye - dy * zw, [, roof, tone] = segOf(segs, zw)
    if (h <= roof) return facade(zw, h, tone, shade)
  }
  if (zg < Infinity) {
    const gx = dx * zg, far = smoothstep(60, 20, zg)
    let v: number
    if (gx > S1.kerbR || gx < S1.kerbL) v = Math.abs(gx - (gx > 0 ? S1.kerbR : S1.kerbL)) < .2 ? .95 : frac(zg / 1.6) < .08 ? .3 : .48
    else {
      v = .2 + .06 * (frac(zg / 2.3) < .5 ? 1 : 0)
      // the zebra crossing, and the dashed centre line beyond it
      if (band(zg, 8, 11.5) && frac((gx + 5) / 1.3) < .5) v = 1
      else if (Math.abs(gx + 1.2) < .14 && frac(zg / 5) < .45) v = .95
    }
    return v * far + .3 * (1 - far)
  }
  // the sky: brighter down at the horizon
  return .9 + .1 * smoothstep(0, vy, y)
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

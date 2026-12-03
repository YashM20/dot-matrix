/**
 * OPTICS · the scenes the viewfinder looks at (#459). Each is a luma function in card cells over the viewfinder
 * window. Both are the same simple geometry, ray cast from eye height: one street in one-point perspective, its
 * building fronts on both sides running to a vanishing point in the middle, a few rows of big windows, the road and
 * the sky between, and a lamp post on the centre line, so the split circle has one strong vertical to break.
 * Fewer, bigger shapes: anything under two halftone dots is cut. `./optics-view.ts` bakes them onto the lattice once.
 * Original scenes: no signs, logos or places. Pure and seeded: no engine-specific Math (`scripts/lib/detLint.ts`).
 */
import { hash01, smoothstep } from '../../engine/math'

/** A scene's luma at card cell (x, y), 0 dark to 1 white. */
export type Luma = (x: number, y: number) => number
export interface Scene {
  /** What the frame counter's scene is called (the checks, the PR). */
  name: string
  luma: Luma
  /** Where the focus ring is sharp for it, 0 (nearest) to 1 (far). */
  sharp: number
  /** The exposure the readout shows: shutter speed and aperture. */
  shutter: string; stop: string
}

/** The split circle's centre in card cells: the window's middle lattice column and row. */
export const CX = 71.5, CY = 69
const frac = (x: number) => x - Math.floor(x)
const band = (x: number, a: number, b: number) => x >= a && x < b

/** The street: the vanishing point, focal length (cells), eye height, fronts at ±WALL m, roofs, kerbs, the post. */
const G = { vy: 74, f: 70, eye: 1.6, wall: 6, roof: 11, kerb: 4, post: 7, postH: 6.4, bay: 3, storey: 2.6, shopH: 3 }
/** Windows stop past this depth (m): further on they are under two dots and read as noise. */
const NEAR = 15
interface Look {
  sky: (y: number) => number
  /** Left and right fronts. */
  wall: [number, number]
  /** A window, by its bay along the street, its storey and its side. */
  window: (bay: number, storey: number, side: number) => number
  /** The ground floor's band (shopfronts) by bay and side. */
  shop: (bay: number, side: number) => number
  road: number; pave: number; dash: number
  /** The roofline's cornice. */
  cornice: number
  /** The lamp post and its lamps. */
  post: number; lamp: number
  /** A lit building closing the street (night): its depth and height, or none (day: the street runs to the sky). */
  end?: { z: number; h: number; v: number }
  /** Light from `end` on the wet road under it. */
  wet?: number
}
function street(o: Look): Luma {
  const { vy, f, eye, wall, roof, kerb } = G, vx = CX
  return (x, y) => {
    // the lamp post on the centre line: a column, a cross arm, a lamp under each end
    const pz = G.post, top = vy - f * (G.postH - eye) / pz, foot = vy + f * eye / pz
    if (Math.abs(x - vx) < 2.5 && y > top && y < foot) return o.post
    if (y > top - 2.5 && y <= top + .5 && Math.abs(x - vx) < 14) return o.post
    if (y > top + .5 && y < top + 3.5 && Math.abs(x - vx) > 8 && Math.abs(x - vx) < 14) return o.lamp
    const dx = (x - vx) / f, dy = (y - vy) / f
    const zg = dy > 0 ? eye / dy : Infinity, zw = dx ? wall / Math.abs(dx) : Infinity, side = dx < 0 ? 0 : 1
    // the street's lit end (night), across the street at depth end.z
    if (o.end && zw > o.end.z && zg > o.end.z) {
      const h = eye - dy * o.end.z
      if (h >= 0 && h < o.end.h) return band(frac((x - vx) / 6 + .5), .1, .9) && h > 1 ? o.end.v : o.end.v * .4
    }
    if (zw < zg) {
      const h = eye - dy * zw
      if (h <= roof) {
        if (h > roof - .8) return o.cornice
        const bay = Math.floor(zw / G.bay), u = frac(zw / G.bay)
        if (zw > NEAR) return o.wall[side]
        if (h < G.shopH) return band(u, .12, .88) && h > .3 && h < G.shopH - .5 ? o.shop(bay, side) : o.wall[side]
        const st = Math.floor((h - G.shopH) / G.storey), v = frac((h - G.shopH) / G.storey)
        return band(u, .25, .75) && band(v, .25, .8) ? o.window(bay, st, side) : o.wall[side]
      }
      return o.sky(y)
    }
    if (zg < Infinity) {
      const gx = dx * zg
      if (Math.abs(gx) > kerb) return Math.abs(Math.abs(gx) - kerb) < .3 ? o.dash : o.pave
      if (Math.abs(gx) < .12 && frac(zg / 4) < .5) return o.dash
      // the lit end's light on the wet road: a streak down the middle, fading toward the camera
      if (o.end && o.wet && Math.abs(x - vx) < f * wall / o.end.z) return o.road + o.wet * smoothstep(vy + 70, vy + f * eye / o.end.z, y)
      return o.road
    }
    return o.sky(y)
  }
}

/** By day: pale fronts, one side in sun, rows of dark windows, a dark road between pale pavements, a bright sky. */
export const day = street({
  sky: y => .9 + .1 * smoothstep(10, G.vy, y),
  wall: [.55, .8],
  window: () => .04,
  shop: () => .1,
  cornice: .2,
  road: .28, pave: .72, dash: 1,
  post: 0, lamp: 0,
})
/** At night: black fronts with big lit windows, a lit building closing the street, its light on the wet road. */
export const night = street({
  sky: y => .1 + .18 * smoothstep(10, G.vy, y),
  wall: [.04, .06],
  window: (bay, st, side) => (hash01(bay, st, 4600 + side) < .6 ? 1 : .1),
  shop: (bay, side) => (hash01(bay, 9, 4610 + side) < .7 ? .9 : .1),
  cornice: .02,
  road: .05, pave: .26, dash: .9,
  post: 0, lamp: 1,
  end: { z: 30, h: 8, v: .95 }, wet: .6,
})

export const scenes: Scene[] = [
  { name: 'STREET', luma: day, sharp: .4, shutter: '1/125', stop: 'F5.6' },
  { name: 'NIGHT', luma: night, sharp: .72, shutter: '1/30', stop: 'F2' },
]

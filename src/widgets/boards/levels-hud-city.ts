/**
 * LEVELS · LOCK-ON (#462): the city under the eye, as a wrapping height map seen straight down.
 *
 * Blocks split into buildings of their own height, a few towers, and on the roofs a bright parapet, vents and a
 * round water tank that casts a shadow. Streets are dark with lane marks. Roofs sit nearer the eye than the street,
 * so the towers lean out from the centre and show their inner walls, lit on the sun side.
 * `bakeCity` draws the view into a lattice buffer (one value per lattice site) in a few clear tone steps, so a block
 * reads as buildings at 390, not as texture. Pure: the same view gives the same buffer.
 */
import { hash01 } from '../../engine/math'

/** World tile size in texels (wraps). */
export const WS = 256
const BLOCK = 32, STREET = 8
/** Height per texel (0 = street) and what the texel is. */
const HEIGHT = new Float32Array(WS * WS)
const KIND = new Uint8Array(WS * WS)
/** Kinds: street, lane mark, roof, parapet, vent, tank, tank rim. */
const STR = 0, LANE = 1, ROOF = 2, EDGE = 3, VENT = 4, TANK = 5, RIM = 6
/** Each roof's own tone step (0 or 1), so neighbours differ. */
const SHADE = new Uint8Array(WS * WS)

function building(x0: number, y0: number, x1: number, y1: number, h: number, seed: number) {
  const tone = hash01(seed, 6) < .5 ? 0 : 1
  for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) {
    const k = y * WS + x, edge = x < x0 + 2 || y < y0 + 2 || x >= x1 - 2 || y >= y1 - 2
    HEIGHT[k] = edge ? h + 1 : h; KIND[k] = edge ? EDGE : ROOF; SHADE[k] = tone
  }
  const w = x1 - x0, d = y1 - y0
  // a water tank on the bigger roofs, set back from a corner
  if (w >= 11 && d >= 11 && hash01(seed, 8) < .5) {
    const cx = hash01(seed, 9) < .5 ? x0 + 5.5 : x1 - 5.5, cy = hash01(seed, 10) < .5 ? y0 + 5.5 : y1 - 5.5
    for (let y = y0 + 2; y < y1 - 2; y++) for (let x = x0 + 2; x < x1 - 2; x++) {
      const r = Math.hypot(x + .5 - cx, y + .5 - cy), k = y * WS + x
      if (r < 3.4) { HEIGHT[k] = h + 5; KIND[k] = r < 2.2 ? TANK : RIM }
    }
  }
  // a row of vents along the far side
  if (w >= 11 && d >= 16) {
    const vy = hash01(seed, 11) < .5 ? y0 + 3 : y1 - 5
    for (let x = x0 + 3; x < x1 - 4; x += 4) if (hash01(seed, x) < .7) for (const [dx, dy] of [[0, 0], [1, 0], [0, 1], [1, 1]]) {
      const k = (vy + dy) * WS + x + dx
      if (KIND[k] === ROOF) { HEIGHT[k] = h + 2; KIND[k] = VENT }
    }
  }
}

;(() => {
  for (let by = 0; by < WS / BLOCK; by++) for (let bx = 0; bx < WS / BLOCK; bx++) {
    const ox = bx * BLOCK + STREET, oy = by * BLOCK + STREET, lot = BLOCK - STREET
      // 2 × 2 buildings (now and then 3 across or one deep), a gap of one texel between them
    const nx = hash01(bx, by, 1) < .2 ? 3 : 2, ny = hash01(bx, by, 2) < .25 ? 1 : 2
    for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) {
      const seed = (bx * 16 + by) * 8 + j * 3 + i, tower = hash01(seed, 3) < .12
      const h = tower ? 20 + 12 * hash01(seed, 4) : 4 + 9 * hash01(seed, 5)
      building(ox + Math.round((i * lot) / nx), oy + Math.round((j * lot) / ny), ox + Math.round(((i + 1) * lot) / nx) - 1, oy + Math.round(((j + 1) * lot) / ny) - 1, h, seed)
    }
  }
  // lane marks down the middle of each street, two texels wide so a lattice site always lands on one
  const mid = STREET / 2 - 1
  for (let y = 0; y < WS; y++) for (let x = 0; x < WS; x++) {
    const k = y * WS + x
    if (KIND[k] !== STR || HEIGHT[k]) continue
    const sx = x % BLOCK - mid, sy = y % BLOCK - mid
    if (((sx === 0 || sx === 1) && y % 8 < 4) || ((sy === 0 || sy === 1) && x % 8 < 4)) KIND[k] = LANE
  }
})()

const idx = (x: number, y: number) => ((Math.floor(y) & (WS - 1)) * WS) + (Math.floor(x) & (WS - 1))

/** The tone steps the city draws in (dot value). */
export const STEP = { street: 0, lane: .3, wallDark: .3, wallLit: .55, roofA: .6, roofB: .72, edge: .86, vent: .22, tank: 1, rim: .24 } as const

/** A view of the city: map centre (texels), heading (radians), texels per card cell at street level, eye height. */
export interface CityView { x: number; y: number; yaw: number; scale: number; alt: number }

/** Is something taller up-sun of this point (sun from the top left)? Returns the shadow's depth below that roof. */
function shadowed(mx: number, my: number, h: number): boolean {
  for (let d = 2; d < 10; d += 2) if (HEIGHT[idx(mx - d * .7, my - d)] > h + d * 2.4) return true
  return false
}

/**
 * One card point (cells from the eye centre, already turned into map axes): what the eye sees there. The march goes
 * down from the tallest roof; the first height whose texel stands that tall is the surface.
 */
function sample(v: CityView, gx: number, gy: number): number {
  for (let z = 40; z > 0; z -= 1.5) {
    const f = (v.alt - z) / v.alt, mx = v.x + gx * f, my = v.y + gy * f, k = idx(mx, my), h = HEIGHT[k]
    if (h < z) continue
    if (h - z >= 1.5) {
      // a wall facing the eye: lit on the sun side, a band of windows on every floor (3 units)
      const lit = Math.abs(gx) > Math.abs(gy) ? gx > 0 : gy > 0
      return (z % 3 < 1.5 ? 1 : .55) * (lit ? STEP.wallLit : STEP.wallDark)
    }
    const kd = KIND[k], dark = shadowed(mx, my, h)
    const lit = kd === EDGE ? STEP.edge : kd === VENT ? STEP.vent : kd === TANK ? STEP.tank : kd === RIM ? STEP.rim : SHADE[k] ? STEP.roofB : STEP.roofA
    return dark && kd !== VENT ? lit * .62 : lit
  }
  const mx = v.x + gx, my = v.y + gy, kd = KIND[idx(mx, my)]
  return kd === LANE && !shadowed(mx, my, 0) ? STEP.lane : STEP.street
}

/**
 * Bake the eye: `out[r * n + c]` for lattice site (c, r) at card cell (c·k, r·k), inside radius `R` of (cx, cy) only.
 * `shade(x, y)` dims a card point (drone shadows, clear air under the HUD); 1 = untouched.
 */
export function bakeCity(v: CityView, k: number, n: number, cx: number, cy: number, R: number, out: Float32Array, shade?: (x: number, y: number) => number) {
  const s = Math.sin(v.yaw), c = Math.cos(v.yaw)
  for (let r = 0; r < n; r++) for (let q = 0; q < n; q++) {
    const x = q * k, y = r * k, dx = x - cx, dy = y - cy
    if (dx * dx + dy * dy > R * R) { out[r * n + q] = 0; continue }
    const ux = dx * v.scale, uy = dy * v.scale
    const val = sample(v, ux * c - uy * s, ux * s + uy * c)
    out[r * n + q] = shade ? val * shade(x, y) : val
  }
}

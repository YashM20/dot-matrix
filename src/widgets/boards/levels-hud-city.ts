/**
 * LEVELS · LOCK-ON (#462): the city under the eye, as a wrapping height map seen straight down, north up.
 *
 * The map is in sites; the eye shows one site as 2 × 2 dots, so a roof's rim (half a site) and every roof detail land
 * on whole dots. A street one site wide runs every 8 sites and an avenue three wide every 32, with a dashed lane down
 * its middle. Each block splits into columns and each column into its own rows, so buildings 2 to 4 sites across
 * stagger like bricks, each with its own height and one of four roof tones, a lit rim on the sun side (north, west)
 * and a shaded one on the far side. Some roofs carry a water tank (a bright 2 × 2) or a dark vent. Towers cast a
 * shadow down-sun and, being nearer the eye, lean out from the centre and show their inner wall, banded every four
 * floors. Buildings below `BASE` sit flat. `bakeCity` draws a view into a lattice buffer: the flat city is baked once
 * at half-site texels, and only the sites a tower can lean over march. Pure: the same view gives the same buffer.
 */
import { hash01 } from '../../engine/math'

/** World tile size in sites (wraps). */
export const WS = 128
/** Roads: a street one site wide every 8 sites, and every 32 an avenue three wide with a dashed lane down the middle. */
const road = (i: number) => i % 8 === 0 || (i + 1) % 32 < 3
/** Height per site (0 = street) and what the site is. */
const HEIGHT = new Float32Array(WS * WS)
const KIND = new Uint8Array(WS * WS)
/** Kinds (0 is street): lane mark, roof, vent, tank. */
const LANE = 1, ROOF = 2, VENT = 3, TANK = 4
/** Each roof's own tone step, so neighbours differ. */
const TONE = new Uint8Array(WS * WS)
/** Below this height a building sits flat (no lean, no wall). */
const BASE = 6
/** The buildings that stand above `BASE` (x0, y0, x1, y1, top with a tank): only near these does a view march. */
const TOWERS: [number, number, number, number, number][] = []

function building(x0: number, y0: number, x1: number, y1: number, h: number, seed: number) {
  const tone = Math.floor(hash01(seed, 6) * 4), w = x1 - x0, d = y1 - y0
  for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) {
    const k = y * WS + x
    HEIGHT[k] = h; TONE[k] = tone
    // a sunlit parapet along the north edge, a shaded one along the south, where the roof is deep enough
    KIND[k] = ROOF
  }
  // a water tank (a bright 2 × 2) on the bigger roofs, or one dark vent
  if (w >= 4 && d >= 4 && hash01(seed, 8) < .4) {
    const tx = hash01(seed, 9) < .5 ? x0 : x1 - 2, ty = y0 + 1
    // a tower's tank stands two floors up; on a low roof it lies flat, so only towers rise above BASE
    for (let y = ty; y < ty + 2; y++) for (let x = tx; x < tx + 2; x++) { KIND[y * WS + x] = TANK; HEIGHT[y * WS + x] = h > BASE ? h + 2 : h }
  } else if (w >= 3 && d >= 3 && hash01(seed, 11) < .45) {
    KIND[(y0 + 1 + Math.floor(hash01(seed, 12) * (d - 2))) * WS + x0 + 1 + Math.floor(hash01(seed, 13) * (w - 2))] = VENT
  }
}

/** Split `n` sites into parts of 2 to 4 (an alley of one site between some of them). */
function split(n: number, seed: number): [number, number][] {
  const out: [number, number][] = []
  let a = 0
  while (n - a >= 2) {
    const left = n - a, w = left <= 4 ? left : Math.min(left - 2, 2 + Math.floor(hash01(seed, a) * 3))
    out.push([a, a + w]); a += w
    if (n - a >= 3 && hash01(seed, a, 1) < .2) a++
  }
  return out
}

/** Lay out the blocks, the buildings and the lane marks (once, from `ready`). */
function layOut() {
  // the lots between the roads along one axis
  const lots: [number, number][] = []
  for (let i = 0; i < WS; i++) if (!road(i) && (i === 0 || road(i - 1))) { let j = i; while (j < WS && !road(j)) j++; lots.push([i, j]) }
  lots.forEach(([lx0, lx1], bx) => lots.forEach(([ly0, ly1], by) => {
    const sb = bx * 31 + by * 17
    // columns across the block, each cut into its own rows, so the buildings stagger like bricks
    for (const [x0, x1] of split(lx1 - lx0, sb + 1)) for (const [y0, y1] of split(ly1 - ly0, sb * 7 + x0 + 2)) {
      const seed = sb * 64 + y0 * 8 + x0, tower = hash01(seed, 3) < .08
      const h = tower ? 12 + Math.floor(hash01(seed, 4) * 7) : 1 + Math.floor(hash01(seed, 5) * 5)
      building(lx0 + x0, ly0 + y0, lx0 + x1, ly0 + y1, h, seed)
      if (h > BASE) TOWERS.push([lx0 + x0, ly0 + y0, lx0 + x1, ly0 + y1, h + 2])
    }
  }))
  // the dashed lane down the middle of each avenue
  for (let y = 0; y < WS; y++) for (let x = 0; x < WS; x++) {
    const k = y * WS + x
    if (!HEIGHT[k] && ((x % 32 === 0 && y % 4 < 2 && !road(y)) || (y % 32 === 0 && x % 4 < 2 && !road(x)))) KIND[k] = LANE
  }
}

const idx = (x: number, y: number) => ((Math.floor(y) & (WS - 1)) * WS) + (Math.floor(x) & (WS - 1))

/** The tone steps the city draws in (dot value); a roof's rim is its own tone plus `lit` on the sun side, times `shd` on the far side. */
export const STEP = { street: .2, lane: .5, wallDark: .34, wallLit: .62, roof: [.55, .66, .78, .9], lit: .16, shd: .55, vent: .2, tank: 1 } as const

/** A view of the city, north up: map centre (sites), sites per card cell at street level, eye height (sites). */
export interface CityView { x: number; y: number; scale: number; alt: number }

/** Does a tower up-sun (the top left) shade this point? */
function shadowed(mx: number, my: number, h: number): boolean {
  for (let d = 1; d <= 4; d++) if (HEIGHT[idx(mx - d, my - d)] > h + d * 2.5) return true
  return false
}

function roof(k: number, mx: number, my: number, h: number): number {
  const kd = KIND[k]
  if (kd === VENT) return STEP.vent
  // the roof's rim, half a site wide: lit where it faces the sun (north, west) over a lower neighbour, shaded on the far side
  const fx = mx - Math.floor(mx), fy = my - Math.floor(my), lower = (dx: number, dy: number) => HEIGHT[idx(mx + dx, my + dy)] < h
  const rim = (fy < .5 && lower(0, -1)) || (fx < .5 && lower(-1, 0)) ? 1 : (fy >= .5 && lower(0, 1)) || (fx >= .5 && lower(1, 0)) ? -1 : 0
  const top = kd === TANK ? STEP.tank : STEP.roof[TONE[k]] * (.9 + .1 * hash01(Math.floor(mx * 2), Math.floor(my * 2), 21))
  const val = rim > 0 ? Math.min(1, top + STEP.lit) : rim < 0 ? top * STEP.shd : top
  return shadowed(mx, my, h) ? val * .6 : val
}

/** The city seen from straight above, baked once at half-site texels: roofs with their rims, streets, lane marks. */
const GS = WS * 2
let GROUND = new Float32Array(0)
const ground = (mx: number, my: number) => GROUND[(Math.floor(my * 2) & (GS - 1)) * GS + (Math.floor(mx * 2) & (GS - 1))]
/** The tallest point in the city (a tower with its tank): the march starts there. */
let TOP = 0
/**
 * Build the city on its first bake, not when the module loads: the LEVELS chunk loads on every page that shows a LEVELS
 * card, and in the browser LOCK-ON draws in the sampling worker, so the main thread never needs the city (#794).
 */
function ready() {
  if (GROUND.length) return
  layOut()
  const g = new Float32Array(GS * GS)
  for (let j = 0; j < GS; j++) for (let i = 0; i < GS; i++) {
    const mx = (i + .5) / 2, my = (j + .5) / 2, k = idx(mx, my)
    g[j * GS + i] = HEIGHT[k] > 0 ? roof(k, mx, my, HEIGHT[k]) : KIND[k] === LANE && !shadowed(mx, my, 0) ? STEP.lane : STEP.street
  }
  TOP = HEIGHT.reduce((m, h) => Math.max(m, h), 0)
  GROUND = g
}
/** Built yet? (a check reads it: loading the module builds nothing). */
export const cityBuilt = () => GROUND.length > 0

/**
 * One card point (sites from the eye centre, in map axes): what the eye sees there. The march goes down from the
 * tallest roof; the first height whose site stands that tall is the surface. Height above `BASE` sets the lean.
 */
function sample(v: CityView, gx: number, gy: number): number {
  for (let z = TOP; z > BASE; z -= .5) {
    const f = (v.alt - (z - BASE)) / v.alt, mx = v.x + gx * f, my = v.y + gy * f, h = HEIGHT[idx(mx, my)]
    if (h < z) continue
    if (h - z >= 1) {
      // a tower's wall facing the eye: lit on the sun side, a band of windows every four floors (wide enough to read)
      const lit = Math.abs(gx) > Math.abs(gy) ? gx > 0 : gy > 0
      return (Math.floor(z / 4) % 2 ? 1 : .55) * (lit ? STEP.wallLit : STEP.wallDark)
    }
    return ground(mx, my)
  }
  return ground(v.x + gx, v.y + gy)
}

/** Per lattice site of the last bake: can a tower's roof or wall land there (so the point marches)? */
let near = new Uint8Array(0)
/**
 * Bake the eye: `out[r * n + c]` for lattice site (c, r) at card cell (c·k + k/2, r·k + k/2), inside radius `R` of (cx, cy) only.
 * Away from the towers a point shows the flat city straight below it; only the sites a tower can lean over march
 * (`everywhere` marches every site: the slow reference the checks hold the fast bake to).
 */
export function bakeCity(v: CityView, k: number, n: number, cx: number, cy: number, R: number, out: Float32Array, everywhere = false) {
  ready()
  if (near.length !== n * n) near = new Uint8Array(n * n)
  near.fill(0)
  for (const [x0, y0, x1, y1, top] of TOWERS) {
    // the tower's copy nearest the view; its base at f = 1 and its top at f, in card cells
    const rx = x0 - v.x - WS * Math.round((x0 - v.x) / WS), ry = y0 - v.y - WS * Math.round((y0 - v.y) / WS)
    const f = (v.alt - (top - BASE)) / v.alt, xs = [rx, rx + x1 - x0], ys = [ry, ry + y1 - y0]
    const card = (g: number[], c: number) => g.flatMap(u => [u, u / f]).map(u => c + u / v.scale)
    const X = card(xs, cx), Y = card(ys, cy)
    const q0 = Math.max(0, Math.floor(Math.min(...X) / k) - 1), q1 = Math.min(n - 1, Math.ceil(Math.max(...X) / k) + 1)
    const r0 = Math.max(0, Math.floor(Math.min(...Y) / k) - 1), r1 = Math.min(n - 1, Math.ceil(Math.max(...Y) / k) + 1)
    if (q0 <= q1) for (let r = r0; r <= r1; r++) near.fill(1, r * n + q0, r * n + q1 + 1)
  }
  for (let r = 0; r < n; r++) for (let q = 0; q < n; q++) {
    // a lattice site draws at the middle of its k cells
    const x = q * k + k / 2, y = r * k + k / 2, dx = x - cx, dy = y - cy, i = r * n + q
    if (dx * dx + dy * dy > R * R) { out[i] = 0; continue }
    const gx = dx * v.scale, gy = dy * v.scale
    out[i] = everywhere || near[i] ? sample(v, gx, gy) : ground(v.x + gx, v.y + gy)
  }
}

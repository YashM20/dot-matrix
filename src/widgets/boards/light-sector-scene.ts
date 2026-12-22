/**
 * LIGHT · SECTOR LIGHT (#533): one frame of the night coast as dot layers.
 *
 * A pinhole camera looks out to sea from a low deck: world X right, Y up, Z away, sea level Y = 0. The scene is
 * painted on a 2-cell lattice (72 × 72 dots). Each beam of the light is a cone of lit mist: a 3D ray whose screen
 * image is a segment. A dot finds its nearest point on that segment, maps it back to a distance s along the beam
 * (perspective-correct: 1/Z is linear on screen), and takes the mist's glow there: forward scatter toward the camera,
 * falling off slowly with s, a soft-edged profile across a radius that grows with s. So the cone is narrow and
 * brightest at the lamp and wider and dimmer at the far end. The unlit mist stays a step or two darker than the cone,
 * so the beam reads against it. A beam swinging toward the viewer fades into the lamp's bloom: the flash.
 *
 * The sea is rows of swell: per lattice row, broken crests whose world length is fixed, so they lengthen toward the
 * viewer. The one red is the sector: the crests whose bearing from the light falls in the red arc, at their own size,
 * over a shoal of broken white water. The lighthouse and the boat are hand-made bitmaps (`./light-sector-props.ts`).
 */
import type { Field, Layer, Tone } from '../../engine/types'
import { clamp, hash01, smoothstep } from '../../engine/math'
import { BOAT_MOAT, DIM, GLASS, HEAD_MOAT, FAINT, IDLE, LAMP_AT, LANTERN_SIDES, MID, MULLIONS, RED, TOWER_MOAT, TX, VALUE, boatLayers, lighthouse } from './light-sector-props'

export const K = 2, COLS = 72, ROWS = 72
/** Camera: horizon row, centre column, focal length (lattice cells), eye height above the sea. */
export const HOR = 46, CX = 36, F = 60, EYE = 2
/** Lattice rows above this stay clear for the label row. */
const TOP = 5
/** The lamp in world units: on screen at LAMP_AT, its foot on the sea 80 units out. */
const LZ = 80
export const LAMP = { X: ((LAMP_AT[0] - CX) * LZ) / F, Y: EYE + ((HOR - LAMP_AT[1]) * LZ) / F, Z: LZ }
/** The red sector: bearings from the light (radians, 0 = away from the camera, π = toward it). */
export const SECTOR: [number, number] = [150 * Math.PI / 180, 158 * Math.PI / 180]
/** The heading from the light toward the camera: a beam pointing here is a flash. */
export const TO_VIEWER = Math.atan2(-LAMP.X, -LAMP.Z)
/** The signed difference a − b of two headings, in (−π, π]. */
export const angDiff = (a: number, b: number) => { const d = (((a - b) % (2 * Math.PI)) + 3 * Math.PI) % (2 * Math.PI) - Math.PI; return d === -Math.PI ? Math.PI : d }
export const proj = (X: number, Y: number, Z: number): [number, number] => [CX + (F * X) / Z, HOR + (F * (EYE - Y)) / Z]
/** World point on the sea under lattice cell (x, y) (y below the horizon). */
export const seaAt = (x: number, y: number): [number, number] => { const Z = (F * EYE) / Math.max(.25, y - HOR); return [((x - CX) * Z) / F, Z] }
const bearing = (X: number, Z: number) => { const b = Math.atan2(X - LAMP.X, Z - LAMP.Z); return b < 0 ? b + 2 * Math.PI : b }
/** 0..1: how far inside the red arc the sea point (X, Z) sits (soft at the edges). */
export const sectorOf = (X: number, Z: number) => { const a = bearing(X, Z); return smoothstep(SECTOR[0], SECTOR[0] + .015, a) * (1 - smoothstep(SECTOR[1] - .015, SECTOR[1], a)) }
/** Whether the boat whose waterline centre is at lattice (x, y) lies in the red sector. */
export const boatInSector = (x: number, y: number) => { const [X, Z] = seaAt(x, y); return sectorOf(X, Z) > .5 }

const NONE = 0
const TONES: readonly (Tone | undefined)[] = [undefined, 'faint', 'mid', 'idle', 'value', 'activeDim', 'active']
const val = new Float32Array(COLS * ROWS), tone = new Uint8Array(COLS * ROWS), sky = new Float32Array(COLS * ROWS), mist = new Float32Array(COLS * ROWS)
const put = (x: number, y: number, v: number, t: number) => { if (x >= 0 && y >= 0 && x < COLS && y < ROWS) { const i = y * COLS + x; val[i] = v; tone[i] = v > 0 ? t : NONE } }
/** Mist tone by brightness: the cone's halftone ladder. */
const ladder = (v: number) => (v < .1 ? NONE : v < .28 ? FAINT : v < .5 ? MID : v < .8 ? IDLE : VALUE)
/** Mist density: between the plain sea mist and fog (the owner's pick), enough to light the mid-sky a little. */
const FOG = 1.35

/**
 * Value noise over a 256-periodic table of fixed random values: the frame's fields read it about 10k times, and a
 * table lookup is far cheaper than hashing each lattice corner. `k` picks an independent field (a row offset).
 */
const NT = new Float32Array(256 * 256)
function noise(x: number, y: number, k: number): number {
  y += k * 37
  const xi = Math.floor(x), yi = Math.floor(y), fx = x - xi, fy = y - yi, ux = fx * fx * (3 - 2 * fx), uy = fy * fy * (3 - 2 * fy)
  const x0 = xi & 255, x1 = (xi + 1) & 255, y0 = (yi & 255) << 8, y1 = ((yi + 1) & 255) << 8
  const a = NT[y0 + x0], b = NT[y0 + x1], c = NT[y1 + x0], d = NT[y1 + x1]
  return a + (b - a) * ux + (c - a) * uy + (a - b - c + d) * ux * uy
}

// ── static tables: per sky cell its distance to the lamp, the far glow and the bank's height; per sea cell its world
// point, its row's nearness and whether it lies in the red arc ─
const DIST = new Float32Array(COLS * ROWS), FAR = new Float32Array(COLS * ROWS), BANK_Y = new Float32Array(ROWS)
const SEA_X = new Float32Array(COLS * ROWS), IN_ARC = new Uint8Array(COLS * ROWS)
/** The lighthouse's cells (white lamp and red lamp), the lantern's sides and the head's solid cells: see `ready`. */
let TOWER: ReturnType<typeof lighthouse> = [], TOWER_RED: ReturnType<typeof lighthouse> = []
let SIDES = new Set<number>(), HEAD_KEEP = new Set<number>()
let built = false
/** Built yet? (a check reads it: loading the module builds nothing). */
export const sceneBuilt = () => built
/**
 * The static tables, a stage a call (#794): the noise table in four parts, the sky and sea cells in rows, then the
 * lighthouse. The first paint built them in one go, inside /widget/light-sector/'s first commit. False once built.
 */
const NT_PART = NT.length / 4, ROW_PART = 18
let stage = 0
export function sceneStep(): boolean {
  if (built) return false
  if (stage < 4) {
    for (let i = stage * NT_PART, end = i + NT_PART; i < end; i++) NT[i] = hash01(i & 255, i >> 8, 0x5ec7)
    stage++
    return true
  }
  const y0 = (stage - 4) * ROW_PART
  if (y0 < ROWS) {
    for (let y = y0; y < Math.min(ROWS, y0 + ROW_PART); y++) {
      BANK_Y[y] = FOG * (.18 * smoothstep(HOR - 12, HOR, y) + .1 * smoothstep(TOP + 4, HOR - 12, y))
      for (let x = 0; x < COLS; x++) {
        const i = y * COLS + x
        if (y <= HOR) { DIST[i] = Math.hypot(x - LAMP_AT[0], (y - LAMP_AT[1]) * 1.15); FAR[i] = (FOG * .3 - .3) * Math.exp(-DIST[i] / 12); continue }
        const [X, Z] = seaAt(x + .5, y + .5)
        SEA_X[i] = X; IN_ARC[i] = sectorOf(X, Z) > .5 ? 1 : 0
      }
    }
    stage++
    return true
  }
  TOWER = lighthouse(false); TOWER_RED = lighthouse(true)
  SIDES = new Set(LANTERN_SIDES.map(([x, y]) => y * COLS + x))
  /** The lighthouse's solid cells (roof, gallery, tower; not the mullions): a flash's bloom paints round them. */
  HEAD_KEEP = new Set(TOWER.map(([x, y]) => y * COLS + x))
  for (const [x, y] of MULLIONS) HEAD_KEEP.delete(y * COLS + x)
  built = true
  return false
}
/**
 * Fill the static tables on the first paint, not when the module loads (#794): the LIGHT chunk loads wherever a LIGHT
 * card might show (ALL's search, every card page of the board), and this card never draws on most of them. The card's
 * warm-up (`prepare`) builds them before its first draw, a stage a slice.
 */
function ready() {
  while (sceneStep()) { /* a stage a step */ }
}

// ── the beams ───────────────────────────────────────────────────────────────────────────────────────
const TAN = .13, R0 = 1.2, G = .3
/** Henyey-Greenstein phase for scatter angle cos c, scaled so side-on is 1. */
const phase = (c: number) => ((1 + G * G) / (1 + G * G - 2 * G * c)) ** 1.5
/** Lit mist of one beam at heading `th` (0 = away from the camera), kept as the brighter of it and what `sky` holds. */
function beamInto(th: number, gain: number) {
  if (gain < .02) return
  const dx = Math.sin(th), dz = Math.cos(th), Z0 = LAMP.Z
  const S = dz < 0 ? Math.min(170, (Z0 - 20) / -dz) : 170, Z1 = Z0 + S * dz
  const [x0, y0] = proj(LAMP.X, LAMP.Y, Z0), [x1, y1] = proj(LAMP.X + S * dx, LAMP.Y, Z1)
  const ex = x1 - x0, ey = y1 - y0, L2 = ex * ex + ey * ey
  // the cone's screen box: the segment grown by its widest radius (r is monotonic in s, so an end's)
  const m = 1.5 * Math.max((F * R0) / Z0, (F * (R0 + S * TAN)) / Z1)
  const xa = Math.max(0, Math.floor(Math.min(x0, x1) - m)), xb = Math.min(COLS - 1, Math.ceil(Math.max(x0, x1) + m))
  const ya = Math.max(TOP, Math.floor(Math.min(y0, y1) - m)), yb = Math.min(HOR, Math.ceil(Math.max(y0, y1) + m))
  for (let y = ya; y <= yb; y++) for (let x = xa; x <= xb; x++) {
    const px = x - x0, py = y - y0
    const t = L2 < 1e-6 ? 0 : clamp((px * ex + py * ey) / L2)
    const s = (t * S / Z1) / ((1 - t) / Z0 + t / Z1), Z = Z0 + s * dz
    const r = (F * (R0 + s * TAN)) / Z, d = Math.hypot(px - t * ex, py - t * ey)
    if (d > 1.5 * r) continue
    // scatter angle: the beam's direction against the way back to the camera
    const wx = -(LAMP.X + s * dx), wy = EYE - LAMP.Y, wz = -Z, c = (dx * wx + dz * wz) / Math.hypot(wx, wy, wz)
    const fall = Math.exp(-s / 220) * (1 + .3 * Math.exp(-s / 12))
    // forward scatter never lifts a beam past its side-on brightness: a beam swinging toward the viewer fades instead
    const i = y * COLS + x, v = gain * Math.min(1, phase(c)) * fall * Math.exp(-2 * (d / r) ** 4) * mist[i]
    if (v > sky[i]) sky[i] = v
  }
}

export interface SceneState {
  t: number
  /** Beam headings (radians) and the glare toward the viewer (0..1). */
  beams: number[]
  glare: number
  /** The boat's waterline centre (lattice cells, fractions allowed) and its pitch (radians). */
  boat: [number, number]
  pitch: number
}

/** Paint one frame into the lattice tables. Returns whether the boat sits in the red sector (the lamp shows red). */
export function paint(s: SceneState): boolean {
  ready()
  val.fill(0); tone.fill(0); sky.fill(0)
  const drift = s.t * .35, g = s.glare
  for (let y = TOP; y <= HOR; y++) for (let x = 0; x < COLS; x++) {
    mist[y * COLS + x] = Math.max(.3, .85 + FOG * .55 * (noise(x * .09 + drift, y * .16, 1) - .5) + .3 * (noise(x * .22 - drift * 1.6, y * .33, 2) - .5))
  }
  // a beam pointing straight at the viewer gives way to the glare, so the flash is one round bloom. A beam to the
  // left leaves the card a few cells out, so only its bright base would show: it stays dim and the front cone leads
  for (const th of s.beams) beamInto(th, 1.6 * (1 - Math.exp(-((angDiff(th, TO_VIEWER) / .9) ** 2))) * (.4 + .6 * smoothstep(-.3, .2, Math.sin(th))))
  // the lamp's glare (a halo that steps down the ladder, broken by the mist), the wide glow of lit mist round it, the
  // bank on the horizon
  const core = 1.8 + 5 * g, halo = 3.5 + 4 * g, reach = 4 * halo
  for (let y = TOP; y <= HOR; y++) for (let x = 0; x < COLS; x++) {
    const i = y * COLS + x, d = DIST[i]
    const bank = BANK_Y[y] * Math.max(0, .5 + 1.4 * (noise(x * .06 + drift * .4, y * .2, 3) - .5))
    const near = d > reach ? 0 : ((1.4 + 2.6 * g) * Math.exp(-((d / core) ** 2)) + (.45 + .5 * g) * Math.exp(-d / halo)) * (.25 + .75 * mist[i])
    sky[i] += near + FAR[i] * mist[i] + bank
  }
  for (let y = TOP; y <= HOR; y++) for (let x = 0; x < COLS; x++) { const v = (1 - Math.exp(-1.5 * sky[y * COLS + x])) * (.35 + .65 * smoothstep(TOP, TOP + 6, y)); put(x, y, v, ladder(v)) }
  sea(s)
  land(s)
  const red = boatInSector(s.boat[0], s.boat[1])
  // the head and the tower keep a one-cell dark edge, so the lighthouse reads against the mist and the headland; on
  // the glass rows a beam leaving the lantern paints through its frame and that edge, so the cone starts at the glass
  const through = (i: number) => SIDES.has(i) && val[i] >= .45
  for (const [x, y] of HEAD_MOAT) if (!through(y * COLS + x)) put(x, y, 0, NONE)
  for (const [x, y] of TOWER_MOAT) put(x, y, 0, NONE)
  for (const [x, y, v, tn] of red ? TOWER_RED : TOWER) if (!through(y * COLS + x)) put(x, y, v, tn)
  // a flash: the glass lights white round the lamp, and the glare blooms out over the mist, the head's dark edge and
  // the mullions, stepped down the ladder and broken by the mist, brightest at the lamp; the roof, the gallery and
  // the tower keep their shapes inside it
  if (g > .3) for (const [x, y] of GLASS) { const v = Math.min(1, .55 + .5 * g); put(x, y, v, v >= .8 ? VALUE : IDLE) }
  if (g > .05) {
    const r = core * 2.2
    for (let y = Math.max(TOP, Math.floor(LAMP_AT[1] - r)); y <= Math.min(HOR, LAMP_AT[1] + r); y++) for (let x = Math.max(0, Math.floor(LAMP_AT[0] - r)); x <= Math.min(COLS - 1, LAMP_AT[0] + r); x++) {
      const i = y * COLS + x, v = (1 - Math.exp(-1.5 * sky[i])) * Math.min(1, 1.3 * g)
      if (v > val[i] && !HEAD_KEEP.has(i)) put(x, y, v, ladder(v))
    }
  }
  // the sea round the hull is cleared on the lattice cells under it, so the boat keeps a dark edge
  const bx = Math.round(s.boat[0]), by = Math.round(s.boat[1])
  for (const [i, j] of BOAT_MOAT) if (by + j > HOR) put(bx + i, by + j, 0, NONE)
  return red
}

function sea(s: SceneState) {
  const t = s.t
  for (let y = HOR + 1; y < ROWS; y++) {
    const near = (y - HOR) / (ROWS - HOR), seed = y * 7.13
    for (let x = 0; x < COLS; x++) {
      const i = y * COLS + x
      // a swell crest: broken dashes of a fixed world length, drifting slowly along the row
      const n = noise(SEA_X[i] * .5 + t * .25 + seed, y * 3.1, 5), crest = smoothstep(.42, .62, n)
      if (crest <= 0) continue
      // light on the water: the mist above, mirrored and smeared, plus the lamp's path under the light
      const my = Math.max(TOP, Math.min(HOR, Math.round(HOR - (y - HOR) * 1.2))), above = sky[my * COLS + x]
      const path = Math.exp(-(((x - TX) / (1.5 + near * 8)) ** 2)) * (.3 + .6 * s.glare) * (1 - near * .4)
      const v = crest * Math.min(1, .38 + .2 * near + .45 * above + path)
      // in the red arc the same crest, at its own size, takes the accent: dim, the brightest crests full
      if (IN_ARC[i]) put(x, y, Math.min(1, v + .12), crest > .75 ? RED : DIM)
      else put(x, y, v, v < .45 ? FAINT : v < .62 ? MID : IDLE)
    }
  }
  // the shoal: a little broken water in the red arc, the reason for the sector, kept quiet among the red crests
  const [sx, sy] = proj(1.3, 0, 20)
  for (let y = Math.round(sy) - 1; y <= Math.round(sy) + 2; y++) for (let x = Math.round(sx) - 7; x <= Math.round(sx) + 7; x++) {
    const e = ((x - sx) / 7.5) ** 2 + ((y - sy - .5) / 2.2) ** 2, n = noise(x * .6 + t * .9, y * .9, 6)
    if (e < 1 && n > .55 + e * .3) put(x, y, .45 + .25 * n, n > .75 ? IDLE : MID)
  }
}

/** Headland: the top row per column. A rounded hill on the left, the tower's shelf, a long slope into the sea. */
const LAND = Array.from({ length: COLS }, (_, x) => {
  if (x > 39) return ROWS
  const top = x < 8 ? 37 + x * .3 : x < 25 ? 40.5 + .4 * Math.sin((x - 8) * .4) : 41 + (x - 25) * .38
  return Math.min(Math.round(top), HOR + 1)
})
function land(s: SceneState) {
  // a dark landform: a lit crest, then a body of small dots broken by a slow rock texture, darker than the fog and
  // the sea round it; the lamp lights the crest near the tower and the slope's face toward the sea
  for (let x = 0; x < COLS; x++) {
    const top = LAND[x]
    // a dark rim above the land: its outline against the mist
    if (top <= HOR) put(x, top - 1, 0, NONE)
    for (let y = top; y <= HOR + 1 && y < ROWS; y++) {
      const depth = y - top, n = noise(x * .35, y * .5, 7), near = Math.exp(-Math.abs(x - TX) / 12) * (.7 + .3 * s.glare)
      const slope = x > 25 ? .25 : 0, lit = clamp(near * (1 - depth / 6) + slope * (1 - depth / 4) + (n - .5) * .3)
      if (depth === 0) put(x, y, .8, lit > .5 ? IDLE : MID)
      else if (n < .18) put(x, y, 0, NONE)
      else put(x, y, .42 + .12 * n, lit > .65 ? MID : FAINT)
    }
  }
  // a dark waterline under the headland: land and sea stay apart
  for (let x = 0; x < COLS && LAND[x] <= HOR; x++) put(x, HOR + 2, 0, NONE)
}

const at = (u: number, v: number) => Math.round(v * (ROWS - 1)) * COLS + Math.round(u * (COLS - 1))
const field: Field = (u, v) => val[at(u, v)]
const toneOf = (_: number, u: number, v: number) => TONES[tone[at(u, v)]]
/** The painted frame: the scene lattice, then the boat on its own sites. */
export const sceneLayers = (s: SceneState): Layer[] => [{ field, lattice: K, origin: [0, 0], toneOf }, ...boatLayers(s.boat[0], s.boat[1], s.pitch)]
/** For the checks: the tone code at lattice cell (x, y) of the last painted frame (5, 6 = the accent), and its value. */
export const toneAt = (x: number, y: number) => tone[y * COLS + x]
export const valAt = (x: number, y: number) => val[y * COLS + x]

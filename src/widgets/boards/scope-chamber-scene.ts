/**
 * SCOPE · CLOUD CHAMBER (#915): one frame of the chamber, seen from above, painted on the card's own cells.
 *
 * The fog is the lit layer of supersaturated vapour just over the chamber floor: one faint tone everywhere inside the
 * window, every cell lit, its grain a dither between two dot sizes. A lamp at the left edge lights it a little more on
 * that side, and two layers of soft wisps turn slowly round in opposite directions, once and twice a loop, so the fog
 * churns and the loop closes. No cell of fog is ever alone: there are no holes in it to leave one.
 *
 * A track is its droplets (`./scope-chamber-physics.ts`). Each condenses in its first 0.3 s, then spreads (diffusion,
 * σ ∝ √age), drifts with the chamber's slow convection, sinks out of the lit layer (it dims) and breaks up. While a
 * track is young it takes the vapour round it, so a dark seam of one cell keeps it apart from the fog. The one red is
 * the track forming now: its first 0.8 s in the accent, then white in the lamp by 1.4 s and grey as it sinks. A hold sweeps the
 * fog and the droplets under it clear; the fog grows back after.
 */
import type { Field, Layer, Tone } from '../../engine/types'
import { hash01, smoothstep } from '../../engine/math'
import { LIFE, STRIDE, type Kind } from './scope-chamber-physics'

export const COLS = 144, ROWS = 144
/** The chamber window (cells): the label row and its underline row (10) above it, the footer below. Corners rounded by r. */
export const WIN = { x0: 0, y0: 12, x1: 143, y1: 131, r: 7 }
/** The attract loop (s): the fog's wisps come round once in it. */
export const LOOP = 24

// HAZE is fog where the lamp catches a thick wisp: the mid tone, but still fog (a young track takes it, a droplet covers it)
const NONE = 0, FAINT = 1, MID = 2, IDLE = 3, VALUE = 4, DIM = 5, RED = 6, HAZE = 7
const TONES: readonly (Tone | undefined)[] = [undefined, 'faint', 'mid', 'idle', 'value', 'activeDim', 'active', 'mid']
const N = COLS * ROWS
const val = new Float32Array(N), tone = new Uint8Array(N)

// ── static tables, built a stage a call (`sceneStep`) before the first draw ────────────────────────────────────────
/** Value noise over a 256-periodic table; the dither's per-cell thresholds; the window's edge ramp per cell. */
const NT = new Float32Array(256 * 256), DITH = new Float32Array(N), EDGE = new Float32Array(N)
let stage = 0, built = false
export const sceneBuilt = () => built
const PART = NT.length / 4
/** One stage of the static tables (true while stages remain): the noise table in four parts, then the cells. */
export function sceneStep(): boolean {
  if (built) return false
  if (stage < 4) { for (let i = stage * PART, e = i + PART; i < e; i++) NT[i] = hash01(i & 255, i >> 8, 0xc10d); stage++; return true }
  for (let y = 0; y < ROWS; y++) for (let x = 0; x < COLS; x++) {
    const i = y * COLS + x
    DITH[i] = hash01(x, y, 0xd17)
    // signed distance inside the rounded window (cells), ramped over one cell
    const cx = Math.max(WIN.x0 + WIN.r - x, 0, x - (WIN.x1 - WIN.r)), cy = Math.max(WIN.y0 + WIN.r - y, 0, y - (WIN.y1 - WIN.r))
    const inside = Math.min(x - WIN.x0, WIN.x1 - x, y - WIN.y0, WIN.y1 - y), d = cx > 0 && cy > 0 ? WIN.r - Math.hypot(cx, cy) : inside
    EDGE[i] = smoothstep(-.5, .9, d)
  }
  built = true
  return false
}
function ready() { while (sceneStep()) { /* a stage a step */ } }
function noise(x: number, y: number, k: number): number {
  y += k * 41
  const xi = Math.floor(x), yi = Math.floor(y), fx = x - xi, fy = y - yi, ux = fx * fx * (3 - 2 * fx), uy = fy * fy * (3 - 2 * fy)
  const x0 = xi & 255, x1 = (xi + 1) & 255, y0 = (yi & 255) << 8, y1 = ((yi + 1) & 255) << 8
  const a = NT[y0 + x0], b = NT[y0 + x1], c = NT[y1 + x0], d = NT[y1 + x1]
  return a + (b - a) * ux + (c - a) * uy + (a - b - c + d) * ux * uy
}

// ── the frame ───────────────────────────────────────────────────────────────────────────────────────────────────
/** A track as drawn: its age (s), kind, droplets and the sweep that took the droplets under it, if one did. */
export interface TrackDraw { age: number; kind: Kind; drops: Float32Array; cut?: Sweep }
/** A source on the chamber floor: where, and how present (0..1, it fades when the visitor leaves). */
export interface SourceDraw { x: number; y: number; a: number; needle?: boolean }
/** A sweep: its centre, radius (cells) and strength (0..1). */
export interface Sweep { x: number; y: number; r: number; k: number }
export interface SceneState { t: number; tracks: TrackDraw[]; sources: SourceDraw[]; sweep: Sweep | null }

/** The chamber's slow convection (cells per second): droplets slide with it as they sink. */
const flowX = (y: number) => .45 * Math.sin(y * .045 + 1.3) + .15
const flowY = (x: number) => .3 * Math.cos(x * .05 + .4) + .1
/** How much of a cell a sweep has cleared (0..1): all of it inside, a ramp of three cells at its rim. */
const swept = (w: Sweep | null, x: number, y: number) => {
  if (!w) return 0
  const q = Math.sqrt((x - w.x) ** 2 + (y - w.y) ** 2) - w.r
  return q >= 1 ? 0 : q <= -2 ? w.k : w.k * (1 - smoothstep(-2, 1, q))
}

/** Scratch: this frame's droplets (x, y, value, tone). */
let scratch = new Float32Array(4 * 4096)
/** The fog's density on a coarse grid (every `G` cells), filled in between: the wisps are far wider than a cell. */
const G = 3, GW = Math.ceil(COLS / G) + 2, GH = Math.ceil(ROWS / G) + 2, coarse = new Float32Array(GW * GH)
function fog(s: SceneState) {
  const a = (2 * Math.PI * s.t) / LOOP, ax = 5.5 * Math.cos(a), ay = 5.5 * Math.sin(a), bx = 3.5 * Math.cos(1 - 2 * a), by = 3.5 * Math.sin(1 - 2 * a), w = s.sweep
  // the lamp at the left, and two layers of wisps turning round in opposite directions
  for (let gy = Math.floor(WIN.y0 / G); gy <= Math.ceil(WIN.y1 / G) + 1; gy++) for (let gx = 0; gx < GW; gx++) {
    const x = gx * G, y = gy * G
    coarse[gy * GW + gx] = .6 - .34 * (x / COLS) + .5 * (noise((x + ax) * .045, (y + ay) * .07, 1) - .5) + .26 * (noise((x + bx) * .11, (y + by) * .13, 2) - .5)
  }
  for (let y = WIN.y0; y <= WIN.y1; y++) {
    const gy = Math.floor(y / G), fy = y / G - gy
    // the fog lies on alternate cells, a fine even stipple (and half the dots to draw)
    for (let x = WIN.x0 + ((y + WIN.x0) & 1); x <= WIN.x1; x += 2) {
      const i = y * COLS + x, e = EDGE[i]
      if (e <= 0) continue
      const gx = Math.floor(x / G), fx = x / G - gx, c = gy * GW + gx
      let d = (coarse[c] * (1 - fx) + coarse[c + 1] * fx) * (1 - fy) + (coarse[c + GW] * (1 - fx) + coarse[c + GW + 1] * fx) * fy
      if (w) {
        // a sweep leaves the floor dark behind it and pushes a rim of fog ahead
        const q = Math.sqrt((x - w.x) ** 2 + (y - w.y) ** 2) - w.r
        if (q < 1 && DITH[i] < (q <= -2 ? w.k : w.k * (1 - smoothstep(-2, 1, q)))) continue
        if (q > -4 && q < 9) d += .35 * w.k * Math.exp(-(((q - 2.5) / 2.2) ** 2))
      }
      // three dot sizes, dithered: the step under the density and, by the cell's threshold, the one above it
      const L = Math.min(.999, Math.max(.25, .3 + .6 * d)) * 4, q = Math.floor(L), lit = (DITH[i] < L - q ? q + 1 : q) / 4
      if (e < 1 && DITH[i] > e) continue
      val[i] = lit; tone[i] = d > .44 + .5 * DITH[i] ? HAZE : FAINT
    }
  }
}
function droplets(s: SceneState): number {
  let n = 0
  for (const tr of s.tracks) {
    const g = tr.age
    if (g < 0 || g > LIFE) continue
    const D = tr.drops, m = D.length / STRIDE
    if (scratch.length < (n + m) * 4) { const b = new Float32Array(Math.max(scratch.length * 2, (n + m) * 4)); b.set(scratch); scratch = b }
    for (let j = 0; j < m; j++) {
      const o = j * STRIDE, c0 = D[o + 4], die = D[o + 5]
      if (g < c0 || g > die) continue
      const h = D[o + 6], cond = Math.min(1, (g - c0) / .14), sig = .5 * Math.sqrt(g - c0)
      let x = D[o] + D[o + 2] * sig, y = D[o + 1] + D[o + 3] * sig
      const fx = flowX(y) * g; y += flowY(x) * g; x += fx
      let v = D[o + 7] * cond * (1 - smoothstep(die - .7, die, g)) * (1 - .42 * smoothstep(.4, 3.4, g))
      if (tr.cut) v *= 1 - swept(tr.cut, x, y)
      if (v < .13 || x < -.5 || y < WIN.y0 - .5 || x > WIN.x1 + .5 || y > WIN.y1 + .5) continue
      // red while it forms, then the lamp's white, as on a chamber photograph, and down through the greys as it sinks;
      // each droplet at its own moment, so the change dissolves
      const tn = g < .75 + .3 * h ? RED : g < 1.05 + .35 * h ? DIM : v >= .6 ? VALUE : v >= .4 ? IDLE : v >= .22 ? MID : FAINT
      // a young track has taken the vapour round it: its seam (a negative tone marks it)
      scratch[n * 4] = x; scratch[n * 4 + 1] = y; scratch[n * 4 + 2] = v; scratch[n * 4 + 3] = g < 2.2 ? -tn : tn
      n++
    }
  }
  return n
}
const isFog = (c: number) => c === FAINT || c === HAZE
const put = (x: number, y: number, v: number, t: number) => { if (x >= 0 && y >= 0 && x < COLS && y < ROWS) { const i = y * COLS + x; if (v > val[i] || isFog(tone[i])) { val[i] = v; tone[i] = t } } }
/** The sources' sites, kept for the layers. */
let beads: [number, number][] = [], beadsDim: [number, number][] = [], pins: [number, number][] = []

/** Paint one frame into the cell tables. */
export function paint(s: SceneState) {
  ready()
  val.fill(0); tone.fill(0)
  fog(s)
  const n = droplets(s)
  // the seams first (fog cells round a young droplet go dark), then the droplets over them
  for (let k = 0; k < n; k++) {
    if (scratch[k * 4 + 3] >= 0) continue
    const cx = Math.round(scratch[k * 4]), cy = Math.round(scratch[k * 4 + 1])
    for (let j = -1; j <= 1; j++) for (let i = -1; i <= 1; i++) { const x = cx + i, y = cy + j; if (x >= 0 && y >= 0 && x < COLS && y < ROWS && isFog(tone[y * COLS + x])) { val[y * COLS + x] = 0; tone[y * COLS + x] = NONE } }
  }
  for (let k = 0; k < n; k++) put(Math.round(scratch[k * 4]), Math.round(scratch[k * 4 + 1]), scratch[k * 4 + 2], Math.abs(scratch[k * 4 + 3]))
  // the sources: a needle's pin and its bead, or a bead the visitor dropped, each in a clear ring
  beads = []; beadsDim = []; pins = []
  for (const src of s.sources) {
    if (src.a <= .05) continue
    if (src.needle) for (let k = 1; k <= 7; k++) pins.push([src.x - k * 1.55, src.y + k * 1.55])
    ;(src.a > .5 ? beads : beadsDim).push([src.x, src.y])
  }
  for (const [px, py] of [...pins, ...beads, ...beadsDim]) {
    const r = pins.some(q => q[0] === px && q[1] === py) ? 1.6 : 3
    for (let y = Math.floor(py - r); y <= Math.ceil(py + r); y++) for (let x = Math.floor(px - r); x <= Math.ceil(px + r); x++) {
      if (x >= 0 && y >= 0 && x < COLS && y < ROWS && (x - px) ** 2 + (y - py) ** 2 <= r * r) { val[y * COLS + x] = 0; tone[y * COLS + x] = NONE }
    }
  }
}

const at = (u: number, v: number) => Math.round(v * (ROWS - 1)) * COLS + Math.round(u * (COLS - 1))
const field: Field = (u, v) => val[at(u, v)]
const toneOf = (_: number, u: number, v: number) => TONES[tone[at(u, v)]]
const one: Field = () => 1
/** The painted frame: the cells, then the sources on their own sites. */
export const sceneLayers = (): Layer[] => [
  { field, toneOf },
  ...(pins.length ? [{ field: one, sites: pins, size: 1.5, tone: 'mid' as Tone }] : []),
  ...(beads.length ? [{ field: one, sites: beads, size: 3.4, tone: 'idle' as Tone }] : []),
  ...(beadsDim.length ? [{ field: one, sites: beadsDim, size: 2.6, tone: 'mid' as Tone }] : []),
]
/** For the checks: the tone code at cell (x, y) of the last frame (5, 6 = the accent) and its value. */
export const toneAt = (x: number, y: number) => tone[y * COLS + x]
export const valAt = (x: number, y: number) => val[y * COLS + x]
export const TONE = { NONE, FAINT, MID, IDLE, VALUE, DIM, RED, HAZE } as const

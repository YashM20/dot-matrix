/**
 * OPTICS · the darkroom's tray (#917): one frame of the tray seen from above, painted into card cells.
 *
 * A black tray with a lit rim and sloping walls, its ribbed floor under a few millimetres of developer, the sheet
 * lying on the floor. The developer's surface is a height field (`Waves`: a slosh when the tray rocks, rings where a
 * hand, a sheet or a drip touched it), read on a coarse grid. Its slope bends what lies under it (the sheet and the ribs
 * move by up to a cell or so and catch a little light) and tilts the mirror image of the safelight hanging over the
 * tray: a small red window, crisp on still developer and broken into moving streaks on a rippled one. That reflection
 * is the card's one red. A sheet held up out of the tray lies over everything with its shadow under it, and the tongs
 * lie over that.
 *
 * Pure: a frame is a function of its `View` (no engine-specific Math, `scripts/lib/detLint.ts`).
 */
import { clamp, hash01 } from '../../engine/math'
import { dexp, tsin } from '../../engine/noise/dmath'
import { SH, SW } from './optics-darkroom-print'

/** The card is 144 cells; the tray is painted on a lattice `K` cells a dot (`L` × `L` dots), its centres at `cell(c)`. */
export const N = 144, K = 1.5, L = Math.floor(N / K)
export const cell = (c: number) => (c + .5) * K - .5
/** Tone indices into `TONES` (`./optics-darkroom.ts`): none, faint, mid, idle, value, dim red, red. */
export const FAINT = 1, MID = 2, IDLE = 3, VALUE = 4, DIM = 5, RED = 6
/** The tray's rim (outer edge) and its floor, as rounded boxes: centre, half sizes, corner radius (card cells). */
export const RIM = { cx: 71.5, cy: 70.5, hw: 70, hh: 61, r: 7 }
const WALL = 5
export const FLOOR = { cx: RIM.cx, cy: RIM.cy, hw: RIM.hw - WALL, hh: RIM.hh - WALL, r: 3 }
/** The safelight's mirror image on still developer: centre, half sizes, corner radius (card cells). */
export const LAMP = { x: 31, y: 30, hw: 7.5, hh: 4, r: 3 }
/** The glow round the lamp's image (cells): its dots shrink to nothing over this reach. */
const GLOW = 3.2
/** Developer: how far its slope shifts what is under it, and how far it tilts the lamp's image (cells per unit slope). */
const BEND = 4.2, TILT = 46
/** The developer dims the paper under it a little, and its slope adds or takes a little light. */
const UNDER = .93, CATCH = .7

export interface Ring { x: number; y: number; t0: number; a: number }
/** The developer's surface at time t: the slosh's height (cells) and heading, and the rings. */
export interface Waves { t: number; slosh: number; dir: number; rings: readonly Ring[] }
/** Where the sheet is: its centre (card cells), turn (radians), scale; `lift` 0 lying in the tray, 1 held up. */
export interface Pose { x: number; y: number; rot: number; scale: number; lift: number }
/** The tongs: where their tips are and whether they grip (a sheet's corner) or lie open on the rim. */
export interface Tongs { x: number; y: number; grip: boolean }
export interface View { sheet: Float32Array | null; pose: Pose; waves: Waves; tongs: Tongs }

/** Signed distance from (x, y) to a rounded box (negative inside). */
function sd(x: number, y: number, b: { cx: number; cy: number; hw: number; hh: number; r: number }): number {
  const qx = Math.abs(x - b.cx) - b.hw + b.r, qy = Math.abs(y - b.cy) - b.hh + b.r
  const ox = Math.max(qx, 0), oy = Math.max(qy, 0)
  return Math.sqrt(ox * ox + oy * oy) + Math.min(Math.max(qx, qy), 0) - b.r
}

// ── the developer's surface ───────────────────────────────────────────────────
const G = 4, GN = N / G + 1
const hgt = new Float32Array(GN * GN), gx = new Float32Array(GN * GN), gy = new Float32Array(GN * GN)
/** Height at (x, y) of rings and slosh at time t. */
function height(w: Waves, x: number, y: number): number {
  const c = tsin(w.dir + Math.PI / 2), s = tsin(w.dir), a = x * c + y * s, b = y * c - x * s, t = w.t
  let h = w.slosh * (tsin(.27 * a - 5.3 * t) + .45 * tsin(.18 * a + .1 * b + 3.1 * t + 1.7) + .25 * tsin(.37 * b - 4.4 * t + .6))
  for (const r of w.rings) {
    const age = t - r.t0
    if (age < 0 || age > 4.5) continue
    const d = Math.sqrt((x - r.x) ** 2 + (y - r.y) ** 2) - 15 * age
    if (d > 16 || d < -26) continue
    h += r.a * dexp(-age / 1.3) * dexp(-(d * d) / 60) * tsin(.75 * d)
  }
  return h
}
/** The surface's slope on the coarse grid. */
function surface(w: Waves): void {
  for (let j = 0; j < GN; j++) for (let i = 0; i < GN; i++) hgt[j * GN + i] = height(w, i * G, j * G)
  for (let j = 0; j < GN; j++) for (let i = 0; i < GN; i++) {
    const l = hgt[j * GN + Math.max(0, i - 1)], r = hgt[j * GN + Math.min(GN - 1, i + 1)]
    const u = hgt[Math.max(0, j - 1) * GN + i], d = hgt[Math.min(GN - 1, j + 1) * GN + i]
    gx[j * GN + i] = (r - l) / (2 * G); gy[j * GN + i] = (d - u) / (2 * G)
  }
}
/** The slope at card cell (x, y), from the grid (bilinear), into `slope`. */
const slope = [0, 0]
function slopeAt(x: number, y: number): void {
  const fx = x / G, fy = y / G, i = Math.min(GN - 2, Math.floor(fx)), j = Math.min(GN - 2, Math.floor(fy)), u = fx - i, v = fy - j
  const k = j * GN + i
  slope[0] = (gx[k] * (1 - u) + gx[k + 1] * u) * (1 - v) + (gx[k + GN] * (1 - u) + gx[k + GN + 1] * u) * v
  slope[1] = (gy[k] * (1 - u) + gy[k + 1] * u) * (1 - v) + (gy[k + GN] * (1 - u) + gy[k + GN + 1] * u) * v
}

/// ── the sheet ─────────────────────────────────────────────────────────────────
/** The pose's turn, read once a frame. */
const rot = { c: 1, s: 0 }
const turn = (p: Pose) => { rot.c = tsin(p.rot + Math.PI / 2); rot.s = tsin(p.rot) }
/** The sheet's dot size at card point (x, y) (bilinear, soft one-cell edge), or −1 off the sheet; `turn(p)` first. */
function sheetAt(buf: Float32Array, p: Pose, x: number, y: number): number {
  const dx = x - p.x, dy = y - p.y
  const sx = (dx * rot.c + dy * rot.s) / p.scale + SW / 2 - .5, sy = (dy * rot.c - dx * rot.s) / p.scale + SH / 2 - .5
  const edge = Math.min(sx + .5, SW - .5 - sx, sy + .5, SH - .5 - sy)
  if (edge <= -.5) return -1
  const i = Math.max(0, Math.min(SW - 2, Math.floor(sx))), j = Math.max(0, Math.min(SH - 2, Math.floor(sy)))
  const u = clamp(sx - i), v = clamp(sy - j), k = j * SW + i
  const val = (buf[k] * (1 - u) + buf[k + 1] * u) * (1 - v) + (buf[k + SW] * (1 - u) + buf[k + SW + 1] * u) * v
  return edge >= .5 ? val : val * (edge + .5)
}
/** A card point of the sheet: its corner (sx, sy) in sheet cells from its centre, under pose p. */
export function sheetPoint(p: Pose, sx: number, sy: number): [number, number] {
  const c = tsin(p.rot + Math.PI / 2), s = tsin(p.rot)
  return [p.x + (sx * c - sy * s) * p.scale, p.y + (sx * s + sy * c) * p.scale]
}

// ── the tongs ─────────────────────────────────────────────────────────────────
/** The tongs' heading from the tips out (to the lower right, off the card) and their arms' half width. */
const TDIR = [.84, .54], TW = 1.9
/** Distance from (x, y) to the arm from tip a along the tongs' heading; `along` gets how far along it is. */
let along = 0
function arm(x: number, y: number, ax: number, ay: number): number {
  const px = x - ax, py = y - ay
  along = px * TDIR[0] + py * TDIR[1]
  return along < 0 ? Math.sqrt(px * px + py * py) : Math.abs(px * TDIR[1] - py * TDIR[0])
}

// ── the tray, once ────────────────────────────────────────────────────────────
/** Each cell's part of the tray: 0 none (off the tray, the label's and the footer's rows), 1 rim or wall, 2 meniscus, 3 floor. */
const part = new Uint8Array(L * L), wallVal = new Float32Array(L * L), wallTone = new Int8Array(L * L)
let built = false
/** Filled on the first paint, so the main thread doesn't pay for it while the worker draws the card. */
function build(): void {
  built = true
  for (let r = 0; r < L; r++) for (let c = 0; c < L; c++) {
    const x = cell(c), y = cell(r), i = r * L + c, dRim = sd(x, y, RIM), dFloor = sd(x, y, FLOOR)
    if (dRim > 0 || y < 9 || y > 132) continue
    if (dRim > -1.6) {
      // the rim's top edge: lit along the far side
      part[i] = 1; wallVal[i] = y < RIM.cy ? .8 : .58; wallTone[i] = IDLE
    } else if (dFloor > 0) {
      // the walls slope down to the floor: the far and left walls face the light, the near and right ones don't
      const nx = Math.max(0, Math.abs(x - FLOOR.cx) - FLOOR.hw) * Math.sign(x - FLOOR.cx), ny = Math.max(0, Math.abs(y - FLOOR.cy) - FLOOR.hh) * Math.sign(y - FLOOR.cy)
      const n = Math.sqrt(nx * nx + ny * ny) || 1, lit = -(nx * .45 + ny * .89) / n, deep = clamp(dFloor / WALL)
      part[i] = 1; wallVal[i] = (.36 + .3 * Math.abs(lit)) * (.55 + .45 * deep); wallTone[i] = lit > 0 ? MID : FAINT
    } else part[i] = dFloor > -1.6 ? 2 : 3
  }
}
/** Where the lamp's image (and its glow) can land: tilted points outside this box are far from it. */
const LX0 = LAMP.x - LAMP.hw - GLOW, LX1 = LAMP.x + LAMP.hw + GLOW, LY0 = LAMP.y - LAMP.hh - GLOW, LY1 = LAMP.y + LAMP.hh + GLOW
const LAMP_BOX = { cx: LAMP.x, cy: LAMP.y, hw: LAMP.hw, hh: LAMP.hh, r: LAMP.r }

/** Paint view v into `val` (dot sizes) and `ton` (tone indices), L × L lattice dots. */
/** Build the tray's table now (a warm-up slice, so the first frame doesn't). */
export const warmTray = () => { if (!built) build() }
export function paintTray(v: View, val: Float32Array, ton: Int8Array): void {
  if (!built) build()
  surface(v.waves)
  const p = v.pose, inTray = p.lift < .15, buf = v.sheet
  turn(p)
  const shX = 2.5 + 4 * p.lift, shY = 3 + 5 * p.lift
  const gap = v.tongs.grip ? 1.5 : 2.4
  // the arms' tips: either side of the tongs' tip point, across their heading; the box they lie in
  const ta = [v.tongs.x - TDIR[1] * gap, v.tongs.y + TDIR[0] * gap], tb = [v.tongs.x + TDIR[1] * gap, v.tongs.y - TDIR[0] * gap]
  const tx0 = Math.min(ta[0], tb[0]) - TW - 1, ty0 = Math.min(ta[1], tb[1]) - TW - 1
  for (let r = 0; r < L; r++) for (let c = 0; c < L; c++) {
    const x = cell(c), y = cell(r), i = r * L + c, g = part[i]
    let out = 0, tone = 0
    if (g === 1) { out = wallVal[i]; tone = wallTone[i] }
    else if (g > 1) {
      slopeAt(x, y)
      const sx = slope[0], sy = slope[1], qx = x - BEND * sx, qy = y - BEND * sy
      const s = inTray && buf ? sheetAt(buf, p, qx, qy) : -1
      // the safelight's image, tilted by the surface; it shows on the developer, over the sheet or the floor
      const lx = x + TILT * sx, ly = y + TILT * sy
      const lamp = lx > LX0 && lx < LX1 && ly > LY0 && ly < LY1 ? sd(lx, ly, LAMP_BOX) : GLOW
      if (lamp < 0) { out = .98; tone = RED }
      // its glow: full red dots among the paper's or the floor's, fewer further out, so it lights what is under it
      else if (lamp < GLOW && hash01(x, y, 9190) < (1 - lamp / GLOW) ** 2) { out = s >= 0 ? .9 : .7; tone = s >= 0 ? RED : DIM }
      else if (s >= 0) { out = s * UNDER * (1 + CATCH * (-.45 * sx - .89 * sy)); tone = VALUE }
      // the meniscus where the developer meets the walls, and the floor's ribs under it
      else if (g === 2) { out = .42; tone = MID }
      else if ((qy - FLOOR.cy + 200) % 7.5 < 1.6) { out = .5 + 2.5 * Math.abs(sx + sy); tone = FAINT }
    } else if (y < 9 || y > 132) { val[i] = 0; ton[i] = 0; continue }
    // a sheet held up over the tray, and its shadow under it
    if (!inTray && buf) {
      if (out > 0 && sheetAt(buf, p, x - shX, y - shY) > 0) out *= .18
      const s = sheetAt(buf, p, x, y)
      if (s >= 0) { out = s; tone = VALUE }
    }
    // the tongs: two bamboo arms, rubber at the tips
    if (x >= tx0 && y >= ty0) {
      const da = arm(x, y, ta[0], ta[1]), la = along, db = arm(x, y, tb[0], tb[1]), lb = along
      const d = Math.min(da, db), a = da < db ? la : lb
      if (d < TW) { const e = clamp(d / TW); out = a < 8 ? .85 - .25 * e : .95 - .35 * e; tone = a < 8 ? MID : IDLE }
    }
    val[i] = out > 0 ? Math.min(1.05, out) : 0; ton[i] = out > 0 ? tone : 0
  }
}

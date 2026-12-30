/**
 * FRAMES · the filling station in the snow (#934): one frame as dot layers. The still part comes baked per lamp
 * level from `./frames-snow-base.ts`; on top of it, in order: the tyre tracks filling in, the car with its lights,
 * and the three planes of falling snow.
 *
 * The snow: each flake falls a whole number of laps of the frame a loop and drifts a whole number of laps across it
 * per step of wind, swaying on its own beat, so the loop wraps seamlessly. The far plane is small grey dots that
 * fall slowly behind the station; the middle plane brighter card dots in front of it; the near plane a few big dots
 * on their own sites, falling fastest. A flake in the lamp light, the shop's light or a headlight's beam is a step
 * brighter. A visitor's gusts (`Gust`) push the flakes near the finger along with it and curl them either side of
 * its path, then let them drift on; after 9 s a gust is gone.
 */
import { toneIndex } from '../../engine/buffer/dotBuffer'
import type { Field, GridConfig, Layer, Tone } from '../../engine/types'
import { stbn } from '../../engine/halftone/mask'
import { clamp, smoothstep } from '../../engine/math'
import { dsin, TAU } from '../../engine/noise/dmath'
import { FULL, H, W, Y0, checkCrop, cropSites, type Crop } from './frames-skyline'
import { CAR, CAR_FOOT, CAR_TOP, LAMPS, MX, MY, OUT, ON, P, PLANES, RUTS, SX, SY, carAt, flakes, trackAt, type CarAt } from './frames-snow'
import { COLS, ROWS, baseAt, solid, toneOf, IDLE, MID, VALUE, FAINT } from './frames-snow-base'

export const GRID: GridConfig = { cols: COLS, rows: ROWS, pitch: 2.25 }
const TONES: readonly (Tone | undefined)[] = [undefined, 'faint', 'mid', 'idle', 'value', 'activeDim', 'active']
const TONE_IDX = new Int8Array(TONES.map(t => (t ? toneIndex(t, 0) : -1)))
const fine = new Float32Array(COLS * ROWS), tone = new Uint8Array(COLS * ROWS), fineTones = new Int8Array(COLS * ROWS).fill(-1)
type Pt = [number, number]
/** Big dots this frame: lamps (on, dim, out), headlights, tail lamps, near flakes (lit and not). */
const big: Record<'on' | 'dim' | 'out' | 'head' | 'tail' | 'lit' | 'dark', Pt[]> = { on: [], dim: [], out: [], head: [], tail: [], lit: [], dark: [] }

/** A push of the visitor's finger: where (scene cells), how far it moved that frame (cells), and when (board time). */
export interface Gust { x: number; y: number; vx: number; vy: number; t: number }
/** What a frame shows besides loop time: the wind step, the lamps' level, gusts, the wind's offsets per plane. */
export interface SnowState { wind: number; lamp: number; gusts: readonly Gust[]; off: readonly number[]; now: number; still: boolean }

const at = (x: number, y: number) => (y + Y0) * COLS + x
const inFrame = (x: number, y: number) => x >= 0 && x < W && y >= 0 && y < H
function put(x: number, y: number, v: number, t: number) { if (inFrame(x, y)) { const i = at(x, y); fine[i] = v; tone[i] = t } }
function lift(x: number, y: number, v: number, t: number) { if (inFrame(x, y)) { const i = at(x, y); if (v > fine[i]) { fine[i] = v; tone[i] = t } } }

// ── tracks ────────────────────────────────────────────────────────────────────
function tracks(lt: number) {
  for (let x = 0; x < W; x++) {
    const d = trackAt(x, lt)
    if (d < .03) continue
    for (const r of RUTS) {
      const i = at(x, r)
      // a rut is a dent in the snow: darker where the snow is lit, its far lip catching a little light
      if (fine[i] > .3) { fine[i] *= 1 - .62 * d; tone[i] = toneOf(fine[i]) || FAINT }
      if (d > .4 && fine[at(x, r - 1)] > .5) lift(x, r - 1, fine[at(x, r - 1)] + .08 * d, VALUE)
    }
  }
}

// ── the car ───────────────────────────────────────────────────────────────────
/** The car side on, facing right: snow on the roof, boot and bonnet, dark glass, wheels; `t` and `h` are its lamps. */
const SIDE = [
  '       ssssssssss         ',
  '      sbgggggbgggggs      ',
  '     bggggggbbgggggggb    ',
  ' sssssbbbbbbbbbbbbbbbsssss',
  'tbbbbbbbbbbbbbbbbbbbbbbbbh',
  'bbbbbbbbbbbbbbbbbbbbbbbbbb',
  'bcbbbbbbbbbbbbbbbbbbbbbbcb',
  ' bb kwk bbbbbbbbbbb kwk bb',
  '    kwk             kwk   ',
]
/** How much of the car's headlight beam reaches scene point (x, y) this frame (0 none). */
let beamAt: (x: number, y: number) => number = () => 0
function side(front: number, light: Float32Array) {
  const x0 = Math.round(front) - SIDE[0].length + 1
  for (const [r, row] of SIDE.entries()) for (let c = 0; c < row.length; c++) {
    const ch = row[c], x = x0 + c, y = CAR_TOP + r
    if (ch === ' ' || !inFrame(x, y)) continue
    const lit = light[Math.min(H - 1, CAR_TOP + 2) * W + x]
    // a dark body against the lit snow, its upper edge catching the lamps; glass with a little reflection; snow on top
    if (ch === 's') { const v = clamp(.66 + .4 * lit); put(x, y, v, toneOf(v)) }
    else if (ch === 'b') { const v = r <= 4 && SIDE[r - 1]?.[c] !== 'b' ? .36 + .45 * lit : .14 + .1 * lit; put(x, y, v, toneOf(v) || FAINT) }
    else if (ch === 'g') put(x, y, (c + r) % 3 === 0 ? .34 + .35 * lit : .12, (c + r) % 3 === 0 ? MID : FAINT)
    else if (ch === 'c') put(x, y, .45 + .3 * lit, IDLE)
    else if (ch === 'w') put(x, y, 0, 0)
    else if (ch === 'k') put(x, y, 0, 0)
    else if (ch === 'h') { put(x, y, 0, 0); big.head.push([x, y + Y0]) }
    else if (ch === 't') { put(x, y, 0, 0); big.tail.push([x, y + Y0]) }
  }
  // its shadow on the snow, then the beam ahead of it: through the air and on the ground
  for (let x = x0 + 1; x < x0 + SIDE[0].length - 1; x++) if (inFrame(x, CAR_FOOT + 1)) { const i = at(x, CAR_FOOT + 1); fine[i] *= .35; tone[i] = toneOf(fine[i]) }
  const hx = x0 + SIDE[0].length, hy = CAR_TOP + 4
  beamAt = (x, y) => { const dx = x - hx; if (dx < 1 || dx > 36) return 0; const half = 1 + .2 * dx, dy = y - hy - .55 * half; return Math.abs(dy) < half ? (1 - dx / 36) ** 2 * (1 - Math.abs(dy) / half) : 0 }
  for (let x = hx + 1; x < hx + 37; x++) for (let y = hy - 4; y < H; y++) {
    const b = beamAt(x, y)
    if (b < .04 || !inFrame(x, y)) continue
    if (y >= CAR_FOOT - 1) { const v = clamp(.34 + .9 * b + fine[at(x, y)] * .3); lift(x, y, v, toneOf(v)) }
    else if (stbn(x, y, 10) < .5 * b) lift(x, y, .22 + .4 * b, b > .5 ? MID : FAINT)
  }
}
/** The car head on, far up the road: two lights, their glare, a dark body under snow, the light it throws ahead. */
function front(c: Extract<CarAt, { kind: 'front' }>, lt: number) {
  const swing = smoothstep(CAR.turn, CAR.side, lt), s = c.s, sep = (1 + 8 * s) * (1 - .55 * swing), cx = c.x + 10 * swing, cy = c.y
  const bw = sep / 2 + 1 + 2 * s, top = cy - 1 - 1.6 * s, foot = cy + 1 + 2.6 * s
  for (let y = Math.floor(top); y <= Math.ceil(foot); y++) for (let x = Math.floor(cx - bw); x <= Math.ceil(cx + bw); x++) put(x, y, y === Math.floor(top) && stbn(x, y, 11) < .6 ? .45 : 0, MID)
  const ex = 3 + 9 * s, ey = 1 + 3.5 * s, ecy = foot + 1 + 2 * s
  for (let y = Math.floor(ecy - ey); y <= Math.ceil(ecy + ey); y++) for (let x = Math.floor(cx - ex); x <= Math.ceil(cx + ex); x++) {
    const q = ((x + .5 - cx) / ex) ** 2 + ((y + .5 - ecy) / ey) ** 2
    if (q < 1) lift(x, y, (.28 + .55 * (1 - q)) * c.fade, toneOf(.25 + .6 * (1 - q) * c.fade) || FAINT)
  }
  const r = 1 + 5 * s, lights: Pt[] = [[cx - sep / 2, cy], [cx + sep / 2, cy]]
  for (const [lx, ly] of lights) {
    for (let y = Math.floor(ly - r); y <= Math.ceil(ly + r); y++) for (let x = Math.floor(lx - r); x <= Math.ceil(lx + r); x++) {
      const d = Math.sqrt((x + .5 - lx) ** 2 + (y + .5 - ly) ** 2), g = d < r ? (1 - d / r) ** 2 * c.fade * (.45 + .55 * s) : 0
      if (g > .03 && stbn(x, y, 12) < 1.3 * g) lift(x, y, .24 + .5 * g, toneOf(.2 + .6 * g) || FAINT)
    }
    const x = Math.round(lx - .5), y = Math.round(ly - .5)
    if (s < .3) put(x, y, (.45 + 1.5 * s) * c.fade, c.fade > .6 ? VALUE : IDLE)
    else big.head.push([x, y + Y0])
  }
  beamAt = (x, y) => { let b = 0; for (const [lx, ly] of lights) { const d = Math.sqrt((x - lx) ** 2 + (y - ly) ** 2); if (d < 2 * r) b += (1 - d / (2 * r)) * c.fade } return clamp(b) }
}

// ── the snow ──────────────────────────────────────────────────────────────────
const wrapTo = (v: number, n: number) => ((v % n) + n) % n
/** How hard a gust moves each plane: the near flakes, nearer the camera, move most. */
const GAIN = [.6, 1, 1.35], REACH = 13
function snow(lt: number, st: SnowState, light: Float32Array) {
  const gusts = st.gusts
  for (const [k, p] of PLANES.entries()) {
    const f = flakes[k], driftX = p.drift * st.wind * SX / P, fallY = p.fall * SY / P, off = st.off[k] ?? 0
    for (let i = 0; i < p.n; i++) {
      const sway = (j: number, t: number) => p.sway * dsin(TAU * (f.beat[j] * t / P + f.ph[j]))
      let x = wrapTo(f.x0[i] + driftX * lt + off + sway(i, lt), SX) - MX, y = wrapTo(f.y0[i] + fallY * lt, SY) - MY
      if (gusts.length) {
        let ax = 0, ay = 0
        for (const g of gusts) {
          const age = st.still ? 1.5 : st.now - g.t
          if (age < 0 || age > 9) continue
          // where this flake was when the finger passed (it has fallen and drifted since)
          const back = st.still ? 0 : age, ex = x + ax - driftX * back - g.x, ey = y + ay - fallY * back - g.y
          const rx = wrapTo(ex + SX / 2, SX) - SX / 2, ry = ey, d2 = rx * rx + ry * ry
          if (d2 > REACH * REACH) continue
          const w = (1 - d2 / (REACH * REACH)) ** 2 * GAIN[k], A = st.still ? 1 : smoothstep(0, .3, age), B = st.still ? 0 : .8 * dsin(Math.PI * Math.min(age, 1.6) / 1.6)
          const F = st.still ? 1 : 1 - smoothstep(5, 9, age), turn = g.vx * ry - g.vy * rx > 0 ? 1 : -1
          ax += w * g.vx * A * F - turn * w * g.vy * B * F; ay += w * g.vy * A * F + turn * w * g.vx * B * F
        }
        x += ax; y += ay
      }
      const rx = Math.round(x), ry = Math.round(y)
      if (!inFrame(rx, ry) || (p.behind && solid[ry * W + rx])) continue
      const lit = clamp(light[ry * W + rx] + beamAt(rx, ry))
      if (k === 0) lift(rx, ry, .26 + .1 * f.v[i] + .34 * lit, lit > .3 ? IDLE : MID)
      else if (k === 1) {
        // in the light a flake leaves a short streak above it, as a camera sees falling snow
        lift(rx, ry, .5 + .16 * f.v[i] + .32 * lit, lit > .26 ? VALUE : IDLE)
        if (lit > .26 && ry > 0) lift(rx, ry - 1, .3 + .3 * lit, lit > .5 ? IDLE : MID)
      }
      else (lit > .22 ? big.lit : big.dark).push([rx, ry + Y0])
    }
  }
}

/** Paint loop time lt with the visitor's state `st`. */
export function paintSnow(lt: number, st: SnowState) {
  const base = baseAt(st.lamp)
  fine.set(base.fine); tone.set(base.tone)
  for (const k of Object.keys(big) as (keyof typeof big)[]) big[k].length = 0
  beamAt = () => 0
  tracks(lt)
  const car = carAt(lt)
  if (car.kind === 'side') side(car.front, base.light)
  else if (car.kind === 'front') front(car, lt)
  snow(lt, st, base.light)
  for (const [x, y] of LAMPS) (st.lamp === ON ? big.on : st.lamp === OUT ? big.out : big.dim).push([x, y + Y0])
  for (let i = Y0 * COLS; i < tone.length; i++) fineTones[i] = TONE_IDX[tone[i]]
}

/** A crop's lookups into the frame's tables, built once per crop (the layers keep stable fields). */
function view(crop: Crop) {
  checkCrop(crop, 1)
  const { x0, cols } = crop
  const fineAt = (u: number, v: number) => Math.round(v * (ROWS - 1)) * COLS + x0 + Math.round(u * (cols - 1))
  const fineField: Field = (u, v) => fine[fineAt(u, v)] ?? 0, fineToneOf = (_: number, u: number, v: number) => TONES[tone[fineAt(u, v)] ?? 0]
  const full = x0 === 0 && cols === COLS
  const cFine = full ? fine : new Float32Array(cols * ROWS), cFineTones = full ? fineTones : new Int8Array(cols * ROWS).fill(-1)
  fineField.cells = { cols, rows: ROWS, data: cFine, tones: cFineTones }
  const shift = (sites: Pt[]) => cropSites(crop, sites)
  return (): Layer[] => {
    if (!full) {
      for (let y = Y0; y < ROWS; y++) {
        const s = y * COLS + x0, d = y * cols
        cFine.set(fine.subarray(s, s + cols), d)
        cFineTones.set(fineTones.subarray(s, s + cols), d)
      }
    }
    return [
      { field: fineField, toneOf: fineToneOf },
      { field: () => .7, sites: shift(big.out), size: 1.3, tone: 'mid' },
      { field: () => .85, sites: shift(big.dim), size: 1.7, tone: 'idle' },
      { field: () => 1, sites: shift(big.on), size: 2.1, tone: 'value' },
      { field: () => .8, sites: shift(big.tail), size: 1.3, tone: 'idle' },
      { field: () => 1, sites: shift(big.head), size: 1.9, tone: 'value' },
      { field: () => .8, sites: shift(big.dark), size: 1.3, tone: 'idle' },
      { field: () => .95, sites: shift(big.lit), size: 1.6, tone: 'value' },
    ]
  }
}
const views = new Map<string, () => Layer[]>()
/** The painted frame as layers for `crop`: the card cells, then the big dots. */
export function snowLayers(crop: Crop = FULL): Layer[] {
  const key = `${crop.x0}:${crop.cols}`
  let v = views.get(key)
  if (!v) views.set(key, (v = view(crop)))
  return v()
}
/** This frame's big dots, for the checks. */
export const snowBig: Readonly<typeof big> = big

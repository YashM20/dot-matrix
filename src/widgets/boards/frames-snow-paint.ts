/**
 * FRAMES · the filling station in the snow (#934): one frame as dot layers. The still part comes baked per lamp
 * level from `./frames-snow-base.ts`; on top of it, in order: the tyre tracks filling in, the car with its lights,
 * and the three planes of falling snow.
 *
 * The snow: each flake falls a whole number of laps of the frame a loop and drifts a whole number of laps across it
 * per step of wind, swaying on its own beat, so the loop wraps seamlessly. The far plane is many small dim dots that
 * fall behind the station and the pines and thin to a haze up in the dark sky; the middle plane brighter dots in
 * front; the near plane short runs of three cells slanted with the wind, falling fastest. A flake in the lamp light,
 * the shop's light or a headlight's beam is brighter. A flake only ever lifts a cell, so over lit snow it melts in. A visitor's gusts (`Gust`) push the flakes near the finger along with it and curl them either side of
 * its path, then let them drift on; after 9 s a gust is gone.
 */
import type { Field, GridConfig, Layer } from '../../engine/types'
import { stbn } from '../../engine/halftone/mask'
import { clamp, smoothstep } from '../../engine/math'
import { dsin, TAU } from '../../engine/noise/dmath'
import { FULL, H, W, Y0, checkCrop, cropSites, type Crop } from './frames-skyline'
import { CAR, CAR_FOOT, CAR_LEN, CAR_TOP, LAMPS, MX, MY, OUT, ON, P, PLANES, RUTS, SX, SY, carAt, flakes, storyAt, trackAt, type CarAt } from './frames-snow'
import { COLS, ROWS, TONE_IDX, baseAt, solid, toneOf, IDLE, MID, VALUE, FAINT } from './frames-snow-base'

export const GRID: GridConfig = { cols: COLS, rows: ROWS, pitch: 2.25 }
import { TONES } from './frames-snow-base'
const fine = new Float32Array(COLS * ROWS), tone = new Uint8Array(COLS * ROWS), fineTones = new Int8Array(COLS * ROWS).fill(-1)
type Pt = [number, number]
/** Big dots this frame: lamps (on, dim, out), headlights, tail lamps. */
const big: Record<'on' | 'dim' | 'out' | 'head' | 'tail', Pt[]> = { on: [], dim: [], out: [], head: [], tail: [] }

/** A push of the visitor's finger: where (scene cells), how far it moved that frame (cells), and when (board time). */
export interface Gust { x: number; y: number; vx: number; vy: number; t: number }
/** What a frame shows besides loop time: the wind step, the flakes' slant (the wind it follows), the lamps' level, gusts, the wind's offsets per plane. */
export interface SnowState { wind: number; slant: number; lamp: number; gusts: readonly Gust[]; off: readonly number[]; now: number; still: boolean }

const at = (x: number, y: number) => (y + Y0) * COLS + x
const inFrame = (x: number, y: number) => x >= 0 && x < W && y >= 0 && y < H
function put(x: number, y: number, v: number, t: number) { if (inFrame(x, y)) { const i = at(x, y); fine[i] = v; tone[i] = t; fineTones[i] = TONE_IDX[t] } }
function lift(x: number, y: number, v: number, t: number) { if (inFrame(x, y)) { const i = at(x, y); if (v > fine[i]) { fine[i] = v; tone[i] = t; fineTones[i] = TONE_IDX[t] } } }

// ── tracks ────────────────────────────────────────────────────────────────────
function tracks(lt: number) {
  for (let x = 0; x < W; x++) {
    const d = trackAt(x, lt)
    if (d < .03) continue
    for (const r of RUTS) {
      const i = at(x, r)
      // a rut is a dent in the snow: darker where the snow is lit, its far lip catching a little light
      if (fine[i] > .3) { fine[i] *= 1 - .62 * d; tone[i] = toneOf(fine[i]) || FAINT; fineTones[i] = TONE_IDX[tone[i]] }
      if (d > .4 && fine[at(x, r - 1)] > .5) lift(x, r - 1, fine[at(x, r - 1)] + .08 * d, VALUE)
    }
  }
}

// ── the car ───────────────────────────────────────────────────────────────────
/**
 * The car side on, facing right: an old saloon, CAR_LEN cells long and CH tall, as one code per cell (u from the
 * rear, v from the top). Snow heaped on the roof and lying on the boot and bonnet; the top edge of the body and
 * cabin lit by the canopy (`r`); side windows with a pillar between (`g`); a chrome strip and bumpers (`c`); two
 * wheels with white walls (`k` tyre, `w` wall, `u` hub); the dark body (`b`); the tail lamp and the headlight.
 */
const CH = CAR_FOOT - CAR_TOP + 1
const SNOW = 1, RIM = 2, BODY = 3, GLASS = 4, SHINE = 5, CHROME = 6, TYRE = 7, WALL = 8, HUB = 9, HEAD = 10, TAIL = 11
const SHAPE = new Uint8Array(CAR_LEN * CH)
{
  const L = CAR_LEN, wheels = [11, 41], wy = CH - 4.4
  const bodyTop = (u: number) => 8.5 + (u < 6 ? .07 * (6 - u) ** 2 : 0) + (u > L - 6 ? .09 * (u - L + 6) ** 2 : 0)
  const rear = (v: number) => 18 - (v - 1.5) * .93, fore = (v: number) => 34 + (v - 1.5) * .93
  const cabin = (u: number, v: number) => v >= 1.5 && v <= 8.5 && u >= rear(v) && u <= fore(v)
  const body = (u: number, v: number) => u >= .5 && u <= L - .5 && v >= bodyTop(u) && v <= CH - 4.2
  for (let v = 0; v < CH; v++) for (let u = 0; u < L; u++) {
    const cu = u + .5, cv = v + .5, i = v * L + u
    const wd = Math.min(...wheels.map(w => Math.sqrt((cu - w) ** 2 + (cv - wy) ** 2)))
    let code = 0
    if (wd < 3.9) code = wd < 1.3 ? HUB : wd < 2.9 && wd > 1.9 ? WALL : TYRE
    else if (wd < 4.6 && cv > 10) code = TYRE
    else if (cabin(cu, cv) || body(cu, cv)) {
      const glass = cv > 2.5 && cv < 8 && cu > rear(cv) + 1.3 && cu < fore(cv) - 1.3 && Math.abs(cu - 26.5) > 1
      code = glass ? ((cu - 1.4 * cv) % 9 + 9) % 9 < 1.6 ? SHINE : GLASS : cv > 10 && cv < 11 && cu > 3 && cu < L - 3 ? CHROME : BODY
      if (!cabin(cu, cv - 1) && !body(cu, cv - 1)) code = RIM
      if ((cu < 2 || cu > L - 2) && cv > 10.5 && cv < 13.5) code = CHROME
    } else if ((cabin(cu, cv + 1) && cv < 1.5 && cu > 19 && cu < 33) || (cv > 0 && cv < 2 && cabin(cu, cv + 1) && cu > 16.5 && cu < 35.5)) code = SNOW
    else if (body(cu, cv + 1) && !cabin(cu, cv + 1) && cv > 6 && ((cu > 1.5 && cu < 11) || (cu > 41 && cu < L - 3))) code = SNOW
    SHAPE[i] = code
  }
  SHAPE[10 * L + L - 2] = HEAD; SHAPE[10 * L + 1] = TAIL
}
/** The cells (u, v pairs) of the dark gap round the car's outline, above its wheels' feet: built once. */
const HALO: number[] = []
{
  const own = (u: number, v: number) => u >= 0 && u < CAR_LEN && v >= 0 && v < CH && SHAPE[v * CAR_LEN + u] > 0
  for (let v = 0; v < CH - 4; v++) for (let u = -1; u <= CAR_LEN; u++) {
    if (!own(u, v) && (own(u + 1, v) || own(u - 1, v) || own(u, v + 1) || own(u + 1, v + 1) || own(u - 1, v + 1))) HALO.push(u, v)
  }
}
/** How much of the car's headlight beam reaches scene point (x, y) this frame (0 none). */
let beamAt: (x: number, y: number) => number = () => 0
function side(front: number, light: Float32Array) {
  const x0 = Math.round(front) - CAR_LEN + 1
  // its shadow on the snow first, under the body and between the wheels
  for (let x = x0 + 3; x < x0 + CAR_LEN - 3; x++) for (const y of [CAR_FOOT, CAR_FOOT + 1]) if (inFrame(x, y)) { const i = at(x, y); fine[i] *= y === CAR_FOOT ? .3 : .6; tone[i] = toneOf(fine[i]) || FAINT; fineTones[i] = TONE_IDX[tone[i]] }
  // a cell of dark round its outline, so its snow and rim stand off the bright pool behind it
  for (let k = 0; k < HALO.length; k += 2) put(x0 + HALO[k], CAR_TOP + HALO[k + 1], 0, 0)
  for (let v = 0; v < CH; v++) for (let u = 0; u < CAR_LEN; u++) {
    const code = SHAPE[v * CAR_LEN + u], x = x0 + u, y = CAR_TOP + v
    if (!code || !inFrame(x, y)) continue
    // the lamps' light at the car, a little above it: the rim and the snow catch it; the rest stays dark against the pool
    const lit = light[(CAR_TOP - 2) * W + x]
    switch (code) {
      case SNOW: put(x, y, clamp(.72 + .3 * lit), lit > .2 ? VALUE : IDLE); break
      case RIM: { const v2 = clamp(.4 + .6 * lit); put(x, y, v2, toneOf(v2) || MID); break }
      // the body is lit from the canopy, brighter high up; the glass is dark with a streak of reflection
      case BODY: { const L = clamp(3 * lit), s2 = v < 10 ? .5 + .25 * L : v < 13 ? .42 + .2 * L : .3 + .1 * L; put(x, y, s2, v < 10 && L > .5 ? IDLE : L > .2 || v < 13 ? MID : FAINT); break }
      case GLASS: put(x, y, 0, 0); break
      case SHINE: put(x, y, .3 + .3 * lit, lit > .2 ? MID : FAINT); break
      case CHROME: put(x, y, .6 + .35 * lit, lit > .3 ? VALUE : IDLE); break
      case WALL: put(x, y, .7 + .25 * lit, lit > .25 ? VALUE : IDLE); break
      case HUB: put(x, y, .45, MID); break
      case TYRE: put(x, y, 0, 0); break
      case HEAD: put(x, y, 0, 0); big.head.push([x, y + Y0]); break
      case TAIL: put(x, y, 0, 0); big.tail.push([x, y + Y0]); break
    }
  }
  // the beam ahead of it: through the falling snow and on the ground
  const hx = x0 + CAR_LEN, hy = CAR_TOP + 10, reach = 44
  beamAt = (x, y) => { const dx = x - hx; if (dx < 1 || dx > reach) return 0; const half = 1 + .22 * dx, dy = y - hy - .45 * half; return Math.abs(dy) < half ? (1 - dx / reach) ** 2 * (1 - Math.abs(dy) / half) : 0 }
  for (let x = hx + 1; x <= hx + reach; x++) for (let y = hy - 6; y < H; y++) {
    const b = beamAt(x, y)
    if (b < .04 || !inFrame(x, y)) continue
    if (y >= CAR_FOOT - 2) { const v = clamp(.4 + .9 * b + fine[at(x, y)] * .3); lift(x, y, v, toneOf(v)) }
    else if (stbn(x, y, 10) < .45 * b) lift(x, y, .24 + .4 * b, b > .45 ? IDLE : MID)
  }
}
/** The car head on, far up the road: two lights, their glare, a dark body under snow, the light it throws ahead. */
function front(c: Extract<CarAt, { kind: 'front' }>, lt: number) {
  const swing = smoothstep(CAR.turn, CAR.side, storyAt(lt)), s = c.s, sep = (1 + 13 * s) * (1 - .55 * swing), cx = c.x + 14 * swing, cy = c.y
  const bw = sep / 2 + 1 + 3.5 * s, top = cy - 1 - 6 * s, foot = cy + 1 + 4 * s
  for (let y = Math.floor(top); y <= Math.ceil(foot); y++) for (let x = Math.floor(cx - bw); x <= Math.ceil(cx + bw); x++) put(x, y, y === Math.floor(top) && stbn(x, y, 11) < .6 ? .45 : 0, MID)
  const ex = 3 + 13 * s, ey = 1 + 4 * s, ecy = foot + 1 + 2.5 * s
  for (let y = Math.floor(ecy - ey); y <= Math.ceil(ecy + ey); y++) for (let x = Math.floor(cx - ex); x <= Math.ceil(cx + ex); x++) {
    const q = ((x + .5 - cx) / ex) ** 2 + ((y + .5 - ecy) / ey) ** 2
    if (q < 1) lift(x, y, (.28 + .55 * (1 - q)) * c.fade, toneOf(.25 + .6 * (1 - q) * c.fade) || FAINT)
  }
  const r = 1 + 6 * s, lights: Pt[] = [[cx - sep / 2, cy], [cx + sep / 2, cy]]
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
      let x = wrapTo(f.x0[i] + driftX * lt + off + p.sway * dsin(TAU * (f.beat[i] * lt / P + f.ph[i])), SX) - MX, y = wrapTo(f.y0[i] + fallY * lt, SY) - MY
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
      const lit = clamp(light[ry * W + rx] + beamAt(rx, ry)), aloft = 1 - smoothstep(10, 40, ry)
      // a flake only ever lifts a cell: over bright snow it melts into it, never a dark ring round it
      if (k === 0) {
        // the far plane: many small dim flakes; up in the dark sky they thin to a haze, in the light they shine
        if (lit < .1 && f.v[i] < .6 * aloft) continue
        lift(rx, ry, .3 + .08 * f.v[i] + .4 * lit, lit > .16 ? VALUE : lit > .06 || aloft < .4 ? IDLE : MID)
      } else {
        // nearer flakes fall as short runs slanted with the wind, as a camera sees falling snow: two cells for the
        // middle plane (one in the dark), three for the near one
        const n = k === 2 ? 3 : lit > .2 ? 2 : 1, sx = p.drift * st.slant * SX / P / fallY, top = k === 2 ? .95 : .7
        for (let j = 0; j < n; j++) {
          const cx = Math.round(x - j * sx), cy = ry - j, v = (top - .12 * j) * (.75 + .25 * lit) + .08 * f.v[i]
          if (!inFrame(cx, cy)) continue
          lift(cx, cy, v, j === 0 ? (lit > .2 || k === 2 ? VALUE : aloft > .6 ? MID : IDLE) : k === 2 ? (j === 1 ? VALUE : IDLE) : lit > .3 ? IDLE : MID)
        }
      }
    }
  }
}

/** Paint loop time lt with the visitor's state `st`. */
export function paintSnow(lt: number, st: SnowState) {
  const base = baseAt(st.lamp)
  fine.set(base.fine); tone.set(base.tone); fineTones.set(base.tones)
  for (const k of Object.keys(big) as (keyof typeof big)[]) big[k].length = 0
  beamAt = () => 0
  tracks(lt)
  const car = carAt(lt)
  if (car.kind === 'side') side(car.front, base.light)
  else if (car.kind === 'front') front(car, lt)
  snow(lt, st, base.light)
  for (const [x, y] of LAMPS) (st.lamp === ON ? big.on : st.lamp === OUT ? big.out : big.dim).push([x, y + Y0])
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

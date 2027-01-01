/**
 * FRAMES · the filling station in the snow (#934): one frame as dot layers. The station's light comes toned per lamp
 * level and headlight key from `./frames-snow-base.ts`; a frame between keys (the headlights swinging, coming on or
 * going out) blends their toned light and turns it into dots again. Then the three planes of falling snow.
 *
 * The snow: each flake falls a whole number of laps of the frame a loop and drifts a whole number of laps across it
 * per step of wind, swaying on its own beat, so the loop wraps seamlessly. A flake shows as much as the air it is in
 * is lit: nearly nothing in the dark, blazing in the lamps' light under the canopy and in the headlights' beams. The
 * far plane is many small dots that fall behind the station and the near trees; the middle plane in front; the near
 * plane short soft runs of three cells slanted with the wind, falling fastest, dim unless they cross the light. A
 * flake only ever lifts a cell, so over lit snow it melts in, and it leaves the red sign's glow alone. A visitor's
 * gusts (`Gust`) push the flakes near the finger along with it and curl them either side of its path, then let them
 * drift on; after 9 s a gust is gone.
 */
import type { Field, GridConfig, Layer } from '../../engine/types'
import { smoothstep } from '../../engine/math'
import { dsin, TAU } from '../../engine/noise/dmath'
import { FULL, H, W, Y0, checkCrop, type Crop } from './frames-skyline'
import { KEYS, MX, MY, P, PLANES, SX, SY, flakes } from './frames-snow'
import { AIR, COLS, ROWS, TONES, TONE_IDX, greyOf, near, redToneOf, stateOf, toDots, toneOf, type State } from './frames-snow-base'

export const GRID: GridConfig = { cols: COLS, rows: ROWS, pitch: 2.25 }
const N = W * H
const fine = new Float32Array(COLS * ROWS), tone = new Uint8Array(COLS * ROWS), fineTones = new Int8Array(COLS * ROWS).fill(-1)
/** This frame's light: white and red toned, the fog's white and red (what lights the snow). */
const lum = new Float32Array(N), red = new Float32Array(N), air = new Float32Array(N), redAir = new Float32Array(N)

/** A push of the visitor's finger: where (scene cells), how far it moved that frame (cells), and when (board time). */
export interface Gust { x: number; y: number; vx: number; vy: number; t: number }
/** What a frame shows besides loop time: the wind, the flakes' slant (the wind it follows), the lamps' level, the headlights' keys, gusts, the wind's offsets per plane. */
export interface SnowState { wind: number; slant: number; lamp: number; heads: readonly number[]; gusts: readonly Gust[]; off: readonly number[]; now: number; still: boolean }

const at = (x: number, y: number) => (y + Y0) * COLS + x
const inFrame = (x: number, y: number) => x >= 0 && x < W && y >= 0 && y < H
function lift(x: number, y: number, v: number) {
  if (!inFrame(x, y)) return
  const i = at(x, y)
  if (v > fine[i] && tone[i] < 5) { fine[i] = v; tone[i] = greyOf(v) }
}

/** The frame's light: one toned state as it is, or a blend of the lamps-only state and its headlight keys. */
function light(lamp: number, heads: readonly number[]) {
  const on = heads.reduce((a, b) => a + b, 0), full = heads.findIndex(w => w >= 1)
  // one state as it stands: no headlights, or one key at full
  if (on <= 0 || (full >= 0 && on <= 1)) {
    const s = on <= 0 ? stateOf(lamp) : stateOf(lamp, full)
    fine.set(s.fine); tone.set(s.tone)
    lum.set(s.lum); red.set(s.red); air.set(s.air); redAir.set(s.redAir)
    return
  }
  const parts: [State, number][] = on < 1 ? [[stateOf(lamp), 1 - on]] : []
  for (let k = 0; k < KEYS; k++) if (heads[k] > 0) parts.push([stateOf(lamp, k), heads[k]])
  lum.fill(0); red.fill(0); air.fill(0); redAir.fill(0)
  for (const [s, w] of parts) for (let i = 0; i < N; i++) { lum[i] += w * s.lum[i]; red[i] += w * s.red[i]; air[i] += w * s.air[i]; redAir[i] += w * s.redAir[i] }
  fine.fill(0); tone.fill(0)
  toDots(lum, red, fine, tone)
}

// ── the snow ──────────────────────────────────────────────────────────────────
const wrapTo = (v: number, n: number) => ((v % n) + n) % n
/** How hard a gust moves each plane: the near flakes, nearer the camera, move most. */
const GAIN = [.6, 1, 1.35], REACH = 13
function snow(lt: number, st: SnowState) {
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
      if (!inFrame(rx, ry)) continue
      const c = ry * W + rx
      if (p.behind && near[c]) continue
      // the air the flake is in: white light lifts it, inside the red sign's glow it is lost in the red
      const lit = toneOf(air[c] * AIR * (k + 1) * .6)
      if (redToneOf(redAir[c] * AIR) > lit + .1) continue
      if (k === 0) {
        // the far plane: in the dark only a rare faint flake; in the light it shines
        if (lit < .08) { if (f.v[i] > .93) lift(rx, ry, .2); continue }
        lift(rx, ry, .25 + .7 * lit)
      } else {
        // nearer flakes fall as short runs slanted with the wind, as a camera sees falling snow: one or two cells for
        // the middle plane, three soft ones for the near plane
        const n = k === 2 ? 3 : lit > .2 ? 2 : 1, sx = p.drift * st.slant * SX / P / fallY
        for (let j = 0; j < n; j++) {
          const cx = Math.round(x - j * sx), cy = ry - j
          if (!inFrame(cx, cy)) continue
          const l2 = j ? toneOf(air[cy * W + cx] * AIR * (k + 1) * .6) : lit
          lift(cx, cy, (k === 2 ? .2 + .78 * l2 : .18 + .8 * l2) * (1 - .14 * j) + .05 * f.v[i])
        }
      }
    }
  }
}

/** Paint loop time lt with the visitor's state `st`. */
export function paintSnow(lt: number, st: SnowState) {
  light(st.lamp, st.heads)
  snow(lt, st)
  for (let i = 0; i < fine.length; i++) fineTones[i] = TONE_IDX[tone[i]]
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
  return (): Layer[] => {
    if (!full) {
      for (let y = Y0; y < ROWS; y++) {
        const s = y * COLS + x0, d = y * cols
        cFine.set(fine.subarray(s, s + cols), d)
        cFineTones.set(fineTones.subarray(s, s + cols), d)
      }
    }
    return [{ field: fineField, toneOf: fineToneOf }]
  }
}
const views = new Map<string, () => Layer[]>()
/** The painted frame as layers for `crop`. */
export function snowLayers(crop: Crop = FULL): Layer[] {
  const key = `${crop.x0}:${crop.cols}`
  let v = views.get(key)
  if (!v) views.set(key, (v = view(crop)))
  return v()
}
/** This frame's cells and their tone codes (rows below the title row start at Y0), for the checks. */
export const snowCells = { fine, tone }

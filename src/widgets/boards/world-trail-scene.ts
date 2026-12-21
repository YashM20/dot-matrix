/**
 * The mountain trail card's terrain as lattice sites (#465). The camera never moves, so everything about a site that
 * the light doesn't change is worked out once: the ground point it shows, its normal, ridge or gully, snow and how far
 * the foreground fog darkens it. Each frame then lights the sites under the sun: the normal against the sun, cast
 * shadows (cached per step of the sun), drifting cloud shadows. Lit rock comes up to full size, the shadow side drops
 * near dark; rock keeps to the two lower tones, so the snow cap (white, its shadow side a step down) always stands
 * two steps above it.
 */
import type { Field, Layer, Tone } from '../../engine/types'
import { latticeGrid } from '../../engine/sampler/gridSampler'
import { drain, fineAt, fitView, heightAt, normalAt, peakBaking, projecting, reliefAt, shadowAt, type Peak, type Projected, type View } from './world-trail-terrain'

/** Terrain lattice: sites LAT cells apart, ROWS rows from card row TOP down, across the whole card. */
export const LAT = 2, TOP = 16, ROWS = 42
const SUB = latticeGrid({ cols: 144, rows: 144 }, LAT, [0, TOP])
export const COLS = SUB.cols
/**
 * The camera: north-north-east of the summit (the Yoshida side faces it), low and far, with a long lens, so the two
 * flanks match in the silhouette and the top stays narrow; heights × 1.7 give the cone its steep, concave flanks.
 */
const HOME: View = { az: .2, tilt: .08, cols: COLS, rows: ROWS, cx: 0, cy: 0, scale: 1, exag: 1.7, dist: 200 }
const ZOOM = 1.6, HEAD = 9
/** Snow lies above about 2,850 m, lower in the gullies and higher on the ridges, with a ragged edge. */
const SNOW = 2950

export interface Scene {
  peak: Peak
  pr: Projected
  /** Ground sites (index into the COLS × ROWS screen) and, per ground site: normal, relief, snow, fog, grid point. */
  sites: Int32Array
  nx: Float32Array; ny: Float32Array; nz: Float32Array
  relief: Float32Array; snow: Uint8Array; fog: Float32Array
  gx: Float32Array; gy: Float32Array
}

/** A hash in [0, 1) per integer pair. */
const hash = (i: number, j: number) => { let h = (i * 374761393 + j * 668265263) | 0; h = Math.imul(h ^ (h >>> 13), 1274126177); return ((h ^ (h >>> 16)) >>> 0) / 4294967296 }
/** Smooth value noise, about one bump a unit. */
function noise(x: number, y: number): number {
  const i = Math.floor(x), j = Math.floor(y), fx = x - i, fy = y - j, sx = fx * fx * (3 - 2 * fx), sy = fy * fy * (3 - 2 * fy)
  const a = hash(i, j), b = hash(i + 1, j), c = hash(i, j + 1), d = hash(i + 1, j + 1)
  return (a + (b - a) * sx) * (1 - sy) + (c + (d - c) * sx) * sy
}

let scene: Scene | null = null, baking: Generator<void, Scene> | null = null
/**
 * One slice of the card's scene bake (#794), true while slices remain: the card's warm-up (`prepare`) runs these in
 * small tasks. Built in one go, the peak's relief, the projection and the sites were the /world/ page's longest task.
 */
export function sceneStep(): boolean {
  if (scene) return false
  const r = (baking ??= sceneBaking(HOME, ZOOM, HEAD)).next()
  if (!r.done) return true
  scene = r.value; baking = null
  return false
}
/** The card's scene; a draw that comes before the warm-up ends finishes the bake at once, so it draws the same. */
export const sceneOf = (): Scene => { while (sceneStep()); return scene! }
export const sceneBuilt = () => scene !== null
/** The scene through camera `home`, zoomed so the summit sits `head` sites down (`sceneOf` is the card's). */
export const buildScene = (home: View, zoom: number, head: number): Scene => drain(sceneBaking(home, zoom, head))
function* sceneBaking(home: View, zoom: number, head: number, sites = 600): Generator<void, Scene> {
  const peak = yield* peakBaking('fuji'), view = fitView(peak, home, 0, head, zoom)
  yield
  const pr = yield* projecting(peak, view), list: number[] = []
  for (let k = 0; k < COLS * ROWS; k++) if (pr.gx[k] === pr.gx[k]) list.push(k)
  const n = list.length, s: Scene = {
    peak, pr, sites: Int32Array.from(list),
    nx: new Float32Array(n), ny: new Float32Array(n), nz: new Float32Array(n), relief: new Float32Array(n), snow: new Uint8Array(n), fog: new Float32Array(n),
    gx: new Float32Array(n), gy: new Float32Array(n),
  }
  for (let i = 0; i < n; i++) {
    const k = list[i], x = pr.gx[k], y = pr.gy[k], [a, b, c] = normalAt(peak, x, y, home.exag), r = reliefAt(peak, x, y), row = Math.floor(k / COLS)
    s.nx[i] = a; s.ny[i] = b; s.nz[i] = c; s.relief[i] = Math.max(-1, Math.min(1, .5 * r + .8 * fineAt(peak, x, y))); s.gx[i] = x; s.gy[i] = y
    s.snow[i] = heightAt(peak, x, y) > SNOW + 520 * r + 160 * (noise(x / 2.2, y / 2.2) - .5) ? 1 : 0
    // the foreground falls off into the dark: the lower third of the map fades toward its bottom edge
    const u = Math.max(0, (row - ROWS * .68) / (ROWS * .32))
    s.fog[i] = 1 - .85 * u * u * (3 - 2 * u)
    if (i % sites === sites - 1) yield
  }
  return s
}
/** Per screen column, the first row with ground (ROWS where there is none): the mountain's silhouette. */
export function silhouette(s: Scene): Int16Array {
  const out = new Int16Array(COLS).fill(ROWS)
  for (const k of s.sites) { const c = k % COLS, r = Math.floor(k / COLS); if (r < out[c]) out[c] = r }
  return out
}

/** The sun for a phase of its 30 s crossing: from the viewer's left round behind the viewer to the right, low. */
export function sunAt(phase: number): { dir: [number, number, number]; bright: number } {
  const az = HOME.az + 1.2 - 2.4 * phase, el = .4 + .25 * Math.sin(Math.PI * phase)
  return { dir: [Math.sin(az) * Math.cos(el), Math.cos(az) * Math.cos(el), Math.sin(el)], bright: .78 + .22 * Math.sin(Math.PI * phase) }
}

// cast shadows per step of the sun (90 steps a crossing), a few kept
const SUN_STEPS = 90
const shadows = new Map<number, Float32Array>()
function shadowsAt(s: Scene, step: number): Float32Array {
  let out = shadows.get(step)
  if (out) return out
  const dir = sunAt(step / SUN_STEPS).dir
  out = new Float32Array(s.sites.length)
  // a slope turned away from the sun is dark anyway: no march for it
  for (let i = 0; i < out.length; i++) if (s.nx[i] * dir[0] + s.ny[i] * dir[1] + s.nz[i] * dir[2] > 0) out[i] = shadowAt(s.peak, s.gx[i], s.gy[i], dir, HOME.exag)
  if (shadows.size > 4) shadows.delete(shadows.keys().next().value!)
  shadows.set(step, out)
  return out
}

const TONES: Tone[] = ['faint', 'mid', 'idle', 'value']
/**
 * The lit terrain at sun phase `phase` and clouds at `t` seconds, as one multi-tone lattice layer. Sites where `skip`
 * says so stay empty (the trail and the hiker sit there).
 */
export function terrainLayer(s: Scene, phase: number, t: number, skip: Uint8Array): Layer {
  const { dir, bright } = sunAt(phase), sh = shadowsAt(s, Math.round(phase * SUN_STEPS))
  // one value and tone per site of the whole lattice (the sampler reads `cells` straight), only the map's rows lit
  const val = new Float32Array(COLS * SUB.rows), tone = new Int8Array(COLS * SUB.rows).fill(-1)
  // cloud shadows: soft blobs drifting east-south-east, about a third of the ground under one at a time
  const ox = t * .45, oy = t * .12
  for (let i = 0; i < s.sites.length; i++) {
    const k = s.sites[i]
    if (skip[k]) continue
    const lam = Math.max(0, s.nx[i] * dir[0] + s.ny[i] * dir[1] + s.nz[i] * dir[2])
    const c = noise((s.gx[i] + ox) / 11, (s.gy[i] + oy) / 11), cloud = c < .58 ? 0 : Math.min(1, (c - .58) / .12)
    const light = lam * (1 - .92 * sh[i]) * (1 - .6 * cloud) * bright, r = s.relief[i]
    if (s.snow[i]) {
      // the cap: white where the sun reaches it, a step down where it doesn't, never small, so its edge stays crisp;
      // ridges catch the light and gullies sit lower, so the streaks show
      const v = Math.max(.6, Math.min(1, .62 + .4 * light + .3 * r))
      val[k] = v; tone[k] = lam > .06 && sh[i] < .5 ? 3 : 2
      continue
    }
    // rock stays two tone steps under the cap at any sun: mid where lit, faint in shadow, the light in its size
    const v = Math.max(0, Math.min(1, (.04 + 1.2 * light ** 1.15 + .55 * r * (.3 + light)) * s.fog[i]))
    // below a fifth the dot would be a speck: the shadow side and the fogged foreground go dark instead
    if (v < .2) continue
    val[k] = v; tone[k] = v >= .36 ? 1 : 0
  }
  const at = (u: number, v: number) => { const c = Math.round(u * (COLS - 1)), r = Math.round(v * (SUB.rows - 1)); return c >= 0 && r >= 0 && c < COLS && r < SUB.rows ? r * COLS + c : -1 }
  const field: Field = (u, v) => { const k = at(u, v); return k < 0 ? 0 : val[k] }
  field.cells = { data: val, cols: COLS, rows: SUB.rows }
  field.bounds = [0, 0, COLS - 1, ROWS - 1]
  return { field, lattice: LAT, origin: [0, TOP], toneOf: (_, u, v) => { const k = at(u, v); return k < 0 || tone[k] < 0 ? undefined : TONES[tone[k]] } }
}

/**
 * The black hole's gas, as a texture in log-polar disc coordinates: rows ln r from ln 2 to ln 18, columns the azimuth,
 * periodic. Log-polar is conformal, so noise that is round in (ln r, θ) is round on the disc with its size ∝ r. Four
 * channels: 0 threads (long fine streaks, stretched along the orbit, braided by a slow warp), 1 clouds (round, torn),
 * 2 dust (broad lanes), 3 sparks (small hot knots). Ridged noise after Musgrave's ridged multifractal (Texturing and
 * Modeling, 1994); our own value noise, periodic in θ.
 *
 * Two copies of one recipe: the GPU builds the full texture once in a fragment pass (`DISC_BUILD_FS`, 2048 × 320 RGBA8,
 * mip-mapped, a few ms), and the CPU builds a small table for the card pitch (`buildDisc`, 512 × 64, its finest octaves
 * left out because the card dot could not show them). Scripts that draw the GPU's density on the CPU ask for the full
 * table (`buildDisc(Infinity, 'full')`).
 */
import { dlog } from '../noise/dmath'

/** The texture's rows span ln r from LR0 to LR1. */
export const LR0 = Math.log(2), LR1 = Math.log(18)
export interface DiscLevel { rows: number; cols: number; /** octaves dropped from every channel */ drop: number; /** the warp is worked out every `warp` columns and interpolated */ warp: number }
export const DISC_LEVELS = { full: { rows: 320, cols: 2048, drop: 0, warp: 1 }, cpu: { rows: 128, cols: 512, drop: 1, warp: 4 } } as const satisfies Record<string, DiscLevel>
export type DiscLevelName = keyof typeof DISC_LEVELS

function h2(x: number, y: number, s: number): number {
  let n = (Math.imul(x, 374761393) + Math.imul(y, 668265263) + Math.imul(s, 1442695041)) | 0
  n = Math.imul(n ^ (n >>> 13), 1274126177)
  return ((n ^ (n >>> 16)) >>> 0) / 4294967296
}
const fade = (t: number) => t * t * t * (t * (t * 6 - 15) + 10)
/** Value noise in [-1, 1], periodic in x with integer period px. */
function vn(x: number, y: number, px: number, s: number): number {
  const xi = Math.floor(x), yi = Math.floor(y), fx = fade(x - xi), fy = fade(y - yi)
  const x0 = xi - px * Math.floor(xi / px), x1 = x0 + 1 === px ? 0 : x0 + 1
  const a = h2(x0, yi, s), b = h2(x1, yi, s), c = h2(x0, yi + 1, s), d = h2(x1, yi + 1, s)
  return 2 * (a + (b - a) * fx + (c - a) * fy + (a - b - c + d) * fx * fy) - 1
}
/** fbm over x in turns (px cells a turn at the base octave); lacunarity 2 keeps the period. */
function fbm(x: number, y: number, px: number, oct: number, s: number, gain: number): number {
  let a = 0, amp = 1, norm = 0
  for (let o = 0; o < oct; o++) { a += amp * vn(x * px, y, px, s + o * 31); norm += amp; amp *= gain; px *= 2; y *= 2 }
  return a / norm
}
function ridged(x: number, y: number, px: number, oct: number, s: number): number {
  let a = 0, amp = 1, norm = 0, prev = 1
  for (let o = 0; o < oct; o++) {
    const n = 1 - Math.abs(vn(x * px, y, px, s + o * 37)), r = n * n * prev
    a += amp * r; norm += amp; prev = Math.min(1, r * 1.6); amp *= .55; px *= 2; y *= 2
  }
  return a / norm
}
const at = (n: number, drop: number) => Math.max(1, n - drop)

/** The four channels at (θ in turns, lr = ln r), with `drop` octaves left out (the GLSL builder is the same with 0). */
/** The slow warp that braids the threads: [wx, wy] at (θ in turns, lr). */
export const warpAt = (th: number, lr: number): [number, number] => {
  const Y = lr / (2 * Math.PI)
  return [fbm(th, Y * 6, 6, 3, 11, .5) * .035, fbm(th + .37, Y * 6 + 3.1, 6, 3, 17, .5) * .05]
}
export function discAt(th: number, lr: number, drop: number, wx: number, wy: number, out: Float32Array, o: number): void {
  const Y = lr / (2 * Math.PI)
  const thr = ridged(th + wx, (lr + wy) * 24, 6, at(4, drop), 23), thr2 = drop >= 3 ? .3 : ridged(th + wx * 1.7 + .5, (lr + wy * .6) * 58, 12, at(3, drop), 29)
  out[o] = .62 * thr + .38 * thr2
  out[o + 1] = .5 + .5 * fbm(th + wx * 2, (Y + wy * .3) * 24, 24, at(5, drop), 41, .5)
  // the dust sits 0.7 rad (0.111408 of a turn) ahead of the rest, so a read at one place gives all four channels
  out[o + 2] = .5 + .5 * fbm(th + wx * 1.3 + .321408, (lr + wy * 1.4) * 9, 7, at(4, drop), 53, .55)
  out[o + 3] = Math.max(0, ridged(th + wx, (Y + wy * .3) * 90, 90, at(2, drop), 61) - .55) / .45
}

let level: DiscLevel = DISC_LEVELS.cpu, table = new Float32Array(0), rowsBuilt = 0
/** Build up to `rows` more rows of the table (all of them by default); true when it is complete. */
export function buildDisc(rows = Infinity, name: DiscLevelName = 'cpu'): boolean {
  const want = DISC_LEVELS[name]
  if (want !== level || table.length === 0) { level = want; table = new Float32Array(want.rows * want.cols * 4); rowsBuilt = 0 }
  const end = Math.min(level.rows, rowsBuilt + rows)
  for (; rowsBuilt < end; rowsBuilt++) {
    const lr = LR0 + (LR1 - LR0) * rowsBuilt / (level.rows - 1), C = level.cols, W = level.warp
    let wa = warpAt(0, lr), wb = wa
    for (let j = 0; j < C; j++) {
      if (j % W === 0) { wa = j === 0 ? warpAt(0, lr) : wb; wb = W === 1 ? wa : warpAt((j + W) / C, lr) }
      const f = W === 1 ? 0 : (j % W) / W
      discAt(j / C, lr, level.drop, wa[0] + (wb[0] - wa[0]) * f, wa[1] + (wb[1] - wa[1]) * f, table, (rowsBuilt * C + j) * 4)
    }
  }
  return rowsBuilt >= level.rows
}
export const discReady = () => table.length > 0 && rowsBuilt >= level.rows

/** The table's row coordinate for radius r (what `discU` works out first; the CPU card keeps it per cell). */
export function discRow(r: number): number {
  if (!discReady()) buildDisc(Infinity, level === DISC_LEVELS.full ? 'full' : 'cpu')
  return (dlog(Math.max(2, Math.min(18, r))) - LR0) / (LR1 - LR0) * (level.rows - 1)
}
const TAU = 2 * Math.PI
/** All four channels at row coordinate `fi` (`discRow`), azimuth a, into `out`: each the value `discU` gives. */
export function discAll(fi: number, a: number, out: Float64Array, o = 0): void {
  const T = table, R = level.rows, C = level.cols
  const i = fi < 0 ? 0 : fi > R - 2 ? R - 2 : Math.floor(fi), ai = fi - i
  let fj = a * (C / TAU)
  fj -= Math.floor(fj / C) * C
  const j = Math.floor(fj), j0 = j >= C ? 0 : j, j1 = j0 + 1 >= C ? 0 : j0 + 1, aj = fj - j
  const w11 = aj * ai, w10 = ai - w11, w01 = aj - w11, w00 = 1 - ai - w01
  const k00 = (i * C + j0) << 2, k01 = (i * C + j1) << 2, k10 = k00 + (C << 2), k11 = k01 + (C << 2)
  out[o] = T[k00] * w00 + T[k01] * w01 + T[k10] * w10 + T[k11] * w11
  out[o + 1] = T[k00 + 1] * w00 + T[k01 + 1] * w01 + T[k10 + 1] * w10 + T[k11 + 1] * w11
  out[o + 2] = T[k00 + 2] * w00 + T[k01 + 2] * w01 + T[k10 + 2] * w10 + T[k11 + 2] * w11
  out[o + 3] = T[k00 + 3] * w00 + T[k01 + 3] * w01 + T[k10 + 3] * w10 + T[k11 + 3] * w11
}
const one = new Float64Array(4)
/** Channel c of the gas at radius r, azimuth a (radians), bilinear, periodic in a; builds the table if it isn't. */
export function discU(r: number, a: number, c: number): number {
  discAll(discRow(r), a, one)
  return one[c < .5 ? 0 : c < 1.5 ? 1 : c < 2.5 ? 2 : 3]
}

const F = DISC_LEVELS.full, g = (x: number) => x.toFixed(17)
/** GLSL noise shared by the builder: the JS above, line for line (uint arithmetic wraps like Math.imul). */
const NOISE_GLSL = `float d_h(int x, int y, int s) {
  uint n = uint(x) * 374761393u + uint(y) * 668265263u + uint(s) * 1442695041u;
  n = (n ^ (n >> 13u)) * 1274126177u;
  return float(n ^ (n >> 16u)) / 4294967296.0;
}
float d_fade(float t) { return t * t * t * (t * (t * 6.0 - 15.0) + 10.0); }
float d_vn(float x, float y, int px, int s) {
  float xf = floor(x), yf = floor(y), fx = d_fade(x - xf), fy = d_fade(y - yf);
  int xi = int(xf), yi = int(yf), x0 = xi - px * int(floor(float(xi) / float(px))), x1 = x0 + 1 == px ? 0 : x0 + 1;
  float a = d_h(x0, yi, s), b = d_h(x1, yi, s), c = d_h(x0, yi + 1, s), d = d_h(x1, yi + 1, s);
  return 2.0 * (a + (b - a) * fx + (c - a) * fy + (a - b - c + d) * fx * fy) - 1.0;
}
float d_fbm(float x, float y, int px, int oct, int s, float gain) {
  float a = 0.0, amp = 1.0, norm = 0.0;
  for (int o = 0; o < 8; ++o) { if (o >= oct) break; a += amp * d_vn(x * float(px), y, px, s + o * 31); norm += amp; amp *= gain; px *= 2; y *= 2.0; }
  return a / norm;
}
float d_ridged(float x, float y, int px, int oct, int s) {
  float a = 0.0, amp = 1.0, norm = 0.0, prev = 1.0;
  for (int o = 0; o < 8; ++o) {
    if (o >= oct) break;
    float n = 1.0 - abs(d_vn(x * float(px), y, px, s + o * 37)), r = n * n * prev;
    a += amp * r; norm += amp; prev = min(1.0, r * 1.6); amp *= 0.55; px *= 2; y *= 2.0;
  }
  return a / norm;
}`

/**
 * The GPU's builder: one fragment per texel of the full level (texel (j, i) holds θ = j / cols turns, lr of row i),
 * the channels of `discAt` with nothing dropped. Run once into an RGBA8 target (`PACK_TEXTURES`, ../renderer/webgl/packTex.ts).
 */
export const DISC_BUILD_FS = `#version 300 es
precision highp float;
precision highp int;
out vec4 o;
${NOISE_GLSL}
void main() {
  float th = floor(gl_FragCoord.x) / ${F.cols}.0, lr = ${g(LR0)} + ${g(LR1 - LR0)} * floor(gl_FragCoord.y) / ${F.rows - 1}.0;
  float Y = lr / 6.283185307179586;
  float wx = d_fbm(th, Y * 6.0, 6, 3, 11, 0.5) * 0.035, wy = d_fbm(th + 0.37, Y * 6.0 + 3.1, 6, 3, 17, 0.5) * 0.05;
  float thr = d_ridged(th + wx, (lr + wy) * 24.0, 6, 4, 23), thr2 = d_ridged(th + wx * 1.7 + 0.5, (lr + wy * 0.6) * 58.0, 12, 3, 29);
  o = clamp(vec4(0.62 * thr + 0.38 * thr2,
    0.5 + 0.5 * d_fbm(th + wx * 2.0, (Y + wy * 0.3) * 24.0, 24, 5, 41, 0.5),
    0.5 + 0.5 * d_fbm(th + wx * 1.3 + 0.321408, (lr + wy * 1.4) * 9.0, 7, 4, 53, 0.55),
    max(0.0, d_ridged(th + wx, (Y + wy * 0.3) * 90.0, 90, 2, 61) - 0.55) / 0.45), 0.0, 1.0);
}
`

/**
 * GLSL ES 3.0 prelude: `ir_disc(r, a, c)` reads the texture (`uDisc`) like `discU` reads the table, trilinear. The
 * level comes from the dot's own footprint (the eval pass is one fragment a dot, and the fetch sits in uniform control
 * flow: IR lets are hoisted), with the azimuth's wrap taken out and a jump between crossings capped at 8 texels.
 */
export const DISC_GLSL = [
  'uniform highp sampler2D uDisc;',
  'float ir_disc(float r, float a, float c) {',
  `  float lr = log(clamp(r, 2.0, 18.0));`,
  `  vec2 uv = vec2(a * 0.15915494309189535 + ${g(.5 / F.cols)}, ((lr - ${g(LR0)}) * ${g((F.rows - 1) / (LR1 - LR0))} + 0.5) / ${F.rows}.0);`,
  '  vec2 dx = dFdx(uv), dy = dFdy(uv);',
  '  dx.x -= floor(dx.x + 0.5); dy.x -= floor(dy.x + 0.5);',
  `  vec2 cap = vec2(${g(8 / F.cols)}, ${g(8 / F.rows)});`,
  '  vec4 v = textureGrad(uDisc, uv, clamp(dx, -cap, cap), clamp(dy, -cap, cap));',
  '  return c < 0.5 ? v.r : c < 1.5 ? v.g : c < 2.5 ? v.b : v.a;',
  '}',
].join('\n')

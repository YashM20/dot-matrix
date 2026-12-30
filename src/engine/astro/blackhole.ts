/**
 * Light around a Schwarzschild black hole, in units of its Schwarzschild radius (rs = 2GM/c² = 1).
 *
 * A ray from a far observer with impact parameter b moves in a plane. With u = 1/r and ψ the angle it has swept
 * since it left the observer, its orbit obeys Binet's equation u'' + u = 1.5·u² (u(0) = 0, u'(0) = 1/b), and
 * (u')² = 1/b² − u² + u³. Rays with b below B_CRIT = 3√3/2 fall in: that disc is the hole's shadow seen from far
 * away. Rays above it reach a nearest point u_p (the middle root of u³ − u² + 1/b² = 0) after sweeping ψ_p, and
 * leave bent by 2ψ_p − π, which tends to the weak-field 2/b far out.
 *
 * Three ways in:
 *  - `rayU(b, psi)`: the orbit integrated (RK4, the reference and the GPU's own method),
 *  - `lensU(b, psi)`: the same from a table built once (the CPU's fast path, bilinear in a stretched b),
 *  - `deflection(b)`: the exact bending, ψ_p by quadrature after a change of variable that removes the end point's
 *    square-root singularity (the GPU runs the same sum).
 * The method follows J.-P. Luminet, "Image of a spherical black hole with thin accretion disk", A&A 75 (1979).
 */

/** Critical impact parameter (photon sphere at r = 1.5, shadow radius seen from far away). */
export const B_CRIT = 1.5 * Math.sqrt(3)
/** Innermost stable circular orbit (the disc's inner edge). */
export const R_ISCO = 3

/** u of the ray with impact parameter b after sweeping psi, integrated with `steps` RK4 steps (0 out again, 1 fallen in). */
export function rayU(b: number, psi: number, steps = Math.max(8, Math.ceil(psi / .1))): number {
  if (psi <= 0) return 0
  const h = psi / steps
  let u = 0, w = 1 / Math.max(b, 1e-6)
  for (let i = 0; i < steps; i++) {
    const k1u = w, k1w = -u + 1.5 * u * u
    const u2 = u + .5 * h * k1u, k2u = w + .5 * h * k1w, k2w = -u2 + 1.5 * u2 * u2
    const u3 = u + .5 * h * k2u, k3u = w + .5 * h * k2w, k3w = -u3 + 1.5 * u3 * u3
    const u4 = u + h * k3u, k4u = w + h * k3w, k4w = -u4 + 1.5 * u4 * u4
    u += h / 6 * (k1u + 2 * k2u + 2 * k3u + k4u)
    w += h / 6 * (k1w + 2 * k2w + 2 * k3w + k4w)
    if (u >= 1) return 1
    if (u < 0) return 0
  }
  return u
}

/** The nearest approach u_p of a ray with b > B_CRIT (the middle root of u³ − u² + 1/b² = 0), else 1 (it falls in). */
export function periapsisU(b: number): number {
  if (b <= B_CRIT) return 1
  return 1 / 3 + 2 / 3 * Math.cos(Math.acos(Math.max(-1, Math.min(1, 1 - 13.5 / (b * b)))) / 3 - 2 * Math.PI / 3)
}

/** Gauss–Legendre nodes and weights on [0, 1] (12 points). */
const GL_X = [0.009219682876640378, 0.0479413718147626, 0.1150486629028477, 0.2063410228566913, 0.3160842505009099, 0.4373832957442655, 0.5626167042557344, 0.6839157494990901, 0.7936589771433087, 0.8849513370971523, 0.9520586281852375, 0.9907803171233596]
const GL_W = [0.02358766819325423, 0.05346966299765909, 0.08003916427167317, 0.1015837133615329, 0.1167462682691773, 0.1245735229067014, 0.1245735229067014, 0.1167462682691773, 0.1015837133615329, 0.08003916427167317, 0.05346966299765909, 0.02358766819325423]
export const GAUSS = { x: GL_X, w: GL_W }

/**
 * Total bending of a ray that escapes (b > B_CRIT), in radians; -1 for a ray that falls in. ψ_p = ∫₀^u_p du/√f(u) with
 * f = (u − u₁)(u − u_p)(u − u₃); u = u_p(1 − s²) turns it into 2√u_p ∫₀¹ ds / √((u − u₁)(u₃ − u)), smooth on [0, 1].
 */
export function deflection(b: number): number {
  if (b <= B_CRIT) return -1
  const up = periapsisU(b), a = Math.acos(Math.max(-1, Math.min(1, 1 - 13.5 / (b * b)))) / 3
  const u3 = 1 / 3 + 2 / 3 * Math.cos(a), u1 = 1 / 3 + 2 / 3 * Math.cos(a - 4 * Math.PI / 3)
  let sum = 0
  for (let i = 0; i < GL_X.length; i++) {
    const s = GL_X[i], u = up * (1 - s * s)
    sum += GL_W[i] / Math.sqrt((u - u1) * (u3 - u))
  }
  return 2 * (2 * Math.sqrt(up) * sum) - Math.PI
}

// ── the table ────────────────────────────────────────────────────────────────
/**
 * b is stretched around B_CRIT so the photon ring gets samples: x = sign(d)·ln(1 + |d|/EPS), d = b − B_CRIT. Rows
 * 0…NI−1 cover b in [0, B_CRIT) and rows NI… cover [B_CRIT, B_MAX], with a row on B_CRIT itself, so no cell mixes a ray
 * that falls in with one that escapes.
 */
const EPS = .01, B_MAX = 24, NEAR = .6, NI = 64, NO = 112, NB = NI + NO, NP = 161, PSI_MAX = 2 * Math.PI
const xOf = (b: number) => { const d = b - B_CRIT; return Math.sign(d) * Math.log(1 + Math.abs(d) / EPS) }
const X0 = xOf(0), X1 = xOf(B_MAX)
const bOf = (x: number) => B_CRIT + Math.sign(x) * EPS * (Math.exp(Math.abs(x)) - 1)
/** Fractional row of b. */
const rowOf = (x: number) => (x < 0 ? (x - X0) / -X0 * NI : NI + x / X1 * (NO - 1))
const xAt = (i: number) => (i < NI ? X0 - X0 * i / NI : X1 * (i - NI) / (NO - 1))
let table: Float32Array | null = null

/** Rows of the table built so far (it builds in slices: `buildLens(rows)` returns true when done). */
let built = 0
/** Build up to `rows` more rows of the u(b, ψ) table (one integration each, fine RK4 steps). True once complete. */
export function buildLens(rows = NB): boolean {
  if (!table) table = new Float32Array(NB * NP)
  const end = Math.min(NB, built + rows), sub = 6, h = PSI_MAX / (NP - 1) / sub
  for (; built < end; built++) {
    const b = Math.max(bOf(xAt(built)), 1e-3), row = built * NP
    let u = 0, w = 1 / b, gone = 0
    table[row] = 0
    for (let j = 1; j < NP; j++) {
      for (let k = 0; k < sub && !gone; k++) {
        const k1u = w, k1w = -u + 1.5 * u * u
        const u2 = u + .5 * h * k1u, k2u = w + .5 * h * k1w, k2w = -u2 + 1.5 * u2 * u2
        const u3 = u + .5 * h * k2u, k3u = w + .5 * h * k2w, k3w = -u3 + 1.5 * u3 * u3
        const u4 = u + h * k3u, k4u = w + h * k3w, k4w = -u4 + 1.5 * u4 * u4
        u += h / 6 * (k1u + 2 * k2u + 2 * k3u + k4u)
        w += h / 6 * (k1w + 2 * k2w + 2 * k3w + k4w)
        if (u >= 1) { u = 1; gone = 1 } else if (u < 0) { u = 0; gone = 1 }
      }
      // u·b, not u: near the axis u climbs like sin ψ / b, which a ψ step cannot follow
      table[row + j] = u * b
    }
  }
  return built >= NB
}
export const lensReady = () => built >= NB

/** u after sweeping psi for impact parameter b, from the table (builds it on first use). Same meaning as `rayU`. */
export function lensU(b: number, psi: number): number {
  if (built < NB) buildLens()
  if (!(psi > 0)) return 0
  // near the axis a ray falls in within a ψ step or two, so the table's first columns can't follow it: integrate
  if (b >= B_MAX || b < NEAR) return rayU(b, psi)
  const fx = rowOf(xOf(b)), fy = Math.min(psi, PSI_MAX) / PSI_MAX * (NP - 1)
  const i = fx < NI ? Math.min(NI - 1, Math.floor(fx)) : Math.min(NB - 2, Math.floor(fx)), j = Math.min(NP - 2, Math.floor(fy)), a = fx - i, c = fy - j
  const t = table!, r0 = i * NP + j, r1 = r0 + NP
  return ((t[r0] + (t[r0 + 1] - t[r0]) * c) * (1 - a) + (t[r1] + (t[r1 + 1] - t[r1]) * c) * a) / b
}

/** `deflection` from a table in a stretched b (the CPU's fast path; same meaning, within 1e-4 rad of it). */
const BN = 1024, BX0 = xOf(B_CRIT + 1e-4)
let bends: Float64Array | null = null
export function bendU(b: number): number {
  if (b <= B_CRIT) return -1
  if (b >= B_MAX) return deflection(b)
  if (!bends) { bends = new Float64Array(BN); for (let i = 0; i < BN; i++) bends[i] = deflection(bOf(BX0 + (X1 - BX0) * i / (BN - 1))) }
  const f = (xOf(b) - BX0) / (X1 - BX0) * (BN - 1)
  if (f < 0) return deflection(b)
  const i = Math.min(BN - 2, Math.floor(f)), a = f - i
  return bends[i] + (bends[i + 1] - bends[i]) * a
}

/** GLSL ES 3.0 prelude: `ir_lens(b, psi)` (RK4 like `rayU`, 0.1 rad steps) and `ir_bend(b)` (like `deflection`). */
export const LENS_GLSL = [
  '// dot black-hole pack (src/engine/astro/blackhole.ts), rs = 1',
  'float ir_lens(float b, float psi) {',
  '  if (psi <= 0.0) return 0.0;',
  '  int n = clamp(int(ceil(psi / 0.1)), 8, 80);',
  '  float h = psi / float(n), u = 0.0, w = 1.0 / max(b, 1e-6);',
  '  for (int i = 0; i < 80; ++i) {',
  '    if (i >= n) break;',
  '    float k1u = w, k1w = -u + 1.5 * u * u;',
  '    float u2 = u + 0.5 * h * k1u, k2u = w + 0.5 * h * k1w, k2w = -u2 + 1.5 * u2 * u2;',
  '    float u3 = u + 0.5 * h * k2u, k3u = w + 0.5 * h * k2w, k3w = -u3 + 1.5 * u3 * u3;',
  '    float u4 = u + h * k3u, k4u = w + h * k3w, k4w = -u4 + 1.5 * u4 * u4;',
  '    u += h / 6.0 * (k1u + 2.0 * k2u + 2.0 * k3u + k4u);',
  '    w += h / 6.0 * (k1w + 2.0 * k2w + 2.0 * k3w + k4w);',
  '    if (u >= 1.0) return 1.0;',
  '    if (u < 0.0) return 0.0;',
  '  }',
  '  return u;',
  '}',
  `const float IR_GLX[12] = float[12](${GL_X.join(', ')});`,
  `const float IR_GLW[12] = float[12](${GL_W.join(', ')});`,
  'float ir_bend(float b) {',
  `  if (b <= ${B_CRIT}) return -1.0;`,
  '  float a = acos(clamp(1.0 - 13.5 / (b * b), -1.0, 1.0)) / 3.0;',
  '  float up = 1.0 / 3.0 + 2.0 / 3.0 * cos(a - 2.0 * 3.141592653589793 / 3.0);',
  '  float u3 = 1.0 / 3.0 + 2.0 / 3.0 * cos(a), u1 = 1.0 / 3.0 + 2.0 / 3.0 * cos(a - 4.0 * 3.141592653589793 / 3.0);',
  '  float s = 0.0;',
  '  for (int i = 0; i < 12; ++i) { float x = IR_GLX[i], u = up * (1.0 - x * x); s += IR_GLW[i] / sqrt(max((u - u1) * (u3 - u), 1e-12)); }',
  '  return 4.0 * sqrt(up) * s - 3.141592653589793;',
  '}',
].join('\n')

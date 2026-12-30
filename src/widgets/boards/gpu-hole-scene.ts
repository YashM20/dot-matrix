/**
 * The Black hole card's picture as two Field IR programs (`./gpu-hole.ts` places them): the disc, the lensed sky and
 * the shadow in the ink, and the disc's hottest inner edge in the one red. Units: the Schwarzschild radius (rs = 1).
 *
 * Each dot is a ray traced back from a far observer. Its impact parameter b and screen angle give the plane it moves in;
 * the disc's plane cuts that plane along a line, first at sweep p0, again at p0 + π (the image that went round the
 * back of the hole). `lens(b, p)` (`src/engine/astro/blackholeIR.ts`) says how far from the hole the ray is there, so the
 * far side of the disc shows bent up over the top and under the bottom, and the second image makes the thin ring
 * that hugs the shadow. The near image is in front: where its gas is thin the far one shows through it.
 *
 * The disc: a thin disc from the innermost stable orbit (r = 3) out to `RO`, bright near its inner edge and falling off
 * outward, streaked with noise that each radius carries round at its own Kepler rate, so the streaks shear. Two copies
 * of the texture, half a period apart, cross-fade (the flow-map trick), so the flow loops every `FLOW` seconds with no
 * seam. Light is boosted by g³ (a flat spectrum seen at one frequency), g = √(1 − 1.5u) / (1 + Ω·Lz) the redshift of a Keplerian orbit seen along the ray
 * (Luminet 1979), so the side coming toward you is brighter. Rays that escape bend by `bend(b)` and land on a sparse
 * sky of stars, which smear into arcs near the shadow.
 */
import { SUB_ROWS } from './gpu-window'

/** Screen width of the window in rs, the disc's outer radius, the red edge's outer radius, distance to the observer (sky scale). */
export const SPAN = 20, RO = 14, RED_R = 3.55, DIST = 36
/** Texture time (rs/c) per board second, and the flow loop in seconds. */
export const SPEED = 8, FLOW = 15
const r5 = (x: number) => +x.toFixed(5)
/** Screen centre in v, and the height of the window per unit v, in rs (square cells), as the programs write them. */
export const CY = r5(59.5 / (SUB_ROWS - 1)), SPAN_Y = r5(SPAN * (SUB_ROWS - 1) / 143)
/** Values under this are black (the sky between stars, the gas past the disc's edge). */
export const FLOOR = .035
const n = (x: number) => String(r5(x))

/** Ray set-up shared by both programs: screen position, impact parameter, the sweep to the first crossing. */
const RAY = `let x = (u - .5) * ${n(SPAN)}; let y = (${n(CY)} - v) * ${n(SPAN_Y)};
let b = max(length(x, y), .0001); let ca = x / b; let sa = y / b;
let ci = cos(data.incl); let si = sin(data.incl);
let p0 = atan(ci, 0 - sa * si);`
/**
 * One crossing of the disc plane (k = 0 the near image, 1 the far one): radius, material azimuth, Kepler rate, g.
 * `look` 0 skips the ray (`lens` of a zero sweep is 0, no steps): a crossing whose light could not show.
 */
const CROSS = (look: string) => `let p = p0 + k * PI; let w = lens(b, p * ${look}); let r = 1 / max(w, .0001);
  let ph = atan(ci * sin(p) * sa - si * cos(p), sin(p) * ca) + data.turn;
  let om = sqrt(.5 * w * w * w);
  let g = sqrt(max(1 - 1.5 * w, 0)) / (1 + om * x * si);
  let hit = (r > 3) * (r < ${n(RO)});
  let prof = (3 / r) ^ 1.5 * exp(0 - ((r - 3) / 6.5) ^ 2) * smoothstep(3, 3.2, r) * g * g * g;`
/**
 * The near image is see-through where its gas is thin: the far image shows through by the near one's transmittance.
 * The fold carries one number: after the near crossing, -1 is a miss, [0, 1] the near light (its transmittance is 1
 * minus it), [-3, -2) a near crossing that lights nothing in this program with transmittance -2 minus it. The far image
 * is skipped where the near one passes no more than `CLEAR` of it.
 */
const SEE = `let near = acc >= 0 ? acc : 0;
  let tr = acc >= 0 ? 1 - acc : acc < -1.5 ? -2 - acc : 1;`
const CLEAR = .02
/** The fold's value at k: the near crossing's code, then the near light plus the far light it lets through. */
const fold = (mine: string, other: string) => `k < .5 ? (hit > 0 ? (${mine} > 0 ? ${mine} : ${other}) : -1)
    : (acc > -1.5) * (acc < -.5) > 0 ? (hit > 0 ? ${mine} : -1) : near + (tr > ${CLEAR}) * tr * ${mine}`
/** Past this impact parameter no ray comes within RED_R of the hole (its nearest approach r_p(b) > 3.55 rs). */
export const RED_B = 4.3

/** A clump of gas the visitor dropped: data.<k>g its age (s, < 0 none), <k>r its centre's radius, <k>p its azimuth. */
const clump = (k: string) => `(data.${k}g >= 0) * exp(0 - ((r - data.${k}r) * 2.2) ^ 2)
    * exp(0 - (2 * r * sin(.5 * (ph - data.${k}p - (om - sqrt(.5 / (data.${k}r * data.${k}r * data.${k}r))) * ${SPEED} * data.${k}g)) / (.7 + 1.2 * data.${k}g)) ^ 2)
    * (1.6 + data.${k}g * .25)`

/**
 * The ink: the disc outside the red edge, its streaks and clumps, and the lensed stars where a ray escapes. A crossing
 * that misses takes one octave of texture, and the bending is worked out only where both miss (both change no value).
 */
export const HOLE_SRC = `// a Schwarzschild black hole and its disc, traced back from a far observer (rs = 1)
${RAY}
let f1 = fract(t / ${FLOW}); let f2 = fract(t / ${FLOW} + .5);
let disc = for k in 0..2 with acc = -1 {
  ${SEE}
  ${CROSS(`(k < .5 ? 1 : tr > ${CLEAR})`)}
  let s = 10 * sqrt(r); let oct = hit > 0 ? data.oct : 1;
  let a1 = ph - om * ${n(SPEED * FLOW)} * f1; let a2 = ph - om * ${n(SPEED * FLOW)} * f2;
  let t1 = fbm(s + 2.6 * cos(a1), 2.6 * sin(a1), oct, 7); let t2 = fbm(s + 2.6 * cos(a2) + 9.3, 2.6 * sin(a2), oct, 7);
  let tex = mix(t1, t2, abs(2 * f1 - 1));
  let gas = prof * (.22 + 1.5 * smoothstep(-.5, .6, tex)) + prof * (${clump('k1')} + ${clump('k2')});
  let mine = hit > 0 ? (r >= ${n(RED_R)}) * (1 - exp(0 - 3.2 * gas)) : 0;
  ${fold('mine', '-2 - exp(0 - 3 * prof)')}
};
let dfl = bend(disc < 0 ? b : 0);
let beta = b / ${DIST} - dfl;
let sx = sin(beta) * ca; let sy0 = sin(beta) * sa; let sz0 = 0 - cos(beta);
let sy = sy0 * si - sz0 * ci; let sz = sy0 * ci + sz0 * si;
let ct = cos(data.turn); let st = sin(data.turn);
let lon = atan(sx * ct - sz * st, 0 - sx * st - sz * ct) * 14; let lat = sy * 14;
let cx = floor(lon); let cy = floor(lat);
let h = hash(cx, cy);
let dx = lon - cx - .2 - .6 * hash(cy, cx + 17); let dy = lat - cy - .2 - .6 * hash(cx - 5, cy);
let star = (h > .66) * exp(0 - (dx * dx + dy * dy) / .0045) * (.25 + .5 * hash(cx + 3, cy + 9));
let out = disc >= 0 ? disc : (dfl > 0) * star;
out * (out > ${FLOOR})`

/**
 * The red: the disc's hottest inner edge (r below `RED_R`), on either image, seen through thin near gas. This program
 * has no texture, so near gas passes the red as its densest streaks would (5.504 = 3.2 × the texture's 1.72 at most).
 */
export const EDGE_SRC = `// the disc's hottest inner edge
${RAY}
let e = for k in 0..2 with acc = -1 {
  ${SEE}
  ${CROSS(`(b < ${RED_B}) * (k < .5 ? 1 : tr > ${CLEAR})`)}
  let mine = hit > 0 ? (r < ${n(RED_R)}) * (1 - exp(0 - 3 * prof)) : 0;
  ${fold('mine', '-2 - exp(0 - 5.504 * prof)')}
};
e * (e > ${FLOOR})`

/**
 * The Black hole card's picture as two Field IR programs (`./gpu-hole.ts` places them): the disc, the lensed sky and
 * the shadow in the ink, and the disc's hottest inner edge in the one red. Units: the Schwarzschild radius (rs = 1).
 *
 * Each dot is a ray traced back from a far observer. Its impact parameter b and screen angle give the plane it moves in;
 * the disc's plane cuts that plane along a line, first at sweep p0, again at p0 + π (the image that went round the
 * back of the hole). `lens(b, p)` (`src/engine/astro/blackholeIR.ts`) says how far from the hole the ray is there, so the
 * far side of the disc shows bent up over the top and under the bottom, and the second image makes the thin ring
 * that hugs the shadow. The near image is looked at first, and the far one only shows where it misses.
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
/** One crossing of the disc plane (k = 0 the near image, 1 the far one): radius, material azimuth, Kepler rate, g. */
const CROSS = `let p = p0 + k * PI; let w = lens(b, p); let r = 1 / max(w, .0001);
  let ph = atan(ci * sin(p) * sa - si * cos(p), sin(p) * ca) + data.turn;
  let om = sqrt(.5 * w * w * w);
  let g = sqrt(max(1 - 1.5 * w, 0)) / (1 + om * x * si);
  let hit = (r > 3) * (r < ${n(RO)});
  let prof = (3 / r) ^ 1.5 * exp(0 - ((r - 3) / 6.5) ^ 2) * smoothstep(3, 3.2, r) * g * g * g;`

/** A clump of gas the visitor dropped: data.<k>g its age (s, < 0 none), <k>r its centre's radius, <k>p its azimuth. */
const clump = (k: string) => `(data.${k}g >= 0) * exp(0 - ((r - data.${k}r) * 2.2) ^ 2)
    * exp(0 - (2 * r * sin(.5 * (ph - data.${k}p - (om - sqrt(.5 / (data.${k}r * data.${k}r * data.${k}r))) * ${SPEED} * data.${k}g)) / (.7 + 1.2 * data.${k}g)) ^ 2)
    * (1.6 + data.${k}g * .25)`

/** The ink: the disc outside the red edge, its streaks and clumps, and the lensed stars where a ray escapes. */
export const HOLE_SRC = `// a Schwarzschild black hole and its disc, traced back from a far observer (rs = 1)
${RAY}
let f1 = fract(t / ${FLOW}); let f2 = fract(t / ${FLOW} + .5);
let disc = for k in 0..2 with acc = -1 {
  ${CROSS}
  let s = 10 * sqrt(r);
  let a1 = ph - om * ${n(SPEED * FLOW)} * f1; let a2 = ph - om * ${n(SPEED * FLOW)} * f2;
  let t1 = fbm(s + 2.6 * cos(a1), 2.6 * sin(a1), data.oct, 7); let t2 = fbm(s + 2.6 * cos(a2) + 9.3, 2.6 * sin(a2), data.oct, 7);
  let tex = mix(t1, t2, abs(2 * f1 - 1));
  let gas = prof * (.22 + 1.5 * smoothstep(-.5, .6, tex)) + prof * (${clump('k1')} + ${clump('k2')});
  acc >= 0 ? acc : hit > 0 ? (r >= ${n(RED_R)}) * (1 - exp(0 - 3.2 * gas)) : -1
};
let dfl = bend(b);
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

/** The red: the disc's hottest inner edge (r below `RED_R`), on either image, hidden where a nearer image covers it. */
export const EDGE_SRC = `// the disc's hottest inner edge
${RAY}
let e = for k in 0..2 with acc = -1 {
  ${CROSS}
  acc >= 0 ? acc : hit > 0 ? (r < ${n(RED_R)}) * (1 - exp(0 - 3 * prof)) : -1
};
e * (e > ${FLOOR})`

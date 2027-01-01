/**
 * The Black hole card's picture as two Field IR programs (`./gpu-hole.ts` places them): the gas and the sky in the ink,
 * the thin ring of light at the shadow and the threads of gas falling in in the one red. Units: the Schwarzschild
 * radius (rs = 1); the hole does not spin, so its shadow is a circle of radius 3√3/2.
 *
 * The view is close: the window spans about 10.5 rs, the hole sits low and right, rolled 16°, the eye 11° above the
 * disc. Each dot is a ray traced back from the eye. Its impact parameter b and screen angle give the plane it moves
 * in; the disc's plane cuts that plane first at sweep p (the near side of the disc), again at p + π (the far side,
 * bent up over the top). The near disc has thickness: three thin slices a little apart in tilt, so the gas puffs
 * where the disc is seen edge on. `lens(b, p)` (`src/engine/astro/blackholeIR.ts`) says how far from the hole the ray
 * is at each crossing.
 *
 * The light adds up back to front: the far image (and the stars where every crossing misses), then the lower, middle
 * and upper slice, each crossing adding its own light and passing what is behind it by e^-τ. The gas: a texture in
 * log-polar disc coordinates (`disc(r, a, c)`: long braided threads, torn clouds, dust lanes, sparks), carried round at
 * each radius's own Kepler rate. Two copies half a period apart cross-fade, so the shear loops every `FLOW` seconds
 * with no seam (Vlachos 2010). Light is boosted by g³, g = √(1 − 1.5u) / (1 + Ω·Lz) the redshift of a Keplerian orbit
 * seen along the ray (Luminet 1979): the side coming toward you burns white, and its clouds tear and boil there.
 * Dust lanes dim the gas and whatever is behind them.
 *
 * `data.hi` is 1 on the GPU (dots four times finer, which grow until they touch at the top of the range, so white
 * reads as white) and 0 on the CPU (card-pitch dots that stay dots); it sets the tone curve and the ring's width, and
 * on the CPU the near disc is one slice carrying the three's weight (their offsets are finer than a card cell).
 */
import { SUB_ROWS } from './gpu-window'

const r5 = (x: number) => +x.toFixed(5)
/** Width of the window in rs (centre to centre), the hole's place in it (u, and v in window rows), the roll. */
export const SPAN = r5(10.6 * 143 / 144), UC = r5((.65 * 144 - .5) / 143), VC = r5((.64 * 120 - .5) / (SUB_ROWS - 1)), ROLL = -.28
/** The window's height per unit v in rs (square cells). */
export const SPAN_Y = r5(SPAN * (SUB_ROWS - 1) / 143)
/** The roll's cosine and sine (negated), as the programs write them. */
export const CR = r5(Math.cos(ROLL)), SR = r5(-Math.sin(ROLL))
/** The flow's loop (s) and the shear it carries over one loop (radians per unit Kepler rate). */
export const FLOW = 12, SHEAR = 16
/** Tilt offsets of the upper and lower slice of the near disc. */
export const UP = .032, LOW = .03
/** Below this a dot is not drawn (the black between threads). */
export const FLOOR = .06
/** Past this impact parameter no ray comes within reach of the red (the threads at r < 3.2); a clump's hot head adds 2. */
export const RED_B = 5.4

/** A clump's age-only part: its age, its centre's radius now, its shear so far. */
const CLUMP_AT = (i: string) => `let g${i} = data.k${i}g; let r${i} = 3.05 + (data.k${i}r - 3.05) * exp(0 - g${i} / 3.2) - .5 * smoothstep(4.4, 6.2, g${i}); let s${i} = 7 * g${i};`

/** Ray set-up shared by both programs: screen position, impact parameter, the four crossings' sweeps and `lens`. */
const RAY = (look: string) => `let x0 = (u - ${UC}) * ${SPAN}; let y0 = (${VC} - v) * ${SPAN_Y};
let x = ${CR} * x0 + ${SR} * y0; let y = ${CR} * y0 - ${SR} * x0;
let b = max(length(x, y), .0001); let ca = x / b; let sa = y / b; let I = data.incl; let lk = ${look};
let pu = atan(cos(I + ${UP}), 0 - sa * sin(I + ${UP})); let pm = atan(cos(I), 0 - sa * sin(I)); let pl = atan(cos(I - ${LOW}), 0 - sa * sin(I - ${LOW}));
let wa = lens(b, min(pu, pl) * lk); let wm = lens(b, pm * lk); let wb = lens(b, max(pu, pl) * lk); let wf = lens(b, (pm + PI) * lk);
let wu = pu < pl ? wa : wb; let wl = pu < pl ? wb : wa;
let f1 = fract(t / ${FLOW}); let f2 = fract(t / ${FLOW} + .5); let w1 = .5 - .5 * cos(6.28319 * f1); let db = b - 2.59808;
${CLUMP_AT('1')}`

/** One crossing (k 3 the far image, 2 the lower slice, 1 the middle, 0 the upper): where, how fast, its gas and its τ. */
const CROSS = `let k = 3 - j; let fa = k > 2.5; let up = k < .5; let lw = (k > 1.5) * (k < 2.5); let md = (k > .5) * (k < 1.5);
  let w = fa > 0 ? wf : up > 0 ? wu : md > 0 ? wm : wl; let p = fa > 0 ? pm + PI : up > 0 ? pu : md > 0 ? pm : pl;
  let ci = cos(I + up * ${UP} - lw * ${LOW}); let si = sin(I + up * ${UP} - lw * ${LOW});
  let r = 1 / max(w, .0001); let hit = (abs(w - .2733) < .2145) * (data.hi + md + fa > .5);
  let ph = atan(ci * sin(p) * sa - si * cos(p), sin(p) * ca) + data.turn; let om = sqrt(.5 * w * w * w);
  let g = sqrt(max(1 - 1.5 * w, .02)) / max(1 + om * x * si, .21);
  let sh = (.02 + .9 * om) * ${SHEAR}; let a1 = ph - sh * (f1 - .5); let a2 = ph - sh * (f2 - .5) + 2.4; let of = up * 1.9 + lw * 3.8;
  let T = mix(disc(r, a2 + of, 0), disc(r, a1 + of, 0), w1); let C = mix(disc(r, a2 + of, 1), disc(r, a1 + of, 1), w1);
  let S = mix(disc(r, a2 + of, 3), disc(r, a1 + of, 3), w1); let D = mix(disc(r, a2, 2), disc(r, a1, 2), w1);
  let c = smoothstep(.32, .78, C); let wt = md + fa + .55 * (up + lw) + 1.1 * md * (1 - data.hi);
  let rad = smoothstep(3.05, 3.6, r) * exp(0 - (max(r - 3.1, 0) / 7.5) ^ 1.2) * (3.1 / max(r, 3)) ^ .7 * smoothstep(17, 12.5, r);
  let du = (1 - fa) * (.8 + .2 * md) * smoothstep(3.8, 5.5, r) * smoothstep(16, 10, r) * smoothstep(.56, .72, D);
  let tau = min(2.6, (.3 * rad * (.35 + c) + 2.6 * du) * (md + fa + .6 * (up + lw) + 1.2 * md * (1 - data.hi)));`

/**
 * The clump the visitor dropped last (data.k1g its age in s, < 0 none; k1r where it landed, k1p its azimuth then): each
 * radius in it orbits at its own rate, so it shears into a long whip as it spirals in; `hot` weighs its light.
 */
const clump = (i: string, hot: string) => `(g${i} >= 0 ? exp(0 - ((r - r${i}) / (.3 + .08 * g${i})) ^ 2)
    * exp(0 - (r * atan(sin(ph - data.k${i}p - om * s${i}), cos(ph - data.k${i}p - om * s${i})) / (.5 + 1.5 * g${i})) ^ 2) * ${hot} : 0)`
const CLUMPS = (hot: string) => clump('1', hot)

/** The ink: the gas (and the stars where every crossing misses); on the ring the red wins. */
export const HOLE_SRC = `// a black hole, up close (rs = 1)
${RAY('1')}
let ms = (abs(wu - .2733) > .2145) * (abs(wm - .2733) > .2145) * (abs(wl - .2733) > .2145) * (abs(wf - .2733) > .2145);
let dfl = bend(ms > .5 ? b : 0); let be = b / 24 - dfl;
let sx = sin(be) * ca; let sy0 = sin(be) * sa; let sz0 = 0 - cos(be);
let sy = sy0 * sin(I) - sz0 * cos(I); let sz = sy0 * cos(I) + sz0 * sin(I); let ct = cos(data.turn); let st = sin(data.turn);
let lon = atan(sx * ct - sz * st, 0 - sx * st - sz * ct) * 14; let lat = sy * 14; let cx = floor(lon); let cy = floor(lat);
let dx = lon - cx - .2 - .6 * hash(cy, cx + 17); let dy = lat - cy - .2 - .6 * hash(cx - 5, cy);
let star = (dfl > 0) * (hash(cx, cy) > .8) * exp(0 - (dx * dx + dy * dy) / .004) * (.3 + .9 * hash(cx + 3, cy + 9)) * smoothstep(.3, .6, db);
let L = for j in 0..4 with acc = star {
  ${CROSS}
  let th = smoothstep(.16, .7, T); let bo = smoothstep(.7, 1.25, g);
  let env = rad * (clamp(g, .4, 2.4) ^ 3 + .05) * wt * (fa > 0 ? 1.7 + .6 * smoothstep(-.6, 2.4, y) : 1);
  let fire = (.03 + 3.1 * th * th * (.6 + .9 * smoothstep(.2, .8, C))) * (1 - .75 * bo) + ((.04 + 1.7 * c ^ 1.5) * (.12 + 2.1 * th * th) + 2.2 * S * c) * .9 * bo;
  let e = env * fire * (1 - .92 * du) + .35 * max(env - .6, 0) + ${CLUMPS('(.1 + 2 * T * T * T) * clamp(g, .7, 1.3) ^ 2 * 4 * wt * smoothstep(3, 3.4, r)')};
  hit > 0 ? e + acc * exp(0 - tau) : acc
};
let ring = (db > -.015) * exp(0 - (max(db, 0) / (.1 - .045 * data.hi)) ^ 1.15);
let z = max(L - .02, 0) * .9; let ink = min(1, z * (1 + .2 * z) / (1 + z)) * (1 - smoothstep(.03, .15, ring));
let q = data.hi > .5 ? (ink < .26 ? .503 * ink ^ .49 : ink) : ink < .467 ? .697 * ink ^ .5265 : ink;
q * (q > ${FLOOR})`

/** The red: the thin ring at the shadow, the threads falling in inside r = 3, and a clump's hot head; gas in front dims it. */
export const EDGE_SRC = `// the ring at the shadow and the gas falling in
${RAY(`b < ${RED_B} + 2 * (data.k1g >= 0)`)}
let ring = (db > -.015) * exp(0 - (max(db, 0) / (.1 - .045 * data.hi)) ^ 1.15) * (.3 + 1.4 * smoothstep(2.6, -2.5, x)) * (.75 + .45 * disc(4 + 2 * ca, atan(sa, ca) * 3 + data.turn, 0)) * 3.3;
let R = for j in 0..4 with acc = 0 {
  ${CROSS}
  let e = smoothstep(2.2, 2.6, r) * smoothstep(3.2, 2.95, r) * smoothstep(.4, .8, T) ^ 1.6 * (.7 + 1.8 * S) * clamp(g, .45, 2) ^ 2 * 4.5 * wt + ${CLUMPS('(.1 + 2 * T * T * T) * clamp(g, .7, 1.3) ^ 2 * 6 * wt * smoothstep(3.4, 3, r)')};
  let base = acc + lw * ring;
  hit > 0 ? e + base * exp(0 - tau) : base
};
let z = max(R - .02, 0) * 1.1; let red = min(1, z * (1 + .2 * z) / (1 + z));
let q = red < .467 ? .697 * red ^ .5265 : red;
q * (q > ${FLOOR})`

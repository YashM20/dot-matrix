/**
 * The koi scene's world (docs/living-matter/L-pond.md §L1): a `World` (physics/world.ts) whose one flat state holds the
 * koi (head agents + argonaut spines), the food pellets, Elias wave-equation water at tile resolution and a foam
 * field. Step order: input → autopilot → contagion → steer + integrate (`koi.ts`) → pellets → wake → `rippleStep` →
 * foam. The bank and the shore are baked here once.
 *
 * Determinism: every step uses dsin/dcos/datan2/dpow (noise/dmath), `rngFor`/`ihash` streams, literal constants and
 * Float32 state, so the pristine run is the same in every engine. Schedules read the loop phase (`phaseSteps`), so
 * the pre-roll before `lead` lines up with the loop end and the seam has nothing to fake.
 */
import { createWorld, POKE, type StepInput } from '../../physics/world'
import { curl2, dcos, dsin, fbm2, ihash, rngFor, TAU, voronoi2 } from '../../noise'
import { createRipple, rippleAdd, rippleSplat, rippleStep, rippleTilt } from '../ripple'
import { chainInit, createChain } from '../chain'
import { koiPattern, type BodySpec } from '../body'
import { EDGE3, edgeOfGradient, RAMP3, rampGlyph } from '../glyphTiles'
import {
  BEND, CASCADE, DEFAULT_BODY_STYLE, FLICK, G_CASC, G_LURE, G_LX, G_LY, G_NEXT, G_PRESS, G_PX, G_PY, G_STILL, K_BACK, K_BEAT, K_FOOD,
  K_GULP, K_HUNGER, K_HX, K_HY, K_LEFT, K_MODE, K_PHASE, K_SIGN, K_U, K_Z, K_ZT, KOI_HALF_WIDTH, KS, MODE_GLIDE, NODES, P_AGE, P_H,
  P_STATE, P_VH, P_VX, P_VY, P_X, P_Y, PEL_EATEN, PEL_FALLING, PEL_FLOATING, PEL_OFF, PEL_SINKING, PELLETS, phaseSteps, POND_DT, pondLayout,
  PS, SPS, TILT_DRIFT, TILT_K, type KoiPond, type KoiPondSpec,
} from './layout'
import { contagion, CRUISE, startleKoi, steerKoi, type KoiCtx } from './koi'
import { createHealBlend } from './heal'

/** The hover wake's depth by pointer speed: none below 10 cells/s, the L1 depth (.04) at 50, at most .06. */
const wakeAmp = (speed: number) => -.04 * Math.min(1.5, (speed - 10) / 40)
/** XL senses (#22): a poke at least this fast (cells/s) is a hand sweeping past, and the koi within .8 L of it flee. */
export const FLEE_SPEED = 60
/** Seconds the heal back to the loop takes (#90: the koi swim back to their scripted places in it, see heal.ts). */
const HEAL = 6
/** The bank's stones fade out over this many cells past the shore (#246), so the card's edge is quiet. */
const BANK_FADE = 14

/** The scene's bakes before its world (`koiPondSteps`): the water and its ripple, the koi's bodies, spines and markings, the bank and the shore. */
interface PondParts {
  lay: ReturnType<typeof pondLayout>; water: Uint8Array; ripple: ReturnType<typeof createRipple>; bodies: BodySpec[]
  chains: ReturnType<typeof createChain>[]; markings: Uint8Array[]; bank: Int16Array; shore: Int16Array
}
/** A koi scene built in slices: `step(rows)` advances it and returns true while work remains; `result()` once it is done. */
export interface KoiPondSteps { step(rows?: number): boolean; result(): KoiPond | null }
/**
 * `createKoiPond` in slices (#781), so a card's warm-up can build the scene over several tasks: the water and its
 * ripple, the spines, one koi's markings, up to `rows` tile rows of the bank or of the shore (default 8), then the
 * world. The same bakes in the same order as the one-shot build, so the scene is the same bit for bit
 * (scripts/verify/workshop-first-draw.ts checks it).
 */
export function koiPondSteps(spec: KoiPondSpec): KoiPondSteps {
  const { tiles, seed } = spec, K = spec.koi.length, n = tiles.cols * tiles.rows
  const tileX = (tx: number) => tiles.ox + tiles.pitch * tx + 1.5, tileY = (ty: number) => tiles.oy + tiles.pitch * ty + 1.5
  let P: PondParts | null = null, stage = 0, y = 0, out: KoiPond | null = null
  const step = (rows = 8): boolean => {
    if (out) return false
    if (!P) {
      const lay = pondLayout(K, tiles), water = new Uint8Array(n)
      for (let ty = 0; ty < tiles.rows; ty++) for (let tx = 0; tx < tiles.cols; tx++) water[ty * tiles.cols + tx] = spec.sdf(tileX(tx), tileY(ty)) < 0 ? 1 : 0
      const ripple = createRipple({ w: tiles.cols, h: tiles.rows, damp: .984, mask: water }, lay.RIP)
      P = { lay, water, ripple, bodies: [], chains: [], markings: [], bank: new Int16Array(n).fill(-1), shore: new Int16Array(n).fill(-1) }
      return true
    }
    if (stage === 0) {
      P.bodies = spec.koi.map(k => ({ length: k.length, halfWidth: KOI_HALF_WIDTH, fins: true, tail: true }))
      P.chains = spec.koi.map((k, i) => createChain(NODES, k.length / (NODES - 1), BEND, P!.lay.SPINE + SPS * i))
      stage = 1
      return true
    }
    if (stage === 1) {
      const i = P.markings.length
      if (i < K) { P.markings.push(koiPattern(spec.koi[i].kind, (ihash(seed, i, 77) & 0xffff))); return true }
      stage = 2
    }
    if (stage === 2 || stage === 3) {
      const to = Math.min(tiles.rows, y + Math.max(1, rows))
      for (let ty = y; ty < to; ty++) (stage === 2 ? bankRow : shoreRow)(spec, P, ty, tileX, tileY)
      y = to
      if (y >= tiles.rows) { stage++; y = 0 }
      return true
    }
    out = pondFrom(spec, P)
    return false
  }
  return { step, result: () => out }
}

export function createKoiPond(spec: KoiPondSpec): KoiPond {
  const s = koiPondSteps(spec)
  while (s.step(Infinity)) { /* every bake, in order */ }
  return s.result()!
}

/** Tile row ty of the bank: voronoi stones with grout, density from fBm, fading away from the water. */
function bankRow(spec: KoiPondSpec, P: PondParts, ty: number, tileX: (tx: number) => number, tileY: (ty: number) => number): void {
  const { tiles, seed } = spec
  for (let tx = 0; tx < tiles.cols; tx++) {
    const i = ty * tiles.cols + tx
    if (P.water[i]) continue
    const x = tileX(tx), y = tileY(ty), vo = voronoi2(x / 7, y / 7, seed, 'l2')
    if (vo.f2 - vo.f1 < .08) continue
    // the stones fade out toward the card's edge (#246): full at the shore, gone 16 cells out (the corners)
    const fade = Math.max(0, Math.min(1, 1 - (spec.sdf(x, y) - 2) / BANK_FADE))
    P.bank[i] = rampGlyph(RAMP3, fade * (.2 + .3 * (fbm2(x / 9, y / 9, 3, seed) * .5 + .5) + .3 * (1 - Math.min(1, vo.f1 * 1.4)))).index
  }
}
/** Tile row ty of the shore: water tiles next to the bank draw a line along it (the pond's rim). */
function shoreRow(spec: KoiPondSpec, P: PondParts, ty: number, tileX: (tx: number) => number, tileY: (ty: number) => number): void {
  const { tiles } = spec
  for (let tx = 0; tx < tiles.cols; tx++) {
    const i = ty * tiles.cols + tx, x = tileX(tx), y = tileY(ty), d = spec.sdf(x, y)
    if (!P.water[i] || d < -3.2) continue
    P.shore[i] = edgeOfGradient(EDGE3, spec.sdf(x + 1, y) - spec.sdf(x - 1, y), spec.sdf(x, y + 1) - spec.sdf(x, y - 1)).index
  }
}

/** The scene's world on its baked parts: the step, the blend and the heal (the closures share the parts). */
function pondFrom(spec: KoiPondSpec, P: PondParts): KoiPond {
  const { tiles, seed } = spec, K = spec.koi.length, dt = POND_DT, { lay, water, ripple, bodies, chains, markings, bank, shore } = P
  const start = Math.round(spec.lead / dt), len = Math.round(spec.period / dt)
  const feeds = (spec.feeds ?? []).map(([sec, x, y, count]) => ({ at: Math.round(sec / dt), x, y, count }))
  const kisses = (spec.kisses ?? []).map(([sec, koi]) => ({ at: Math.round(sec / dt), koi }))
  const dives = spec.koi.map((_, i) => { const every = Math.round((8 + 12 * (ihash(seed, i, 31) / 4294967296)) / dt); return { every, off: Math.floor((ihash(seed, i, 32) / 4294967296) * every) } })

  // scratch (outside the state: the World contract)
  const foamTmp = new Float32Array(lay.fw * lay.fh)
  // each koi head before the live step (the heal moves a head from there; the pristine run neither writes nor reads it)
  const before = new Float32Array(2 * K)
  const toRx = (x: number) => (x - tiles.ox - 1.5) / tiles.pitch, toRy = (y: number) => (y - tiles.oy - 1.5) / tiles.pitch
  const ctx: KoiCtx = {
    spec, seed, K, lay, chains, bodies, ripple, toRx, toRy,
    f: new Float32Array(2), cs: new Float32Array(4), others: new Float32Array(4 * K), heads: new Float32Array(3 * K), a: { x: 0, y: 0, hx: 1, hy: 0, u: 0 },
  }

  const KO = (i: number) => lay.KOI + KS * i
  const insideWater = (x: number, y: number) => spec.sdf(x, y) < -1.5

  function dropPellets(s: Float32Array, x: number, y: number, count: number, salt: number, n: number) {
    const rng = rngFor(seed, 1000 + salt, n)
    for (let k = 0; k < count; k++) {
      const slot = s[lay.G + G_NEXT] | 0, o = lay.PEL + PS * slot
      s[lay.G + G_NEXT] = (slot + 1) % PELLETS
      const th = TAU * rng(), r = 5 * Math.sqrt(rng())
      let px = x + r * dcos(th), py = y + r * dsin(th)
      for (let it = 0; it < 12 && !insideWater(px, py); it++) { px += (72 - px) * .15; py += (77 - py) * .15 }
      s[o + P_X] = px; s[o + P_Y] = py; s[o + P_H] = 1; s[o + P_VH] = -rng() * .5; s[o + P_STATE] = PEL_FALLING; s[o + P_AGE] = 0; s[o + P_VX] = 0; s[o + P_VY] = 0
    }
  }
  /** A release: a press shorter than .3 s (and no lure) drops food at the press point and startles the koi near it. */
  function release(s: Float32Array, n: number) {
    const G = lay.G
    if (s[G + G_PRESS] < .3 && !s[G + G_LURE]) {
      const px = s[G + G_PX], py = s[G + G_PY]
      if (spec.sdf(px, py) < 0) {
        dropPellets(s, px, py, 5 + Math.floor(3 * (ihash(seed, n, 5) / 4294967296)), 7, n)
        rippleSplat(ripple, s, toRx(px), toRy(py), -.5, 1)
        let hit = 0
        for (let i = 0; i < K; i++) { const c = chains[i], dx = s[c.X] - px, dy = s[c.Y] - py, r = .7 * bodies[i].length; if (dx * dx + dy * dy < r * r && startleKoi(ctx, s, i, px, py, n)) hit++ }
        if (hit) s[G + G_CASC] = Math.max(0, CASCADE - hit)
      }
    }
    s[G + G_PRESS] = -1; s[G + G_LURE] = 0
  }

  /**
   * XL senses (#22, live only): a poke from the camera's flow or a mic onset splashes a ripple sized by its strength; a
   * fast one also C-starts the koi near it away from a point behind them along its motion, so they dart the way the
   * hand went. The koi's refractory time keeps a waving hand from startling them on every step.
   */
  function poke(s: Float32Array, n: number, x: number, y: number, vx: number, vy: number, k: number) {
    if (!(spec.sdf(x, y) < -1)) return
    const a = Math.max(0, Math.min(1, k))
    rippleSplat(ripple, s, toRx(x), toRy(y), -.2 - .6 * a, .8 + .8 * a)
    const sp = Math.sqrt(vx * vx + vy * vy)
    if (sp < FLEE_SPEED) return
    let hit = 0
    for (let i = 0; i < K; i++) {
      const c = chains[i], L = bodies[i].length, dx = s[c.X] - x, dy = s[c.Y] - y, r = .8 * L
      if (dx * dx + dy * dy < r * r && startleKoi(ctx, s, i, s[c.X] - vx / sp * .5 * L, s[c.Y] - vy / sp * .5 * L, n)) hit++
    }
    if (hit) s[lay.G + G_CASC] = Math.max(0, CASCADE - hit)
  }

  function step(s: Float32Array, n: number, inp: StepInput) {
    const ph = phaseSteps(n, start, len), t = n * dt, G = lay.G
    if (inp.live >= 0) for (let i = 0; i < K; i++) { before[2 * i] = s[chains[i].X]; before[2 * i + 1] = s[chains[i].Y] }
    // ── input ──
    const p = inp.pointers[0]
    let ptrX = 0, ptrY = 0, ptrIn = false, ptrDown = false, ptrSpeed = 0
    if (p) {
      ptrX = p.x; ptrY = p.y; ptrIn = spec.sdf(p.x, p.y) < 0; ptrDown = p.down; ptrSpeed = Math.sqrt(p.vx * p.vx + p.vy * p.vy)
      if (p.pressed) {
        if (ptrIn) rippleSplat(ripple, s, toRx(p.x), toRy(p.y), -1.2, 1.6)
        s[G + G_PRESS] = 0; s[G + G_PX] = p.x; s[G + G_PY] = p.y
      }
      if (p.down && s[G + G_PRESS] >= 0) {
        s[G + G_PRESS] += dt
        if (s[G + G_PRESS] >= .3) { s[G + G_LURE] = 1; s[G + G_LX] = p.x; s[G + G_LY] = p.y }
      }
      if (p.released && s[G + G_PRESS] >= 0) release(s, n)
      if (!p.down && !p.released) { s[G + G_PRESS] = -1; s[G + G_LURE] = 0 }
      if (!p.down && ptrIn && ptrSpeed > 10) rippleSplat(ripple, s, toRx(p.x), toRy(p.y), wakeAmp(ptrSpeed), .7)
      if (ptrSpeed > FLICK) {
        let hit = 0
        for (let i = 0; i < K; i++) {
          const c = chains[i], dx = s[c.X] - p.x, dy = s[c.Y] - p.y, r = .9 * bodies[i].length
          if (dx * dx + dy * dy < r * r && startleKoi(ctx, s, i, p.x, p.y, n)) hit++
        }
        if (hit) s[G + G_CASC] = Math.max(0, CASCADE - hit)
      }
      s[G + G_STILL] = ptrIn && !p.down && ptrSpeed < 6 ? s[G + G_STILL] + dt : 0
    } else {
      // a lifted touch leaves the frame instead of reporting down = false (framePointers drops it): that is a release
      if (s[G + G_PRESS] >= 0) release(s, n)
      s[G + G_STILL] = 0; s[G + G_PRESS] = -1; s[G + G_LURE] = 0
    }
    if (inp.kick) dropPellets(s, 72, 77, 6, 9, n)
    const pk = inp.pokes
    if (pk) for (let q = 0; q + POKE <= pk.length; q += POKE) poke(s, n, pk[q], pk[q + 1], pk[q + 2], pk[q + 3], pk[q + 4])

    // ── autopilot (loop phase) ──
    for (let k = 0; k < feeds.length; k++) if (ph === feeds[k].at) dropPellets(s, feeds[k].x, feeds[k].y, feeds[k].count, k, n)
    for (let i = 0; i < K; i++) {
      const o = KO(i), d = dives[i], q = ph + d.off
      if (q % d.every === 0) s[o + K_ZT] = .1 + .55 * (ihash(seed, i, Math.floor(q / d.every) + 100) / 4294967296)
    }
    if (spec.rain) {
      // raindrops: on the loop phase (pre-roll = loop end), at hashed water tiles; none in the last 3 s before the wrap
      const h = ihash(seed, ph, 61) / 4294967296
      if (h < spec.rain * dt && ph < len - 90) {
        const tx = Math.floor((ihash(seed, ph, 62) / 4294967296) * tiles.cols), ty = Math.floor((ihash(seed, ph, 63) / 4294967296) * tiles.rows)
        if (water[ty * tiles.cols + tx]) rippleSplat(ripple, s, tx, ty, -.35, .8)
      }
    }
    for (const k of kisses) {
      if (k.koi >= K) continue
      const o = KO(k.koi), c = chains[k.koi]
      if (ph >= k.at - 90 && ph < k.at) s[o + K_ZT] = 0
      if (ph === k.at) { rippleSplat(ripple, s, toRx(s[c.X]), toRy(s[c.Y]), -.6, 1); s[o + K_GULP] = 1; s[o + K_ZT] = .3 }
    }

    // ── startle contagion (L3.2) ──
    contagion(ctx, s, n)

    // ── steer + integrate ──
    steerKoi(ctx, s, n, ptrX, ptrY, ptrIn, ptrDown)

    // ── pellets ──
    for (let k = 0; k < PELLETS; k++) {
      const o = lay.PEL + PS * k, st = s[o + P_STATE]
      if (st === PEL_OFF) continue
      s[o + P_AGE] += dt
      if (st === PEL_FALLING) {
        s[o + P_VH] -= 9.8 * dt; s[o + P_H] += s[o + P_VH] * dt
        if (s[o + P_H] <= 0) { s[o + P_H] = 0; s[o + P_STATE] = PEL_FLOATING; s[o + P_AGE] = 0; rippleSplat(ripple, s, toRx(s[o + P_X]), toRy(s[o + P_Y]), -.35, .8) }
      } else if (st === PEL_FLOATING) {
        const v = curl2(s[o + P_X] / 40, s[o + P_Y] / 40, .05 * t, seed, cv)
        s[o + P_VX] = v[0] * 1.5 + inp.gx * TILT_DRIFT; s[o + P_VY] = v[1] * 1.5 + inp.gy * TILT_DRIFT
        const x = s[o + P_X] + s[o + P_VX] * dt, y = s[o + P_Y] + s[o + P_VY] * dt
        if (insideWater(x, y)) { s[o + P_X] = x; s[o + P_Y] = y }
        if (s[o + P_AGE] > 14) { s[o + P_STATE] = PEL_SINKING; s[o + P_AGE] = 0 }
      } else if (st === PEL_SINKING) { if (s[o + P_AGE] > 1.5) s[o + P_STATE] = PEL_OFF }
      else if (st === PEL_EATEN) { if (s[o + P_AGE] > .4) s[o + P_STATE] = PEL_OFF }
    }

    // ── wake and foam ──
    const F = lay.FOAM
    for (let i = 0; i < K; i++) {
      const o = KO(i), c = chains[i], L = bodies[i].length, ul = s[o + K_U] / L
      const amt = -.01 * ul * s[o + K_BEAT] * (1 - s[o + K_Z])
      for (let q = 12; q < NODES; q++) {
        const rx = toRx(s[c.X + q]), ry = toRy(s[c.Y + q])
        rippleAdd(ripple, s, rx, ry, amt)
        const fx = Math.floor((rx + .5) / 2), fy = Math.floor((ry + .5) / 2)
        if (fx >= 0 && fy >= 0 && fx < lay.fw && fy < lay.fh) s[F + fy * lay.fw + fx] += .05 * ul * (1 - s[o + K_Z])
      }
    }
    rippleStep(ripple, s)
    // tilt (L3.6): the card passes the light hub's (tx, ty) as the world's gravity channel; 0 in the pristine run
    rippleTilt(ripple, s, inp.gx, inp.gy, TILT_K)
    const fn = lay.fw * lay.fh
    for (let i = 0; i < fn; i++) s[F + i] *= .95
    if ((n & 1) === 0) {
      for (let y = 0; y < lay.fh; y++) for (let x = 0; x < lay.fw; x++) {
        const i = y * lay.fw + x, v = s[F + i] * .125
        foamTmp[i] += s[F + i] * .5
        if (x > 0) foamTmp[i - 1] += v; else foamTmp[i] += v
        if (x < lay.fw - 1) foamTmp[i + 1] += v; else foamTmp[i] += v
        if (y > 0) foamTmp[i - lay.fw] += v; else foamTmp[i] += v
        if (y < lay.fh - 1) foamTmp[i + lay.fw] += v; else foamTmp[i] += v
      }
      for (let i = 0; i < fn; i++) { s[F + i] = foamTmp[i]; foamTmp[i] = 0 }
    }
  }
  const cv: [number, number] = [0, 0]

  function init(s: Float32Array) {
    s[lay.G + G_PRESS] = -1
    for (let i = 0; i < K; i++) {
      const o = KO(i), h = (salt: number) => ihash(seed, i, salt) / 4294967296
      // spread on a ring around the centre, headings mostly along it
      const ang = TAU * (i / K + .1 * h(1)), rad = .45 + .15 * h(2)
      const x = 72 + 50 * rad * dcos(ang), y = 77 + 46 * rad * dsin(ang)
      const ha = ang + Math.PI / 2 + (h(3) - .5) * 1.2, hx = dcos(ha), hy = dsin(ha)
      s[o + K_HX] = hx; s[o + K_HY] = hy; s[o + K_U] = CRUISE * spec.koi[i].length
      s[o + K_Z] = s[o + K_ZT] = .2 + .5 * h(4); s[o + K_PHASE] = TAU * h(5); s[o + K_BEAT] = .3
      s[o + K_MODE] = MODE_GLIDE; s[o + K_LEFT] = 1 + 2.5 * h(6); s[o + K_FOOD] = -1; s[o + K_SIGN] = 1; s[o + K_HUNGER] = .25 * h(8)
      chainInit(chains[i], s, x, y, hx, hy)
    }
  }

  // blend: lerp the continuous floats; discrete slots snap at k ≥ .5; headings renormalised, phases on the circle
  const discrete = new Uint8Array(lay.size), phases: number[] = [], headsAt: number[] = []
  for (const g of [G_PRESS, G_LURE, G_NEXT]) discrete[lay.G + g] = 1
  for (let i = 0; i < K; i++) { const o = KO(i); discrete[o + K_MODE] = discrete[o + K_SIGN] = discrete[o + K_FOOD] = discrete[o + K_BACK] = 1; phases.push(o + K_PHASE); headsAt.push(o + K_HX) }
  for (let k = 0; k < PELLETS; k++) discrete[lay.PEL + PS * k + P_STATE] = 1
  const isPhase = new Uint8Array(lay.size)
  for (const q of phases) isPhase[q] = 1
  /**
   * The world's seam calls this after each of the loop's last steps with k = 1/(rem + 1), toward the fixed loop-start
   * state, while the koi keep swimming; at that k the motion reopens the gap every step and the koi land about a tile
   * off. Doubling k (capped at 1) makes the remaining gap telescope, the product of (rem - 1)/(rem + 1), to exactly 0
   * at the last step. (The heal has its own blend, heal.ts.)
   */
  function blend(x: Float32Array, y: Float32Array, k0: number) {
    const k = k0 >= .5 ? 1 : 2 * k0
    for (let i = 0; i < x.length; i++) {
      if (discrete[i]) { if (k >= .5) x[i] = y[i]; continue }
      if (isPhase[i]) {
        let d = y[i] - x[i]
        if (d > Math.PI) d -= TAU; else if (d < -Math.PI) d += TAU
        let v = x[i] + d * k
        if (v >= TAU) v -= TAU; else if (v < 0) v += TAU
        x[i] = v; continue
      }
      x[i] += (y[i] - x[i]) * k
    }
    for (const q of headsAt) { const hx = x[q], hy = x[q + 1], l = Math.sqrt(hx * hx + hy * hy); if (l > 1e-9) { x[q] = hx / l; x[q + 1] = hy / l } else { x[q] = 1; x[q + 1] = 0 } }
  }

  /**
   * Busy (#90): food falling or floating, or a koi going for a pellet (the heal waits until the meal is over); or a
   * heal from step n would reach the loop's seam, where the pristine koi are pulled onto the loop start faster than a
   * koi swims, so the healing koi could not keep up with them.
   */
  const seamSteps = Math.round(spec.seam / dt), healSteps = Math.round(HEAL / dt)
  function busy(s: Float32Array, n: number): boolean {
    if (phaseSteps(n - (len - seamSteps - healSteps), start, len) < seamSteps + healSteps) return true
    for (let k = 0; k < PELLETS; k++) { const st = s[lay.PEL + PS * k + P_STATE]; if (st === PEL_FALLING || st === PEL_FLOATING) return true }
    for (let i = 0; i < K; i++) if (s[KO(i) + K_FOOD] >= 0) return true
    return false
  }
  const healBlend = createHealBlend(lay, chains, bodies.map(b => b.length), before, discrete, isPhase, headsAt)

  const world = createWorld({
    size: lay.size, dt, lead: spec.lead, period: spec.period, seam: spec.seam,
    every: 120, maxCheckpoints: 16, maxSteps: 2400, idle: 4, heal: HEAL, maxLiveSteps: 4,
    // no gravity: the pond reads the input's (gx, gy) as the hub's tilt (tx, ty), exactly 0 at rest and in the pristine run
    gravity: [0, 0],
    init, step, blend, busy, healBlend,
  })
  return { world, spec, ripple, chains, markings, bodyStyle: spec.bodyStyle ?? DEFAULT_BODY_STYLE, layout: lay, bank, shore, water, bodies }
}

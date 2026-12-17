/**
 * Checks for Flow-Lenia (#669, `pond-flow`): the FFT (fft.ts), the solver (flowLenia.ts), the walk home (flowHome.ts),
 * the tank (flow.ts) and the card. The solver: a periodic convolution through the FFT matches the direct sum; mass
 * holds over 2000 raw steps, for all of it and for the tagged part; no cell goes negative or non-finite; a run is
 * bit-equal from its seed; the files are in the determinism lint. The loop: four creatures at t 0, two fused pairs that
 * never fuse into one body (#812), no frame striped along the grid, four again before it wraps, and the mass holds
 * through all of it, the seam included; the state is the same whatever order
 * times are asked in. The input: a tap and a key press add exactly one blob, a drag adds nothing, and the world heals
 * back. The card: content and colours at t 0, pure in t, one still under reduced motion, a warmed-up first frame, and
 * the step and frame times (warnings unless DOT_TIMING=strict).
 * Called from scripts/life.ts (`lifeParts.flow`); also runnable alone: `tsx scripts/life-flow.ts`.
 */
import { createFft2, fft2 } from '../src/engine/life/fft'
import { createFlowLenia, flowMass, flowStep } from '../src/engine/life/flowLenia'
import { createFlow, DROP_MASS, FLOW_A, FLOW_N, FLOW_RED, FLOW_PRESS } from '../src/engine/life/flow'
import { simAt, simAtStep, simLoop, simReset } from '../src/engine/sim'
import { worldAt, worldReset, type FrameInput } from '../src/engine/physics/world'
import { rngFor } from '../src/engine/noise/dmath'
import { sampleLayers } from '../src/engine/sampler/gridSampler'
import { dot480 } from '../src/engine/theme/tokens'
import { withChrome, type WidgetPreset } from '../src/widgets/types'
import { detLint } from './lib/detLint'
import { fmtLoaded, medianLoaded } from './lib/load'

type Assert = (name: string, cond: boolean, detail?: string) => void
type PondModule = typeof import('../src/widgets/boards/pond/index')
const fnv = (a: ArrayLike<number>) => {
  let h = 0x811c9dc5
  const f = new Float32Array(1), u = new Uint32Array(f.buffer)
  for (let i = 0; i < a.length; i++) { f[0] = a[i]; const w = u[0]; for (let b = 0; b < 4; b++) { h ^= (w >>> (8 * b)) & 0xff; h = Math.imul(h, 0x01000193) >>> 0 } }
  return h.toString(16).padStart(8, '0')
}
const N = FLOW_N, all = (s: Float32Array) => flowMass(s, FLOW_A, N), red = (s: Float32Array) => flowMass(s, FLOW_RED, N)
/** Cells that are negative, not finite, or hold more tagged mass than mass (past Float32 rounding). */
const badCells = (s: Float32Array) => { let b = 0; for (let i = 0; i < N * N; i++) if (!(s[FLOW_A + i] >= 0) || !(s[FLOW_RED + i] >= 0) || s[FLOW_RED + i] > s[FLOW_A + i] + 1e-4) b++; return b }
/** Bodies: groups of 20 or more cells where the mass within 2 cells averages over .12 (a wall's thin spots don't split it). */
function bodies(s: Float32Array): number {
  const on = new Uint8Array(N * N), m = N - 1, stack: number[] = []
  for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
    let sum = 0
    for (let j = -2; j <= 2; j++) for (let i = -2; i <= 2; i++) sum += s[FLOW_A + ((y + j) & m) * N + ((x + i) & m)]
    on[y * N + x] = sum / 25 > .12 ? 1 : 0
  }
  let count = 0
  for (let c = 0; c < N * N; c++) {
    if (!on[c]) continue
    let size = 0
    on[c] = 0; stack.push(c)
    while (stack.length) {
      const q = stack.pop()!, x = q & m, y = (q / N) | 0
      size++
      for (const p of [y * N + ((x + 1) & m), y * N + ((x + m) & m), ((y + 1) & m) * N + x, ((y + m) & m) * N + x]) if (on[p]) { on[p] = 0; stack.push(p) }
    }
    if (size >= 20) count++
  }
  return count
}

/**
 * Stripes along the grid (#812): of the power at periods of 2.7 to 8 cells, the share that lies on the grid's axes. Round
 * cells and fused pairs score about .1 to .25; the one big body the loop used to make scored up to .37 as it broke into
 * straight stripes.
 */
const fft64 = createFft2(N), sre = new Float64Array(N * N), sim2 = new Float64Array(N * N)
function stripes(s: Float32Array): number {
  const mean = all(s) / (N * N)
  for (let i = 0; i < N * N; i++) { sre[i] = s[FLOW_A + i] - mean; sim2[i] = 0 }
  fft2(fft64, sre, sim2)
  let band = 0, axis = 0
  for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
    const kx = x < N / 2 ? x : x - N, ky = y < N / 2 ? y : y - N, k2 = kx * kx + ky * ky
    if (k2 < 64 || k2 > 576) continue
    const p = sre[y * N + x] * sre[y * N + x] + sim2[y * N + x] * sim2[y * N + x]
    band += p
    if (Math.abs(kx) <= 1 || Math.abs(ky) <= 1) axis += p
  }
  return axis / band
}

/** The pristine state hashes at fixed steps (the cross-engine snapshot in scripts/life.ts reads them). */
export async function flowSnapshot(pond: () => Promise<PondModule>): Promise<Record<string, string>> {
  const { pondProbe } = await pond(), sim = pondProbe.flow.world.sim
  simReset(sim)
  const out: Record<string, string> = {}
  for (const n of [216, 1000, 1990]) out[`flow@${n}`] = fnv(simAtStep(sim, n))
  simReset(sim)
  return out
}

export async function lifeFlowChecks(assert: Assert, pond: () => Promise<PondModule>): Promise<void> {
  const { pondBoard, pondProbe } = await pond(), F = pondProbe.flow, W = F.world, sim = W.sim

  // ── the FFT ──
  {
    const n = 16, f = createFft2(n), rnd = rngFor(7, 1), a = Float64Array.from({ length: n * n }, rnd), k = Float64Array.from({ length: n * n }, () => (rnd() < .2 ? rnd() : 0))
    const ar = a.slice(), ai = new Float64Array(n * n), kr = k.slice(), ki = new Float64Array(n * n)
    fft2(f, ar, ai); fft2(f, kr, ki)
    for (let i = 0; i < n * n; i++) { const x = ar[i] * kr[i] - ai[i] * ki[i], y = ar[i] * ki[i] + ai[i] * kr[i]; ar[i] = x; ai[i] = y }
    fft2(f, ar, ai, true)
    let err = 0
    for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) {
      let d = 0
      for (let v = 0; v < n; v++) for (let u = 0; u < n; u++) d += a[v * n + u] * k[((y - v + n) % n) * n + ((x - u + n) % n)]
      err = Math.max(err, Math.abs(d - ar[y * n + x]), Math.abs(ai[y * n + x]))
    }
    assert('flow: a 16 × 16 periodic convolution through the FFT matches the direct sum (error < 1e-6; the dsin twiddles are good to ~1e-7)', err < 1e-6, err.toExponential(1))
  }

  // ── the solver: mass, range, reproducibility, the lint ──
  {
    const L = createFlowLenia(N, F.spec.params), s = simAtStep(sim, 0).slice(), m0 = all(s), r0 = red(s)
    let drift = 0, bad = 0
    for (let k = 1; k <= 2000; k++) { flowStep(L, s, FLOW_A, FLOW_RED); if (k % 50 === 0) { drift = Math.max(drift, Math.abs(all(s) / m0 - 1), Math.abs(red(s) / r0 - 1)); bad += badCells(s) } }
    assert('flow: all the mass and its tagged part hold over 2000 raw steps (relative drift ≤ 1e-6), no cell negative or non-finite', drift <= 1e-6 && bad === 0, `drift ${drift.toExponential(1)}, ${bad} bad cells, mass ${m0.toFixed(3)}, tagged ${r0.toFixed(3)}`)
    const run = (seed: number) => fnv(simAtStep(createFlow({ ...F.spec, seed }).world.sim, 150)), a = run(1), b = run(1), c = run(2)
    assert('flow: a run is reproducible from its seed (fresh worlds bit-equal after 150 steps; another seed differs)', a === b && a !== c, `${a} ${b} ${c}`)
    const det = detLint(['src/engine/life/flow', 'src/engine/life/fft'])
    assert('det: no engine-specific Math in Flow-Lenia (fft, flow, flowHome, flowLenia)', !det.violations.length && det.scanned.length === 4, det.violations.map(v => `${v.file}:${v.line} ${v.rule}`).join('; ') || `${det.scanned.length} files`)
  }

  // ── the pristine loop ──
  {
    simReset(sim); worldReset(W)
    const [start, len] = simLoop(sim), first = simAtStep(sim, start).slice(), m0 = all(first), r0 = red(first)
    let drift = 0, bad = 0
    const counts: number[] = []
    let striped = 0, worst = 0
    for (let n = start; n < start + len; n += 12) {
      const s = simAtStep(sim, n)
      drift = Math.max(drift, Math.abs(all(s) / m0 - 1), Math.abs(red(s) / r0 - 1)); bad += badCells(s)
      if ((n - start) % 36 === 0) { counts.push(bodies(s)); const st = stripes(s); worst = Math.max(worst, st); if (st > .3) striped++ }
    }
    assert('flow: the loop keeps its mass, the walk home included (relative drift ≤ 1e-6, all and tagged, three times a second)', drift <= 1e-6 && bad === 0, `drift ${drift.toExponential(1)}, mass ${m0.toFixed(3)}, ${bad} bad`)
    assert('flow: four creatures at the start, two fused pairs for at least 20 s, never one body, four again before it wraps (#812)', counts[0] === 4 && counts.filter(c => c === 2).length >= 20 && !counts.includes(1) && counts[counts.length - 1] === 4, counts.join(''))
    assert('flow: no second of the loop is striped along the grid (axis share of the mid band ≤ .3, #812)', striped === 0, `worst ${worst.toFixed(3)}, ${striped} striped`)
    // the wrap: the last step of the loop against its first, beside the change of any ordinary step
    const gap = (a: Float32Array, b: Float32Array) => { let d = 0; for (let i = 0; i < N * N; i++) d += Math.abs(a[i] - b[i]); return d / m0 }
    const last = simAtStep(sim, start + len - 1).slice(), mid = simAtStep(sim, start + 100).slice(), next = simAtStep(sim, start + 101)
    assert('flow: the wrap moves no more mass than three ordinary steps', gap(last, first) <= 3 * gap(mid, next), `${gap(last, first).toFixed(4)} vs ${gap(mid, next).toFixed(4)} a step`)
    const ts = [0, 1.3, 47.7, 3600.2, 20, 33.5], hash = (t: number) => fnv(simAt(sim, t)), there = ts.map(hash), back = [...ts].reverse().map(hash).reverse()
    simReset(sim)
    assert('flow: the same state in any call order (0, 1.3, 47.7, 3600.2, 20, 33.5, forwards, backwards, after a cold replay)', there.every((h, i) => h === back[i]) && hash(47.7) === there[2])
  }

  // ── the input ──
  {
    simReset(sim); worldReset(W)
    const at = (t: number, f?: FrameInput) => worldAt(W, t, f), dt = 1 / 18
    const settle = (t: number) => { let bad = 0; for (let k = 0; k < 18 * 14 && W.mode !== 'pristine'; k++) bad += badCells(at(t += dt)); return bad }
    let t = 12
    const before = all(at(t))
    for (let k = 0; k < 2; k++) at(t += dt, { pointers: [{ id: 7, x: 32, y: 32, down: true }] })
    at(t += dt, { pointers: [{ id: 7, x: 32, y: 32, down: false }] })
    const tapped = all(at(t += dt)) - before
    const bad = settle(t), off = Math.abs(all(at(t + 15)) / before - 1)
    assert(`flow: a tap adds exactly one blob (${DROP_MASS}, within 1e-3), and 14 s later the world is pristine with its own mass`, Math.abs(tapped - DROP_MASS) < 1e-3 && W.mode === 'pristine' && off < 1e-6 && bad === 0, `+${tapped.toFixed(5)}, ${W.mode}, off by ${off.toExponential(1)}, ${bad} bad`)
    worldReset(W); t = 12
    at(t)
    at(t += dt, { kick: true }); at(t += dt, { kick: true })
    const kicked = all(at(t += dt, { kick: true })) - before
    assert('flow: holding the key adds one blob', Math.abs(kicked - DROP_MASS) < 1e-3, `+${kicked.toFixed(5)}`)
    worldReset(W); t = 12
    at(t)
    let s = W.live
    for (let k = 0; k < 20; k++) s = at(t += dt, { pointers: [{ id: 3, x: 12 + k * 2, y: 40, down: true }] })
    const stirred = fnv(s.subarray(0, FLOW_PRESS)) !== fnv(simAt(sim, t).subarray(0, FLOW_PRESS))
    assert('flow: a drag moves the mass and adds none', stirred && Math.abs(all(s) / before - 1) < 1e-6, `off by ${Math.abs(all(s) / before - 1).toExponential(1)}`)
    worldReset(W)
    const rnd = rngFor(3, 1), resets = W.resets
    let wild = 0
    for (let k = 0; k < 200; k++) wild += badCells(at(t += dt, { pointers: [{ id: 1, x: rnd() * 80 - 8, y: rnd() * 80 - 8, down: rnd() < .5 }], kick: rnd() < .2 }))
    assert('flow: 200 frames of violent random input keep every cell finite and ≥ 0 (resets = 0)', wild === 0 && W.resets === resets, `${wild} bad, mass ${all(W.live).toFixed(0)}`)
    worldReset(W)
  }

  // ── the card ──
  const card = pondBoard.find(p => p.id === 'pond-flow') as WidgetPreset
  const frame = (t: number, extra: object = {}) => sampleLayers(withChrome(card)({ t, data: {}, ...extra }), card.grid, card.style, dot480)
  const key = (t: number, extra: object = {}) => JSON.stringify(frame(t, extra))
  {
    simReset(sim); worldReset(W)
    const f0 = frame(0), inks = new Set([0, 9.1, 22, 36].flatMap(t => frame(t).map(d => d.color)))
    const palette = [dot480.dotFaint, dot480.dotMid, dot480.dotIdle, dot480.value, dot480.dotActive, dot480.dotActiveDim], off = [...inks].filter(c => !palette.includes(c))
    assert('pond-flow: t 0 draws the creatures (≥ 400 dots, some red), in the palette', f0.length >= 400 && f0.some(d => d.color === dot480.dotActive) && !off.length, `${f0.length} dots, off-palette ${off.join(' ') || 'none'}`)
    const ts = [0, 1.3, 47.7, 3600.2, 20], there = ts.map(t => key(t)), back = [...ts].reverse().map(t => key(t)).reverse()
    assert('pond-flow: the card is pure in t (0, 1.3, 47.7, 3600.2, 20, any order)', there.every((k, i) => k === back[i]))
    assert('pond-flow: reduced motion holds one still at any t', key(30, { reducedMotion: true }) === key(3.2, { reducedMotion: true }))
    for (let i = 0; i < 6; i++) simAtStep(sim, 300 + i)
    const st = medianLoaded(i => simAtStep(sim, 306 + i), 60)
    assert('flow: one step ≤ 2 ms median warm × load (two a frame at 18 fps)', st.ms <= 2 * st.load, fmtLoaded(st))
    for (let i = 0; i < 6; i++) frame(12 + i / 18)
    const fr = medianLoaded(i => frame(13 + i / 18), 25)
    assert('pond-flow: frame (2 steps + layers + sample) ≤ 4 ms median warm × load', fr.ms <= 4 * fr.load, fmtLoaded(fr))
    console.log(`  life: flow step ${fmtLoaded(st)}, frame ${fmtLoaded(fr)}`)
    simReset(sim); worldReset(W)
  }
}

const self = process.argv[1]?.replace(/\\/g, '/')
if (self && import.meta.url.endsWith(self.split('/').slice(-2).join('/'))) {
  const { assert, done } = (await import('./lib/check')).checker('life-flow')
  const { freezeWallClock } = await import('./lib/freeze')
  await lifeFlowChecks(assert, async () => { freezeWallClock(); return import('../src/widgets/boards/pond/index') })
  done()
}

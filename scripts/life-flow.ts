/**
 * Checks for Flow-Lenia (#669, `pond-flow`): the FFT (fft.ts), the solver (flowLenia.ts), the scene world (flow.ts)
 * and the card. The FFT: a periodic convolution through it matches the direct sum. The solver: mass is conserved
 * over 2000 raw steps and over the whole pristine loop (its seam lerps between equal masses), no cell goes negative
 * or non-finite, a run is bit-equal from its seed, the files are inside the determinism lint. The scene: the loop
 * starts with at least four creatures, some meet and fuse during it, and the state is the same in any call order
 * (`simAt`, cold or warm). The input: a tap adds exactly the blob's mass, forks the world, and the world heals back
 * to pristine. The card: t = 0 content, one accent, pure in t, reduced motion holds a still; frame budget (a warning
 * unless DOT_TIMING=strict).
 * Called from scripts/life.ts (`lifeParts.flow`); also runnable alone: `npx tsx scripts/life-flow.ts`.
 */
import { createFft2, fft2 } from '../src/engine/life/fft'
import { createFlowLenia, flowMass, flowStep } from '../src/engine/life/flowLenia'
import { createFlow, flowCard, flowCreatures, DROP_MASS, FLOW_N } from '../src/engine/life/flow'
import { simAt, simAtStep, simLoop, simReset } from '../src/engine/sim'
import { worldAt, worldReset, type FrameInput } from '../src/engine/physics/world'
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
const N2 = FLOW_N * FLOW_N
/** Cells that are negative or not finite. */
const badCells = (s: Float32Array) => { let b = 0; for (let i = 0; i < N2; i++) if (!(s[i] >= 0)) b++; return b }

/** The pristine Flow-Lenia state hashes at fixed steps (the cross-engine snapshot in scripts/life.ts reads them). */
export async function flowSnapshot(pond: () => Promise<PondModule>): Promise<Record<string, string>> {
  const { pondProbe } = await pond(), sim = pondProbe.flow.world.sim
  simReset(sim)
  const out: Record<string, string> = {}
  for (const n of [200, 700, 1100]) out[`flow@${n}`] = fnv(simAtStep(sim, n))
  simReset(sim)
  return out
}

export async function lifeFlowChecks(assert: Assert, pond: () => Promise<PondModule>): Promise<void> {
  const { pondBoard, pondProbe } = await pond(), F = pondProbe.flow, W = F.world, sim = W.sim

  // ── the FFT: a periodic convolution through it matches the direct sum ──
  {
    const n = 16, f = createFft2(n), a = new Float64Array(n * n), k = new Float64Array(n * n)
    let r = 7
    const rnd = () => { r = (Math.imul(r ^ (r >>> 15), 0x2c1b3c6d) + 0x6d2b79f5) | 0; return ((r ^ (r >>> 13)) >>> 0) / 4294967296 }
    for (let i = 0; i < n * n; i++) { a[i] = rnd(); k[i] = rnd() < .2 ? rnd() : 0 }
    const ar = a.slice(), ai = new Float64Array(n * n), kr = k.slice(), ki = new Float64Array(n * n)
    fft2(f, ar, ai); fft2(f, kr, ki)
    for (let i = 0; i < n * n; i++) { const x = ar[i] * kr[i] - ai[i] * ki[i], y = ar[i] * ki[i] + ai[i] * kr[i]; ar[i] = x; ai[i] = y }
    fft2(f, ar, ai, true)
    let err = 0, im = 0
    for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) {
      let d = 0
      for (let v = 0; v < n; v++) for (let u = 0; u < n; u++) d += a[v * n + u] * k[((y - v + n) % n) * n + ((x - u + n) % n)]
      err = Math.max(err, Math.abs(d - ar[y * n + x])); im = Math.max(im, Math.abs(ai[y * n + x]))
    }
    assert('flow: a 16 × 16 periodic convolution through the FFT matches the direct sum (error < 1e-6, imaginary part < 1e-6: the dsin twiddles are good to ~1e-7)', err < 1e-6 && im < 1e-6, `${err.toExponential(1)}, ${im.toExponential(1)}`)
  }

  // ── the solver: mass, range, reproducibility, the lint ──
  {
    const L = createFlowLenia(FLOW_N, F.spec.params), s = simAtStep(sim, 0).slice(), m0 = flowMass(s, 0, FLOW_N)
    let drift = 0, bad = 0
    for (let k = 0; k < 2000; k++) { flowStep(L, s, 0); if (k % 50 === 49) { drift = Math.max(drift, Math.abs(flowMass(s, 0, FLOW_N) / m0 - 1)); bad += badCells(s) } }
    assert('flow: mass is conserved over 2000 raw steps (relative drift ≤ 1e-5, every 50 steps), no cell negative or non-finite', drift <= 1e-5 && bad === 0, `drift ${drift.toExponential(1)}, ${bad} bad cells, mass ${m0.toFixed(3)}`)
    const run = (seed: number) => { const f = createFlow({ ...F.spec, seed }); return fnv(simAtStep(f.world.sim, 150)) }
    const a = run(30), b = run(30), c = run(31)
    assert('flow: a run is reproducible from its seed (fresh worlds bit-equal after 150 steps; another seed differs)', a === b && a !== c, `${a} ${b} ${c}`)
    const det = detLint(['src/engine/life/flow', 'src/engine/life/fft'])
    assert('det: no engine-specific Math in Flow-Lenia (fft, flow, flowLenia)', !det.violations.length && det.scanned.length === 3, det.violations.map(v => `${v.file}:${v.line} ${v.rule}`).join('; ') || `${det.scanned.length} files`)
  }

  // ── the pristine loop: mass through the seam, creatures, call order ──
  {
    simReset(sim); worldReset(W)
    const [start, len] = simLoop(sim), m0 = flowMass(simAtStep(sim, start), 0, FLOW_N)
    let drift = 0, most = 0, fused = 0
    const counts: number[] = []
    for (let n = start; n <= start + len; n += 18) {
      const s = simAtStep(sim, n), cs = flowCreatures(F, s)
      drift = Math.max(drift, Math.abs(flowMass(s, 0, FLOW_N) / m0 - 1))
      counts.push(cs.length)
      if (cs.length) { most = Math.max(most, cs[0].mass); if (cs[0].mass > 2 * cs[cs.length - 1].mass && cs[0].mass > 50) fused++ }
    }
    assert('flow: the pristine loop keeps its mass through the seam (relative drift ≤ 1e-5, every second)', drift <= 1e-5, `drift ${drift.toExponential(1)}, mass ${m0.toFixed(3)}`)
    assert('flow: the loop starts with ≥ 4 creatures, and some meet and fuse (one over 50 mass and twice the smallest) for 3 to 30 of its seconds', counts[0] >= 4 && fused >= 3 && fused <= 30, `${counts[0]} at the start, fused ${fused} s, heaviest ${most.toFixed(0)}`)
    const ts = [0, 1.3, 7.7, 3600.2, 20, 45.5], hash = (t: number) => fnv(simAt(sim, t))
    const first = ts.map(hash), again = [...ts].reverse().map(hash).reverse()
    simReset(sim)
    const cold = hash(7.7)
    assert('flow: simAt is the same state in any call order (0, 1.3, 7.7, 3600.2, 20, 45.5, forwards, backwards, after a cold replay)', first.every((h, i) => h === again[i]) && cold === first[2])
  }

  // ── the input: a tap adds exactly the blob's mass, then the world heals back ──
  {
    simReset(sim); worldReset(W)
    let t = 12
    const dt = W.spec.dt, before = flowMass(worldAt(W, t), 0, FLOW_N)
    const [tx, ty] = flowCard(32, 32)
    const at = (f?: FrameInput) => { t += 1 / 18; return worldAt(W, t, f) }
    for (let k = 0; k < 2; k++) at({ pointers: [{ id: 7, x: tx, y: ty, down: true }] })
    let s = at({ pointers: [{ id: 7, x: tx, y: ty, down: false }] })
    for (let k = 0; k < 3; k++) s = at()
    const added = flowMass(s, 0, FLOW_N) - before
    assert(`flow: a tap forks the world and adds exactly the blob's mass (${DROP_MASS}, within 1e-3)`, W.mode !== 'pristine' && Math.abs(added - DROP_MASS) < 1e-3, `${W.mode}, +${added.toFixed(5)}`)
    let healed = false, bad = 0
    for (let k = 0; k < 18 * 12 && !healed; k++) { s = at(); bad += badCells(s); healed = W.mode === 'pristine' }
    const back = Math.abs(flowMass(s, 0, FLOW_N) / before - 1)
    assert('flow: idle after the tap, the world heals back to pristine within 12 s with the pristine mass, no cell negative', healed && back < 1e-5 && bad === 0, `${W.mode}, mass off by ${back.toExponential(1)}, ${bad} bad`)
    worldReset(W)
    let r = 3, bad2 = 0
    const rnd = () => { r = (Math.imul(r ^ (r >>> 15), 0x2c1b3c6d) + 0x6d2b79f5) | 0; return ((r ^ (r >>> 13)) >>> 0) / 4294967296 }
    const resets = W.resets
    for (let k = 0; k < 200; k++) { t += 1 / 18; bad2 += badCells(worldAt(W, t, { pointers: [{ id: 1, x: rnd() * 160 - 8, y: rnd() * 160 - 8, down: rnd() < .5 }], kick: rnd() < .05 })) }
    assert('flow: 200 frames of violent random input keep every cell finite and ≥ 0 (resets = 0)', bad2 === 0 && W.resets === resets, `${bad2} bad, resets ${W.resets - resets}, dt ${dt}`)
    worldReset(W)
  }

  // ── the card ──
  const card = pondBoard.find(p => p.id === 'pond-flow') as WidgetPreset
  const frame = (t: number, extra: object = {}) => sampleLayers(withChrome(card)({ t, data: {}, ...extra }), card.grid, card.style, dot480)
  const key = (t: number, extra: object = {}) => JSON.stringify(frame(t, extra))
  {
    simReset(sim); worldReset(W)
    const f0 = frame(0), reds = f0.filter(d => d.color === dot480.dotActive).length
    const off = frame(9.1).filter(d => ![dot480.dotFaint, dot480.dotMid, dot480.dotIdle, dot480.value, dot480.dotActive].includes(d.color)).length
    assert('pond-flow: t = 0 draws the creatures (≥ 150 dots), one accent dot per creature (4 to 8), in the palette', f0.length >= 150 && reds >= 4 && reds <= 8 && off === 0, `${f0.length} dots, ${reds} accent, ${off} off-palette`)
    const ts = [0, 1.3, 7.7, 3600.2, 20], first = ts.map(t => key(t)), again = [...ts].reverse().map(t => key(t)).reverse()
    simReset(sim)
    assert('pond-flow: pristine is pure in t (0, 1.3, 7.7, 3600.2, 20, any order, after a cold replay)', first.every((k, i) => k === again[i]) && key(7.7) === first[2])
    const still = key(30, { reducedMotion: true })
    assert('pond-flow: reduced motion holds one still at any t', still === key(3.2, { reducedMotion: true }))
    // frame budget, warm, pristine: one step a frame
    for (let i = 0; i < 6; i++) frame(2 + i / 18)
    const fr = medianLoaded(i => frame(3 + i / 18), 15)
    assert('pond-flow: frame (1 step + layers + sample) ≤ 4 ms median warm × load', fr.ms <= 4 * fr.load, fmtLoaded(fr))
    console.log(`  life: flow frame ${fmtLoaded(fr)}`)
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

/**
 * BLACK HOLE checks (#932, src/widgets/boards/gpu-hole*.ts, src/engine/astro/blackhole*.ts):
 * - Physics: the shadow's radius seen from far away is 3√3/2 rs (about 2.6), found by tracing rays; a far ray bends by
 *   the weak-field 2rs/b (and its second-order term); the exact bending matches the integrated orbit; the CPU's table
 *   and the GPU's step both stay within a small fraction of a card cell of the exact orbit over the disc.
 * - The picture: the shadow is black above the disc at every tilt; the disc shows over the top of the shadow and under it
 *   (the far side bent round); the side coming toward you is brighter; the one red sits only near the shadow (the ring
 *   and the gas falling in), and on the ring the ink yields to it.
 * - The CPU's JS is the IR: both programs value for value, at both densities, with and without a clump; the GPU's skips
 *   (the red's rays that can't reach it, the bending only on sky) change no value.
 * - The drift is a pure function of t and loops: t and t + LOOP draw the same frame, in any order.
 * - Input: a drag tips the disc toward face-on (down) and turns the view (sideways); the arrows step it; a tap drops a
 *   clump, so does a quick tap between two frames and the first tap on a thread where only the worker has drawn; Enter
 *   drops once; the clump shears into an arc and falls in; the view eases back to the drift and the card goes back to
 *   the worker. A t = 0 probe and pure draws change nothing.
 * - Reduced motion: a still; the arrows step the view, a tap drops a clump and the next taps step it in.
 * - The warm-up builds the lens table and the gas table in slices, each short, and changes no frame. Frame time on the
 *   CPU path (median × load) and against the board's plasma.
 * Called from verify (`holeChecks(assert)`); also alone: `node_modules/.bin/tsx scripts/gpu-hole.ts`.
 */
import { createHash } from 'node:crypto'
import '../src/engine/noise/ir'
import '../src/engine/astro/blackholeIR'
import { B_CRIT, deflection, lensReady, lensU, rayU } from '../src/engine/astro/blackhole'
import { irProgram } from '../src/engine/ir'
import type { Pointer } from '../src/engine/context'
import { sampleLayers, sampleLayersInto } from '../src/engine/sampler/gridSampler'
import { dot480 } from '../src/engine/theme/tokens'
import type { DotInstance } from '../src/engine/types'
import { withChrome, type WidgetContext } from '../src/widgets/types'
import { FALL, LOOP, STAGES, dataAt, driftAt, gpuHole as card, holeState, prepareHole, resetHole, setHoleView } from '../src/widgets/boards/gpu-hole'
import { frameOf, holeAt, holeFields } from '../src/widgets/boards/gpu-hole-cpu'
import { centres } from '../src/engine/sampler/cells'
import { SUB_ROWS } from '../src/widgets/boards/gpu-window'
import { gpuPlasma } from '../src/widgets/boards/gpu'
import { CR, EDGE_SRC, HOLE_SRC, SPAN, SPAN_Y, SR, UC, VC } from '../src/widgets/boards/gpu-hole-scene'
import { buildDisc, discReady } from '../src/engine/astro/disc'
import { fmtLoaded, medianLoaded } from './lib/load'

type Assert = (name: string, cond: boolean, detail?: string) => void
const draw = withChrome(card), pitch = card.grid.pitch ?? 2.25
const ctxOf = (t: number, extra: Partial<WidgetContext> = {}): WidgetContext => ({ t, grid: card.grid, ...extra, data: { ...card.defaults, ...extra.data } })
const frame = (t: number, extra: Partial<WidgetContext> = {}): DotInstance[] => sampleLayers(draw(ctxOf(t, extra)), card.grid, card.style, dot480)
const pure = (t: number, extra: Partial<WidgetContext> = {}) => sampleLayers(draw({ t, data: { ...card.defaults }, ...extra }), card.grid, card.style, dot480)
const hash = (d: DotInstance[]) => createHash('sha1').update(d.map(x => `${x.x.toFixed(3)},${x.y.toFixed(3)},${x.r.toFixed(3)},${x.opacity.toFixed(3)},${x.color}`).join(';')).digest('hex')
const lit = (d: DotInstance[]) => d.filter(x => x.r > 0 && x.opacity > 0)
const reds = (d: DotInstance[]) => lit(d).filter(x => x.color === dot480.dotActive)
const ptr = (id: number, x: number, y: number, tDown: number, o: Partial<Pointer> = {}): Pointer => ({ id, x, y, inside: true, down: true, tDown, tUp: 0, vx: 0, vy: 0, pressure: .5, ...o })
/** Screen position (rs from the hole, rolled so the disc's plane is level, y up) of a dot in card px. */
const screen = (d: DotInstance): [number, number] => {
  const x0 = ((d.x / pitch - .5) / 143 - UC) * SPAN, y0 = (VC - (d.y / pitch - .5 - 10) / (SUB_ROWS - 1)) * SPAN_Y
  return [CR * x0 + SR * y0, CR * y0 - SR * x0]
}
/** Where a clump's centre is after `age` s, dropped at radius r0 (the programs' `r1`). */
const clumpR = (age: number, r0: number) => frameOf(0, { turn: 0, k1g: age, k1r: r0, k1p: 0 }).r1
/** Clocked frames from t0 to t1 at 24 fps; `at(t)` adds input to a frame. */
function run(t0: number, t1: number, at: (t: number) => Partial<WidgetContext> = () => ({})) {
  for (let t = t0; t <= t1 + 1e-9; t += 1 / 24) draw(ctxOf(Math.round(t * 1e4) / 1e4, at(t)))
}

export function holeChecks(assert: Assert) {
  // ── physics ──
  {
    // the shadow: the largest b whose ray falls in, by bisection on the integrated orbit (3π of sweep is past any escape)
    const falls = (b: number) => rayU(b, 4 * Math.PI, .005) >= 1
    let lo = 2, hi = 3.2
    for (let i = 0; i < 30; i++) { const m = (lo + hi) / 2; if (falls(m)) lo = m; else hi = m }
    assert('hole: the shadow\'s radius seen from far away is 3√3/2 rs (traced)', Math.abs(lo - B_CRIT) < 2e-3 && Math.abs(lo - 2.598) < 3e-3, `${lo.toFixed(4)} rs traced, 3√3/2 = ${B_CRIT.toFixed(4)}`)
    const far = [100, 400, 2000].map(b => ({ b, d: deflection(b), weak: 2 / b, second: 2 / b + 15 * Math.PI / 16 / (b * b) }))
    assert('hole: a far ray bends by the weak-field 2rs/b (and its second-order term)', far.every(f => Math.abs(f.d / f.weak - 1) < 2.5 / f.b && Math.abs(f.d / f.second - 1) < 1e-3),
      far.map(f => `b ${f.b}: ${f.d.toExponential(4)} vs ${f.weak.toExponential(4)} (${f.second.toExponential(4)})`).join('; '))
    // the exact bending against the orbit integrated to its nearest point and doubled
    const turn = (b: number) => { let s = 0; const h = 1e-3; while (rayU(b, s + h, 1e-3) >= rayU(b, s, 1e-3) && s < 20) s += h; return 2 * s - Math.PI }
    const near = [2.7, 3.5, 6].map(b => ({ b, d: deflection(b), i: turn(b) }))
    assert('hole: the exact bending matches the traced orbit near the hole', near.every(n => Math.abs(n.d - n.i) < 5e-3), near.map(n => `b ${n.b}: ${n.d.toFixed(4)} vs ${n.i.toFixed(4)}`).join('; '))
    // table (CPU) and RK4 at the GPU's step against the exact orbit, over rays that meet the disc
    let tab = 0, gpu = 0, seed = 7
    const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647)
    for (let i = 0; i < 6000; i++) {
      const b = rnd() * 16, p = rnd() * 2 * Math.PI, r = 1 / Math.max(rayU(b, p, .002), 1e-4)
      if (r < 3 || r > 14) continue
      tab = Math.max(tab, Math.abs(1 / Math.max(lensU(b, p), 1e-4) - r)); gpu = Math.max(gpu, Math.abs(1 / Math.max(rayU(b, p), 1e-4) - r))
    }
    const cell = SPAN / 143
    assert('hole: the CPU\'s table and the GPU\'s step stay within a fraction of a card cell of the exact orbit', tab < cell / 2 && gpu < cell / 8, `table ${tab.toFixed(3)} rs, GPU step ${gpu.toFixed(3)} rs, a cell ${cell.toFixed(3)} rs`)
  }

  // ── the CPU's JS is the IR ──
  {
    let worst = 0, seed = 11, n = 0
    const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647), out: [number, number] = [0, 0]
    for (const incl of [1.53, 1.375, .7, .3]) for (const [t, g] of [[0, -1], [3.3, 1.5], [61.7, 4.6]]) for (const hi of [0, 1]) {
      const data = { hi, incl, turn: t * .1 - 1, k1g: g, k1r: 7, k1p: .4 }
      const f = irProgram(HOLE_SRC, { mode: 'function' })({ t, data }), e = irProgram(EDGE_SRC, { mode: 'function' })({ t, data })
      for (let i = 0; i < 250; i++) {
        const u = rnd(), v = rnd() * .89
        holeAt(u, v, t, data, out); n++
        worst = Math.max(worst, Math.abs(out[0] - f(u, v)), Math.abs(out[1] - e(u, v)))
      }
    }
    assert('hole: the CPU\'s JS gives the IR\'s values (both programs, both densities, a clump or none)', worst < 1e-12, `worst |Δ| ${worst.toExponential(1)} over ${n} points`)
    // the GPU's skips (the red's rays that can't reach it take no lens steps, the bending only where every crossing
    // misses) change no value: the programs with every skip taken out give the same values
    const open = (s: string) => s.replace(/let lk = [^;]*;/, 'let lk = 1;').replace('bend(ms > .5 ? b : 0)', 'bend(b) * ms')
    let skip = 0
    const opened = open(HOLE_SRC) !== HOLE_SRC && open(EDGE_SRC) !== EDGE_SRC
    for (const incl of [1.53, 1.36, .9, .5]) for (const g of [-1, 5]) {
      const t = 4.2, data = { hi: 1, incl, turn: .7, k1g: g, k1r: 6, k1p: 1 }
      const progs = [HOLE_SRC, EDGE_SRC].map(s => [irProgram(s, { mode: 'function' })({ t, data }), irProgram(open(s), { mode: 'function' })({ t, data })])
      for (let i = 0; i < 700; i++) { const u = rnd(), v = rnd() * .89; for (const [a, b] of progs) skip = Math.max(skip, Math.abs(a(u, v) - b(u, v))) }
    }
    assert('hole: the GPU\'s skips change no value (both programs, four tilts, a clump or none)', opened && skip === 0, `worst |Δ| ${skip} over 11200 points`)
    // the lattice the sampler reads (`cells`, kept per tilt) is what the card's fields give there, worked out afresh
    let miss = 0
    for (const [incl, t] of [[1.36, 2], [1.36, 9.5], [.6, 4]]) {
      const data = { ...dataAt(t, false, 0), incl, turn: t * .1 }, { ink, edge } = holeFields(t, data)
      const ic = ink.cells!.data, ec = edge.cells!.data, us = centres(144), vs = centres(SUB_ROWS)
      for (let r = 0; r < SUB_ROWS; r += 3) for (let c = 0; c < 144; c += 2) {
        const k = r * 144 + c, [a, b] = vs[r] * (SUB_ROWS - 1) <= 119.5 ? holeAt(us[c], vs[r], t, data, out) : [0, 0]
        if (ic[k] !== a || ec[k] !== b || ink(us[c], vs[r]) !== a || edge(us[c], vs[r]) !== b) miss++
      }
    }
    assert('hole: the cells the sampler reads are the fields\' own values (fresh, three frames, two tilts)', miss === 0, `${miss} cells differ`)
  }

  // ── the picture ──
  resetHole()
  {
    const bad: string[] = []
    for (const incl of [1.53, 1.36, .5]) {
      resetHole(); setHoleView(incl, .3, 3)
      const d = lit(pure(3)), at = d.map(x => ({ x, s: screen(x) }))
      // the upper half: the near side of the disc rightly crosses in front of the lower half
      const inShadow = at.filter(({ s }) => Math.hypot(s[0], s[1]) < 1.6 && s[1] > .3).length
      const above = at.filter(({ s }) => Math.abs(s[0]) < 1 && s[1] > 2.7 && s[1] < 8).length, below = at.filter(({ s }) => Math.abs(s[0]) < 1 && s[1] < -2.7 && s[1] > -8).length
      // the window shows 3.6 rs right of the hole: the near disc between 3 and 3.6 rs on each side
      const side = (sign: number) => at.filter(({ s }) => s[0] * sign > 3 && s[0] * sign < 3.6 && Math.abs(s[1]) < 1.2).reduce((n, { x }) => n + x.r * x.opacity, 0)
      if (inShadow) bad.push(`${incl}: ${inShadow} dots in the shadow's middle`)
      if (incl > 1.2 && (above < 3 || below < 3)) bad.push(`${incl}: disc over the top ${above}, under ${below}`)
      if (incl > 1.2 && !(side(-1) > 1.4 * side(1))) bad.push(`${incl}: approaching side ${side(-1).toFixed(1)} vs receding ${side(1).toFixed(1)}`)
      const stray = reds(d).filter(x => { const [sx, sy] = screen(x); return Math.hypot(sx, sy) > 7 })
      if (stray.length || !reds(d).length) bad.push(`${incl}: ${reds(d).length} red, ${stray.length} far from the inner edge`)
    }
    assert('hole: a black shadow, the far side over the top and under it, the near side brighter, red only near the shadow', !bad.length, bad.join('; ') || 'at three tilts')
    resetHole(); setHoleView(1.375, .42, 3)
    const d = lit(pure(3)), share = reds(d).length / Math.max(1, d.length)
    assert('hole: the red stays a small share of the card (≤ 15% of lit dots)', share <= .15, `${(share * 100).toFixed(1)}%`)
    // on the ring red wins: where the ring is red, no ink dot sits in the same cell
    const key = (x: DotInstance) => `${x.x.toFixed(2)},${x.y.toFixed(2)}`, inks = new Set(d.filter(x => x.color !== dot480.dotActive).map(key))
    const ring = reds(d).filter(x => Math.abs(Math.hypot(...screen(x)) - B_CRIT) < .07), both = ring.filter(x => inks.has(key(x))).length
    assert('hole: on the ring red wins (no ink dot where the ring is red)', ring.length > 50 && both === 0, `${ring.length} red ring cells, ${both} with ink too`)
  }
  resetHole()

  // ── the drift: pure in t and seamless ──
  {
    const a = hash(pure(17.3)), b = hash(pure(17.3 + LOOP)), c = hash(pure(5)), a2 = hash(pure(17.3))
    const d0 = driftAt(0), d1 = driftAt(LOOP)
    assert('hole: the drift is a pure function of t and loops every LOOP s', a === b && a === a2 && a !== c && Math.abs(d0.incl - d1.incl) < 1e-9, `t 17.3 ${a === b ? '=' : '≠'} t ${17.3 + LOOP}`)
  }

  // ── input ──
  const wrong: string[] = []
  {
    resetHole()
    draw(ctxOf(8))
    if (card.localState?.()) wrong.push('an idle frame keeps the card on the main thread')
    // a drag down and to the right: the disc tips toward face-on, the view turns
    const v0 = dataAt(8, false)
    draw(ctxOf(8.04, { pointers: [ptr(1, 70, 60, 8.04)], pressed: 'drop' }))
    for (let i = 1; i <= 10; i++) draw(ctxOf(8.04 + i / 24, { pointers: [ptr(1, 70 + i * 2, 60 + i * 3, 8.04)], pressed: 'drop' }))
    const v1 = dataAt(8.5, false)
    if (!(v1.incl < v0.incl - .2)) wrong.push(`a drag down tips ${v0.incl.toFixed(2)} → ${v1.incl.toFixed(2)}`)
    if (!(Math.abs(v1.turn - v0.turn) > .5)) wrong.push(`a drag sideways turns ${v0.turn.toFixed(2)} → ${v1.turn.toFixed(2)}`)
    if (holeState().clumps.length) wrong.push('a drag drops a clump')
    if (!card.localState?.()) wrong.push('a dragged view goes back to the worker at once')
    draw(ctxOf(8.54, { pointers: [ptr(1, 90, 90, 8.04, { down: false, up: true, tUp: 8.52 })] }))
    // let go: it eases back to the drift, then the worker has it again
    run(8.6, 40)
    const back = dataAt(40, false), dr = driftAt(40)
    if (Math.abs(back.incl - dr.incl) > 1e-3 || Math.abs(back.turn - dr.turn) > 1e-3) wrong.push(`after letting go the view is ${back.incl.toFixed(3)}/${back.turn.toFixed(3)}, the drift ${dr.incl.toFixed(3)}/${dr.turn.toFixed(3)}`)
    if (card.localState?.()) wrong.push('a settled view stays on the main thread')
    // a tap drops a clump where it lands; it shears into an arc and falls in
    resetHole()
    draw(ctxOf(9, { pointers: [ptr(2, 40, 70, 9)], pressed: 'drop' }))
    draw(ctxOf(9.1, { pointers: [ptr(2, 40, 70, 9, { down: false, up: true, tUp: 9.08 })] }))
    const c = holeState().clumps
    if (c.length !== 1 || c[0].t0 !== 9.1) wrong.push(`a tap drops ${c.length} clumps`)
    if (!card.localState?.()) wrong.push('a clump goes back to the worker')
    if (c[0]) {
      const a = clumpR(.5, c[0].r0), b = clumpR(FALL * .6, c[0].r0), z = clumpR(FALL, c[0].r0)
      if (!(a > b && b > z && z < 3)) wrong.push(`the clump falls ${a.toFixed(2)} → ${b.toFixed(2)} → ${z.toFixed(2)}`)
    }
    run(9.15, 9.1 + FALL + .2)
    if (holeState().clumps.length) wrong.push('a clump outlives its fall')
    // a quick tap between two frames, on this thread's first frame (the worker drew the rest)
    resetHole()
    draw(ctxOf(9, { pointers: [ptr(3, 60, 80, 8.97, { down: false, up: true, tUp: 8.99 })] }))
    if (holeState().clumps.length !== 1) wrong.push('a quick tap on this thread\'s first frame is lost')
    // a tap held over this thread's first frame, let go on the next
    resetHole()
    draw(ctxOf(9, { pointers: [ptr(4, 60, 80, 8.98)], pressed: 'drop' }))
    draw(ctxOf(9.04, { pointers: [ptr(4, 60, 80, 8.98, { down: false, up: true, tUp: 9.02 })] }))
    if (holeState().clumps.length !== 1) wrong.push('a tap held over this thread\'s first frame is lost')
    // Enter: once, a held key doesn't drop again; a caller drawing the button down without focus is no press
    resetHole()
    draw(ctxOf(10)); draw(ctxOf(10.04, { data: { drop: 1 }, focus: 'drop' })); draw(ctxOf(10.08, { data: { drop: 1 }, focus: 'drop' }))
    if (holeState().clumps.length !== 1) wrong.push(`Enter drops ${holeState().clumps.length}`)
    resetHole()
    draw(ctxOf(10)); draw(ctxOf(10.04, { data: { drop: 1 } }))
    if (holeState().clumps.length) wrong.push('a caller drawing the button down (no focus, no press) drops')
    // the arrows: Right turns, Up tips toward edge-on
    resetHole()
    draw(ctxOf(11)); const k0 = dataAt(11, false)
    draw(ctxOf(11.04, { data: { vx: .5 + 1 / 24 }, focus: 'vx' })); const k1 = dataAt(11.04, false)
    draw(ctxOf(11.08, { data: { vx: .5 + 1 / 24, vy: .5 - 1 / 24 }, focus: 'vx' })); const k2 = dataAt(11.08, false)
    if (!(k1.turn > k0.turn + .2) || !(k2.incl < k1.incl - .05)) wrong.push(`arrows: turn ${k0.turn.toFixed(2)} → ${k1.turn.toFixed(2)}, tilt ${k1.incl.toFixed(2)} → ${k2.incl.toFixed(2)}`)
    // a t = 0 probe while the clock runs, and pure draws
    const before = JSON.stringify(holeState())
    draw(ctxOf(0, { data: { vx: .5 + 1 / 24, vy: .5 - 1 / 24 } }))
    if (JSON.stringify(holeState()) !== before) wrong.push('a t = 0 probe changes the state')
    pure(0); pure(11.2, { pointers: [ptr(5, 50, 50, 11.1, { down: false, up: true, tUp: 11.15 })] })
    if (JSON.stringify(holeState()) !== before) wrong.push('a pure draw changes the state')
  }
  resetHole()
  assert('hole: drag tilts and turns, arrows step, taps (quick, first after the worker) and Enter drop a clump that falls in, it eases back, probes and pure draws change nothing', !wrong.length, wrong.join('; ') || 'all as they should')

  // ── reduced motion ──
  {
    const rm = (t: number, extra: Partial<WidgetContext> = {}) => ctxOf(t, { reducedMotion: true, ...extra })
    resetHole()
    const s0 = hash(sampleLayers(draw(rm(0)), card.grid, card.style, dot480)), s1 = hash(sampleLayers(draw(rm(7.3)), card.grid, card.style, dot480))
    draw(rm(0, { data: { vx: .5 + 1 / 24 }, focus: 'vx' }))
    const turned = hash(sampleLayers(draw(rm(0, { data: { vx: .5 + 1 / 24 } })), card.grid, card.style, dot480))
    const tap = (t: number) => { draw(rm(t, { pointers: [ptr(9, 40, 70, t)], pressed: 'drop' })); draw(rm(t + .05, { pointers: [ptr(9, 40, 70, t, { down: false, up: true, tUp: t + .04 })] })) }
    tap(1); const st1 = holeState(); tap(2); const st2 = holeState()
    const steps = [st1.clumps.length, st1.stage, st2.clumps.length, st2.stage]
    assert('hole: reduced motion is a still; the arrows step the view, a tap drops a clump, the next steps it in',
      s0 === s1 && turned !== s0 && steps.join() === '1,0,1,1' && STAGES.length > 2, `still ${s0 === s1}, turned ${turned !== s0}, clumps/stage ${steps.join()}`)
  }
  resetHole()

  // ── warm-up and frame time ──
  {
    const before = hash(pure(30.4)), run1 = prepareHole()
    const again = prepareHole()
    assert('hole: the warm-up builds the lens and gas tables (or they are done) and leaves the frame as it was', (!run1 || run1.step !== undefined) && again === undefined && lensReady() && discReady() && hash(pure(30.4)) === before, run1 ? 'ran' : 'tables already built')
    // each warm slice is short: 8 rows of the gas table, timed × load (≤ 12 ms here is well under 50 ms at 4× throttling)
    buildDisc(0, 'full'); buildDisc(0, 'cpu') // start the CPU table over
    const slice = medianLoaded(() => buildDisc(8, 'cpu'), 16)
    assert('hole: a warm-up slice of the gas table (8 of its rows) takes ≤ 12 ms (median × load)', slice.ms <= 12 * slice.load && discReady(), fmtLoaded(slice))
  }
  for (let i = 0; i < 12; i++) frame(i * .21)
  const r = medianLoaded(i => sampleLayersInto(draw(ctxOf(4 + i * .37)), card.grid, card.style, dot480), 15)
  assert('hole: a CPU frame (layers + sample, no WebGL2) in ≤ 16 ms (median, warm × load)', r.ms <= 16 * r.load, fmtLoaded(r))
  // the same frame against the board's plasma, interleaved so both see the same load: the gas is read twice per crossing
  // (two flow copies) and folded back to front, so the CPU path costs a little over twice the plasma
  const plasma = withChrome(gpuPlasma), ms: [number[], number[]] = [[], []]
  for (let i = 0; i < 30; i++) {
    let a = performance.now(); sampleLayersInto(draw(ctxOf(40 + i * .37)), card.grid, card.style, dot480); ms[0].push(performance.now() - a)
    a = performance.now(); sampleLayersInto(plasma({ t: 40 + i * .37, grid: gpuPlasma.grid, data: { ...gpuPlasma.defaults } }), gpuPlasma.grid, gpuPlasma.style, dot480); ms[1].push(performance.now() - a)
  }
  const p10 = (xs: number[]) => [...xs].sort((x, y) => x - y)[3], ratio = p10(ms[0]) / p10(ms[1])
  assert('hole: a CPU frame costs at most 2.8× the plasma\'s (interleaved, 10th percentile)', ratio <= 2.8, `${p10(ms[0]).toFixed(2)} vs ${p10(ms[1]).toFixed(2)} ms, ${ratio.toFixed(2)}×`)
  resetHole()
}

const self = process.argv[1]?.replace(/\\/g, '/')
if (self && import.meta.url.endsWith(self.split('/').slice(-2).join('/'))) {
  const { assert, done } = (await import('./lib/check')).checker('hole')
  holeChecks(assert)
  done()
}

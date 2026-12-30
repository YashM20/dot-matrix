/**
 * BLACK HOLE checks (#932, src/widgets/boards/gpu-hole*.ts, src/engine/astro/blackhole*.ts):
 * - Physics: the shadow's radius seen from far away is 3√3/2 rs (about 2.6), found by tracing rays; a far ray bends by
 *   the weak-field 2rs/b (and its second-order term); the exact bending matches the integrated orbit; the CPU's table
 *   and the GPU's step both stay within a small fraction of a card cell of the exact orbit over the disc.
 * - The picture: the shadow is black above the disc at every tilt; the disc shows over the top of the shadow and under it
 *   (the far side bent round); the side coming toward you is brighter; the one red sits only on the disc's inner edge.
 * - The CPU's JS is the IR: both programs value for value (filter off), and the filter only touches the ring of light at
 *   the shadow.
 * - The drift is a pure function of t and loops: t and t + LOOP draw the same frame, in any order.
 * - Input: a drag tips the disc toward face-on (down) and turns the view (sideways); the arrows step it; a tap drops a
 *   clump, so does a quick tap between two frames and the first tap on a thread where only the worker has drawn; Enter
 *   drops once; the clump shears into an arc and falls in; the view eases back to the drift and the card goes back to
 *   the worker. A t = 0 probe and pure draws change nothing.
 * - Reduced motion: a still; the arrows step the view, a tap drops a clump and the next taps step it in.
 * - The warm-up builds the lens table in slices and changes no frame. Frame time on the CPU path ≤ 4 ms (median × load).
 * Called from verify (`holeChecks(assert)`); also alone: `node_modules/.bin/tsx scripts/gpu-hole.ts`.
 */
import { createHash } from 'node:crypto'
import '../src/engine/noise/ir'
import '../src/engine/astro/blackholeIR'
import { B_CRIT, deflection, lensU, rayU } from '../src/engine/astro/blackhole'
import { irProgram } from '../src/engine/ir'
import type { Pointer } from '../src/engine/context'
import { sampleLayers, sampleLayersInto } from '../src/engine/sampler/gridSampler'
import { dot480 } from '../src/engine/theme/tokens'
import type { DotInstance } from '../src/engine/types'
import { withChrome, type WidgetContext } from '../src/widgets/types'
import { CPU_OCT, FALL, LOOP, STAGES, clumpAt, dataAt, driftAt, gpuHole as card, holeState, prepareHole, resetHole, setHoleView } from '../src/widgets/boards/gpu-hole'
import { holeAt, holeFields } from '../src/widgets/boards/gpu-hole-cpu'
import { centres } from '../src/engine/sampler/cells'
import { SUB_ROWS } from '../src/widgets/boards/gpu-window'
import { gpuPlasma } from '../src/widgets/boards/gpu'
import { CY, EDGE_SRC, HOLE_SRC, RED_R, SPAN, SPAN_Y } from '../src/widgets/boards/gpu-hole-scene'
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
/** Screen position (rs, y up) of a dot in card px. */
const screen = (d: DotInstance): [number, number] => { const col = d.x / pitch - .5, row = d.y / pitch - .5 - 10; return [(col / 143 - .5) * SPAN, (CY - row / 133) * SPAN_Y] }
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
    let worst = 0, touched = 0, far = 0, seed = 11
    const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647), out: [number, number] = [0, 0], aa: [number, number] = [0, 0]
    for (const incl of [1.53, 1.3, .7, .3]) for (const t of [0, 3.3, 61.7]) {
      const data = { ...dataAt(t, false), oct: CPU_OCT, incl, turn: t * .1 - 1, k1g: 1.5, k1r: 7, k1p: .4 }
      const f = irProgram(HOLE_SRC, { mode: 'function' })({ t, data }), e = irProgram(EDGE_SRC, { mode: 'function' })({ t, data })
      for (let i = 0; i < 1500; i++) {
        const u = rnd(), v = rnd() * .89
        holeAt(u, v, t, data, out); holeAt(u, v, t, data, aa, true)
        worst = Math.max(worst, Math.abs(out[0] - f(u, v)), Math.abs(out[1] - e(u, v)))
        if (aa[0] !== out[0] || aa[1] !== out[1]) { touched++; if (Math.hypot((u - .5) * SPAN, (CY - v) * SPAN_Y) > 4.6) far++ }
      }
    }
    assert('hole: the CPU\'s JS gives the IR\'s values (both programs)', worst < 1e-12, `worst |Δ| ${worst.toExponential(1)} over 18000 points`)
    assert('hole: the CPU\'s ring filter only touches the ring at the shadow', far === 0 && touched > 0, `${touched} points filtered, ${far} away from the shadow`)
    // the GPU's skips (a crossing whose light can't show takes no steps, a miss one octave, the bending only on sky)
    // change no value: the programs with every skip taken out give the same values
    const open = (s: string) => s.replace(/lens\(b, p \* [^;]*\);/, 'lens(b, p);').replace('let oct = hit > 0 ? data.oct : 1;', 'let oct = data.oct;').replace('bend(disc < 0 ? b : 0)', 'bend(b)')
    let skip = 0
    const opened = open(HOLE_SRC) !== HOLE_SRC && open(EDGE_SRC) !== EDGE_SRC && !open(HOLE_SRC).includes('look') && open(EDGE_SRC).includes('lens(b, p);')
    for (const incl of [1.53, 1.36, .9, .5]) {
      const t = 4.2, data = { ...dataAt(t, false), incl, turn: .7, k1g: 1, k1r: 6, k1p: 1 }
      const progs = [HOLE_SRC, EDGE_SRC].map(s => [irProgram(s, { mode: 'function' })({ t, data }), irProgram(open(s), { mode: 'function' })({ t, data })])
      for (let i = 0; i < 1500; i++) { const u = rnd(), v = rnd() * .89; for (const [a, b] of progs) skip = Math.max(skip, Math.abs(a(u, v) - b(u, v))) }
    }
    assert('hole: the GPU\'s skips change no value (both programs, four tilts)', opened && skip === 0, `worst |Δ| ${skip} over 12000 points`)
    // thin near gas is see-through (#939): where the near crossing gives little light, the far image adds to it; where
    // the near gas is dense, nothing shows through
    const nearOnly = irProgram(HOLE_SRC.replace('for k in 0..2', 'for k in 0..1').replace(/out \* \(out > [\d.]+\)$/, 'disc'), { mode: 'function', raw: true })
    const whole = irProgram(HOLE_SRC.replace(/out \* \(out > [\d.]+\)$/, 'disc'), { mode: 'function', raw: true })
    let through = 0, leak = 0
    for (const incl of [1.36, 1.05]) {
      const t = 3, data = { ...dataAt(t, false), incl, turn: .3 }, a = nearOnly({ t, data }), w = whole({ t, data })
      for (let r = 0; r < 120; r++) for (let c = 0; c < 144; c++) {
        const u = c / 143, v = r / (SUB_ROWS - 1), n = a(u, v), o = w(u, v)
        if (n >= 0 && n < .1 && o > n + .05) through++
        if (n > .98 && o > n + 1e-3) leak++
      }
    }
    assert('hole: the far image shows through thin near gas and not through dense gas', through > 20 && leak === 0, `${through} cells lit through thin gas, ${leak} through dense gas`)
    // the lattice the sampler reads (`cells`, kept per tilt) is what the card's fields give there, worked out afresh
    let miss = 0
    for (const [incl, t] of [[1.36, 2], [1.36, 9.5], [.6, 4]]) {
      const data = { ...dataAt(t, false), oct: CPU_OCT, incl, turn: t * .1 }, { ink, edge } = holeFields(t, data)
      const ic = ink.cells!.data, ec = edge.cells!.data, us = centres(144), vs = centres(SUB_ROWS)
      for (let r = 0; r < SUB_ROWS; r += 3) for (let c = 0; c < 144; c += 2) {
        const k = r * 144 + c, [a, b] = vs[r] * (SUB_ROWS - 1) <= 119.5 ? holeAt(us[c], vs[r], t, data, out, true) : [0, 0]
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
      const side = (sign: number) => at.filter(({ s }) => s[0] * sign > 4 && s[0] * sign < 8 && Math.abs(s[1]) < 1.5).reduce((n, { x }) => n + x.r * x.opacity, 0)
      if (inShadow) bad.push(`${incl}: ${inShadow} dots in the shadow's middle`)
      if (incl > 1.2 && (above < 3 || below < 3)) bad.push(`${incl}: disc over the top ${above}, under ${below}`)
      if (incl > 1.2 && !(side(-1) > 1.4 * side(1))) bad.push(`${incl}: approaching side ${side(-1).toFixed(1)} vs receding ${side(1).toFixed(1)}`)
      const stray = reds(d).filter(x => { const [sx, sy] = screen(x); return Math.hypot(sx, sy) > 7 })
      if (stray.length || !reds(d).length) bad.push(`${incl}: ${reds(d).length} red, ${stray.length} far from the inner edge`)
    }
    assert('hole: a black shadow, the far side over the top and under it, the near side brighter, red only on the inner edge', !bad.length, bad.join('; ') || 'at three tilts')
    // red is the inner edge: every red value comes from a disc crossing inside RED_R (the programs say so; the dots agree)
    resetHole(); setHoleView(1.36, .3, 3)
    const share = reds(pure(3)).length / Math.max(1, lit(pure(3)).length)
    assert('hole: the red stays a small share of the card (≤ 8% of lit dots)', share <= .08 && RED_R < 4, `${(share * 100).toFixed(1)}%`)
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
      const a = clumpAt(c[0], .5), b = clumpAt(c[0], FALL * .6), z = clumpAt(c[0], FALL)
      if (!(a.r > b.r && b.r > z.r && z.r < 3)) wrong.push(`the clump falls ${a.r.toFixed(2)} → ${b.r.toFixed(2)} → ${z.r.toFixed(2)}`)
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
    assert('hole: the warm-up builds the lens table in slices (or is done) and leaves the frame as it was', (!run1 || run1.step !== undefined) && again === undefined && hash(pure(30.4)) === before, run1 ? 'ran' : 'table already built')
  }
  for (let i = 0; i < 12; i++) frame(i * .21)
  const r = medianLoaded(i => sampleLayersInto(draw(ctxOf(4 + i * .37)), card.grid, card.style, dot480), 15)
  assert('hole: a CPU frame (layers + sample, no WebGL2) in ≤ 4 ms (median, warm × load)', r.ms <= 4 * r.load, fmtLoaded(r))
  // the same frame against the board's plasma, interleaved so both see the same load: the CPU path costs about as much
  const plasma = withChrome(gpuPlasma), ms: [number[], number[]] = [[], []]
  for (let i = 0; i < 30; i++) {
    let a = performance.now(); sampleLayersInto(draw(ctxOf(40 + i * .37)), card.grid, card.style, dot480); ms[0].push(performance.now() - a)
    a = performance.now(); sampleLayersInto(plasma({ t: 40 + i * .37, grid: gpuPlasma.grid, data: { ...gpuPlasma.defaults } }), gpuPlasma.grid, gpuPlasma.style, dot480); ms[1].push(performance.now() - a)
  }
  const p10 = (xs: number[]) => [...xs].sort((x, y) => x - y)[3], ratio = p10(ms[0]) / p10(ms[1])
  assert('hole: a CPU frame costs at most 1.6× the plasma\'s (interleaved, 10th percentile)', ratio <= 1.6, `${p10(ms[0]).toFixed(2)} vs ${p10(ms[1]).toFixed(2)} ms, ${ratio.toFixed(2)}×`)
  resetHole()
}

const self = process.argv[1]?.replace(/\\/g, '/')
if (self && import.meta.url.endsWith(self.split('/').slice(-2).join('/'))) {
  const { assert, done } = (await import('./lib/check')).checker('hole')
  holeChecks(assert)
  done()
}

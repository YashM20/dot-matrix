/**
 * CLOUD CHAMBER checks (#915, src/widgets/boards/scope-chamber*.ts):
 * - Physics: the radius is p / (0.3 q B) (1 GeV/c in 1 T is 3.34 m), a traced track starts on that circle, twice the
 *   field halves it and twice the momentum doubles it; energy loss tightens the spiral (its curvature only grows and
 *   ends well past where it began); the field's sign, or the charge's, turns the curl the other way (a mirror image);
 *   an alpha's range follows Geiger's rule; a muon crosses the window straight; an electron's droplets close up as it slows.
 * - The three kinds read apart: a short dense alpha stub, a sparse electron that turns, a long straight sparse muon.
 * - The one red: red cells only while some track is under 1.45 s old, and always while a fresh one is forming.
 * - The loop is seamless (t and t + LOOP draw the same dots) and a pure function of t; the fog has no lone specks.
 * - Input: drag up raises the field, the arrow keys step it, a tap drops a source, Enter drops one, a hold (pointer or
 *   key) sweeps the fog and it grows back. A tap that came and went between frames counts, also as this thread's first
 *   frame after the worker drew all the others, and so does a press seen held on that first frame. Left alone, the
 *   card hands back to the loop. A t = 0 probe and a pure draw change nothing.
 * - Reduced motion: a still with a red track in it; a tap adds a source and a track.
 * - The worker build draws the loop as this thread does and never reads input.
 * - Frame time: layers + sample ≤ 4 ms (median, warm × load), the loop and a busy visitor frame.
 * Called from verify.ts (`chamberChecks(assert)`); also alone: `node_modules/.bin/tsx scripts/scope-chamber.ts`.
 */
import { spawn } from 'node:child_process'
import { createHash } from 'node:crypto'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { sampleLayers } from '../src/engine/sampler/gridSampler'
import { dot480 } from '../src/engine/theme/tokens'
import type { Pointer } from '../src/engine/context'
import { withChrome, type WidgetContext } from '../src/widgets/types'
import { CHARGE, MASS, curvature, droplets, momentum, radius, trace, STRIDE } from '../src/widgets/boards/scope-chamber-physics'
import { LOOP, TONE, WIN, toneAt } from '../src/widgets/boards/scope-chamber-scene'
import { SCHEDULE, loopAges, loopDrops } from '../src/widgets/boards/scope-chamber-loop'
import { chamberState, resetChamber, scopeChamber as card } from '../src/widgets/boards/scope-chamber'
import { checker, type Assert } from './lib/check'
import { fmtLoaded, medianLoaded } from './lib/load'

const FILE = fileURLToPath(import.meta.url)
const draw = withChrome(card)
const ctxOf = (t: number, extra: Partial<WidgetContext> = {}): WidgetContext => ({ t, grid: card.grid, ...extra, data: { ...card.defaults, ...extra.data } })
const dots = (t: number, extra: Partial<WidgetContext> = {}) => sampleLayers(draw(ctxOf(t, extra)), card.grid, card.style, dot480)
const hash = (d: ReturnType<typeof dots>) => createHash('sha1').update(d.map(x => `${x.x.toFixed(2)},${x.y.toFixed(2)},${x.r.toFixed(3)},${x.opacity.toFixed(3)},${x.color}`).join(';')).digest('hex')
const P = (x: number, y: number, down: boolean, tDown: number, tUp: number, up = false, id = 1): Pointer => ({ id, x, y, inside: true, down, tDown, tUp, vx: 0, vy: 0, pressure: .5, up })
const BIG: [number, number, number, number] = [-1e5, -1e5, 1e5, 1e5]
const near = (a: number, b: number, tol: number) => Math.abs(a - b) <= tol * Math.abs(b)

function physics(assert: Assert) {
  // r = p / (0.3 q B): 1 GeV/c in 1 T is 3.3356 m, 4803.3 cells of 100/144 mm
  assert('chamber: radius is p / (0.3 q B)', near(radius(1, 1000, 1) * (100 / 144) / 1000, 3.3356, .001), `${(radius(1, 1000, 1) * (100 / 144) / 1000).toFixed(4)} m`)
  // a traced electron starts on that circle; twice the field halves it; twice the momentum doubles it
  const k0 = (T: number, B: number) => { const s = trace('electron', T, 0, 0, 0, B, { scatter: 0, box: BIG, every: .1 }); return (s[4].th - s[0].th) / (s[4].s - s[0].s) }
  const p = momentum(.08, MASS.electron), kA = k0(.08, .05), kB = k0(.08, .1), T2 = Math.sqrt((2 * p) ** 2 + MASS.electron ** 2) - MASS.electron, kC = k0(T2, .05)
  assert('chamber: a traced track starts on its circle; 2× field halves the radius, 2× momentum doubles it',
    near(kA, curvature(-1, p, .05), .03) && near(kB / kA, 2, .03) && near(kA / kC, 2, .03), `κ ${kA.toFixed(4)} vs ${curvature(-1, p, .05).toFixed(4)}, B×2 ${(kB / kA).toFixed(3)}, p×2 ${(kA / kC).toFixed(3)}`)
  // energy loss tightens the spiral: the curvature over each 5 cells only grows, and ends far above where it began
  const sp = trace('electron', .1, 0, 0, 0, .06, { scatter: 0, box: BIG, every: .5 }), ks: number[] = []
  for (let i = 10; i < sp.length; i += 10) ks.push(Math.abs((sp[i].th - sp[i - 10].th) / (sp[i].s - sp[i - 10].s)))
  const grows = ks.every((k, i) => i === 0 || k >= ks[i - 1] * .999)
  assert('chamber: energy loss tightens the spiral (curvature grows all the way, ending ≥ 2.5× its start)', grows && ks[ks.length - 1] >= 2.5 * ks[0], `${ks[0].toFixed(3)} → ${ks[ks.length - 1].toFixed(3)} /cell, monotone ${grows}`)
  // the field's sign (or the charge's) mirrors the curl
  const a = trace('electron', .07, 0, 0, 0, .06, { scatter: 0, box: BIG }), b = trace('electron', .07, 0, 0, 0, -.06, { scatter: 0, box: BIG }), c = trace('electron', .07, 0, 0, 0, .06, { scatter: 0, box: BIG, q: 1 })
  const mirror = a.length === b.length && a.every((s, i) => Math.abs(s.x - b[i].x) < 1e-9 && Math.abs(s.y + b[i].y) < 1e-9) && b.every((s, i) => Math.abs(s.y - c[i].y) < 1e-9)
  assert('chamber: flipping the field (or the charge) turns the curl the other way', mirror && a[a.length - 1].th < 0 && b[b.length - 1].th > 0, `turns ${a[a.length - 1].th.toFixed(2)} vs ${b[b.length - 1].th.toFixed(2)} rad`)
  // Geiger's rule for alphas in air, R = 0.318 T^1.5 cm; a muon crosses straight; an electron's droplets close up as it slows
  const ranges = [4, 5, 6].map(T => { const s = trace('alpha', T, 0, 0, 0, .06, { box: BIG }); return [s[s.length - 1].s * (100 / 144) / 10, .318 * T ** 1.5] })
  assert("chamber: an alpha's range follows Geiger's rule within 12 %", ranges.every(([r, g]) => near(r, g, .12)), ranges.map(([r, g]) => `${r.toFixed(2)}/${g.toFixed(2)} cm`).join(', '))
  const mu = trace('muon', 2000, 0, 72, 0, .15, { box: [-1, -1, 145, 145] })
  assert('chamber: a muon crosses the window straight (under 0.02 rad in the strongest field)', mu[mu.length - 1].s > 140 && Math.abs(mu[mu.length - 1].th) < .02, `${mu[mu.length - 1].th.toFixed(4)} rad over ${mu[mu.length - 1].s.toFixed(0)} cells`)
  const e = trace('electron', .1, 0, 0, 0, .06, { scatter: 0, box: BIG }), d = droplets('electron', e, 7), L = e[e.length - 1].s
  const along = (x: number, y: number) => e.reduce((best, s) => ((s.x - x) ** 2 + (s.y - y) ** 2 < best[0] ? [(s.x - x) ** 2 + (s.y - y) ** 2, s.s] : best), [Infinity, 0])[1]
  let first = 0, last = 0
  for (let j = 0; j < d.length; j += STRIDE) { const s = along(d[j], d[j + 1]); if (s < L * .25) first++; else if (s > L * .75) last++ }
  assert("chamber: an electron's droplets close up as it slows (last quarter ≥ 2× the first)", last >= 2 * first, `${first} → ${last}`)
  assert('chamber: the kinds carry their charges', CHARGE.alpha === 2 && CHARGE.electron === -1, '')
}

function kinds(assert: Assert) {
  const stat = (i: number) => {
    const s = SCHEDULE[i], d = loopDrops(i, .06), n = d.length / STRIDE
    const steps = trace(s.kind, s.T, s.x, s.y, (s.th * Math.PI) / 180, .06, { scatter: 0 }), len = steps[steps.length - 1].s, turn = Math.abs(steps[steps.length - 1].th - steps[0].th)
    return { kind: s.kind, len, per: n / len, turn }
  }
  const all = SCHEDULE.map((_, i) => stat(i)), by = (k: string) => all.filter(s => s.kind === k)
  const al = by('alpha'), el = by('electron'), mu = by('muon')
  const ok = al.every(s => s.len >= 25 && s.len <= 70 && s.per >= 4) && el.every(s => s.per <= 3 && s.turn >= Math.PI / 2) && mu.every(s => s.len >= 140 && s.per <= 2 && s.turn < .02)
  assert('chamber: the kinds read apart (alpha short and dense, electron sparse and turning, muon long, straight, sparse)', ok,
    `alpha ${Math.min(...al.map(s => s.len)).toFixed(0)}-${Math.max(...al.map(s => s.len)).toFixed(0)} cells at ≥ ${Math.min(...al.map(s => s.per)).toFixed(1)}/cell; electron ≤ ${Math.max(...el.map(s => s.per)).toFixed(1)}/cell turning ≥ ${Math.min(...el.map(s => s.turn)).toFixed(1)} rad; muon ≥ ${Math.min(...mu.map(s => s.len)).toFixed(0)} cells`)
}

function loop(assert: Assert) {
  resetChamber()
  const ts = [0, 1.3, 7.7, 16.1, 23.9], bad = ts.filter(t => hash(dots(t)) !== hash(dots(t + LOOP)))
  const order = hash(dots(9.4)); dots(3); dots(20)
  assert('chamber: the loop is seamless (t and t + LOOP draw the same) and a pure function of t', !bad.length && hash(dots(9.4)) === order, `differ at ${bad.join(', ') || 'none'}`)
  // red only while a track is young, and always while one forms in the window
  const wrong: string[] = []
  for (let t = 0; t < LOOP; t += .25) {
    dots(t)
    let red = 0, speck = 0
    for (let y = WIN.y0; y <= WIN.y1; y++) for (let x = 0; x < 144; x++) {
      const c = toneAt(x, y)
      if (c === TONE.RED || c === TONE.DIM) red++
      // a fog dot with no other lit cell within two cells is a lone speck
      if (c === TONE.FAINT || c === TONE.HAZE) { let n = 0; for (let j = -2; j <= 2 && !n; j++) for (let i = -2; i <= 2; i++) if ((i || j) && toneAt(x + i, y + j)) { n++; break } if (!n) speck++ }
    }
    const young = Math.min(...loopAges(t).map(a => a.age))
    if (red && young > 1.45) wrong.push(`red at ${t} (youngest ${young.toFixed(2)} s)`)
    if (!red && young > .2 && young < .6) wrong.push(`no red at ${t} (a track ${young.toFixed(2)} s old)`)
    if (speck) wrong.push(`${speck} lone fog specks at ${t}`)
  }
  assert('chamber: red only on a track forming now (under 1.45 s), always while one forms; no lone fog specks', !wrong.length, wrong.slice(0, 4).join('; ') || 'every quarter second of the loop')
}

function play(assert: Assert) {
  const wrong: string[] = [], lc = () => card.localState?.() === true
  // this thread's first frame, after the worker drew every other: a quick tap, a held press, nobody
  resetChamber(); dots(5, { pointers: [P(60, 60, false, 4.98, 5.01, true)] })
  if (!lc() || chamberState().sources !== 1) wrong.push('a quick tap on the first frame is lost')
  resetChamber(); dots(5, { pointers: [P(60, 60, true, 4.99, 0)] }); dots(5.04, { pointers: [P(60, 60, false, 4.99, 5.03, true)] })
  if (chamberState().sources !== 1) wrong.push('a press held on the first frame is lost')
  resetChamber(); dots(5); if (lc()) wrong.push('the first frame takes over with nobody there')
  // a drag up raises the field and drops nothing
  resetChamber(); dots(6, { pointers: [P(70, 80, true, 5.99, 0)] }); dots(6.05, { pointers: [P(70, 60, true, 5.99, 0)] }); dots(6.1, { pointers: [P(70, 40, true, 5.99, 0)] }); dots(6.15, { pointers: [P(70, 40, false, 5.99, 6.12, true)] })
  if (!(chamberState().B > .06 + .05) || chamberState().sources) wrong.push(`a drag up gives B ${chamberState().B.toFixed(3)}, sources ${chamberState().sources}`)
  // the arrow keys step it; Enter drops a source; a key held sweeps
  resetChamber(); dots(7); dots(7.05, { data: { field: 7 }, focus: 'field' })
  if (Math.abs(chamberState().B - .07) > 1e-9) wrong.push(`an arrow key gives B ${chamberState().B}`)
  resetChamber(); dots(7); dots(7.05, { data: { chamber: 1 }, focus: 'chamber' }); dots(7.1, { focus: 'chamber' })
  if (chamberState().sources !== 1) wrong.push('Enter drops no source')
  resetChamber(); for (let t = 8; t < 8.5; t += 1 / 24) dots(t, { data: { chamber: 1 }, focus: 'chamber' })
  if (!chamberState().sweep) wrong.push('a held key does not sweep')
  // a held pointer sweeps; the fog grows back after
  resetChamber(); for (let t = 9; t < 9.7; t += 1 / 24) dots(t, { pointers: [P(80, 70, true, 8.99, 0)] })
  const r = chamberState().sweep?.r ?? 0
  dots(9.72, { pointers: [P(80, 70, false, 8.99, 9.71, true)] })
  if (!(r > 20) || chamberState().sources) wrong.push(`a hold sweeps ${r.toFixed(0)} cells, sources ${chamberState().sources}`)
  for (let t = 9.7; t < 12.5; t += 1 / 24) dots(t)
  if (chamberState().sweep) wrong.push('the fog does not grow back')
  // left alone, the card hands back to the loop and draws it again
  resetChamber(); dots(6); dots(6.05, { data: { field: 9 }, focus: 'field' }); dots(6.1, { pointers: [P(30, 40, false, 6.06, 6.09, true)] })
  let t = 6.1
  for (; t < 30 && lc(); t += 1 / 24) dots(t)
  const back = hash(dots(t)); resetChamber()
  if (lc() || back !== hash(dots(t))) wrong.push(`no hand-back by ${t.toFixed(1)} s`)
  else if (t < 6.1 + 12 + 2) wrong.push(`handed back early, at ${t.toFixed(1)} s`)
  // a t = 0 probe and a pure draw change nothing
  resetChamber(); dots(6); dots(6.05, { data: { field: 9 }, focus: 'field' })
  const before = JSON.stringify(chamberState()); dots(0, { data: { field: 9 } }); for (let i = 0; i < 12; i++) draw({ t: i / 24, data: { ...card.defaults }, pure: true })
  if (JSON.stringify(chamberState()) !== before) wrong.push('a probe or a pure draw changed the state')
  resetChamber()
  assert('chamber: drag, keys, tap, Enter, hold and the hand-back work; first-frame taps count; probes and pure draws change nothing', !wrong.length, wrong.join('; ') || 'all')

  // reduced motion: a still with red in it, the same at any t; a tap adds a source and a track
  const rm = (t: number, extra: Partial<WidgetContext> = {}) => dots(t, { reducedMotion: true, ...extra })
  const s0 = rm(0), redOf = (d: typeof s0) => d.filter(x => x.color === dot480.dotActive).length
  const same = hash(s0) === hash(rm(7)), red0 = redOf(s0)
  rm(0, { pointers: [P(100, 60, false, 1, 1.05, true)] })
  const added = chamberState().still, red1 = redOf(rm(0))
  resetChamber()
  assert('chamber: reduced motion is a still with a red track; a tap adds one', same && red0 > 0 && added === 1 && red1 > red0, `same ${same}, red ${red0} → ${red1}, added ${added}`)
}

/** The loop's frames as the worker build draws them (the child) or this thread does. */
async function loopHashes(): Promise<string[]> {
  const { scopeChamber: p, chamberState: st } = await import('../src/widgets/boards/scope-chamber')
  const d = withChrome(p), out = [0, 1.3, 4.3, 11, 19.7].map(t => hash(sampleLayers(d({ t, data: { ...p.defaults }, grid: p.grid }), p.grid, p.style, dot480)))
  d({ t: 20, data: { ...p.defaults, chamber: 1 }, grid: p.grid, focus: 'chamber', pointers: [P(60, 60, false, 19.98, 19.99, true)] })
  return [...out, String(p.localState?.() === true || st().sources > 0)]
}
/** One fresh process's loop frames: with the worker's global set before any module loads, or without it (this file
 *  imports the card statically). Both fresh, so no other verify group's state can reach either side. */
function childRun(worker: boolean): Promise<string[]> {
  return new Promise((resolve, reject) => {
    const pre = worker ? ['--import', 'data:text/javascript,globalThis.WorkerGlobalScope=function WorkerGlobalScope(){}'] : []
    const proc = spawn(process.execPath, [...pre, '--import', 'tsx', FILE, '--child'], { stdio: ['ignore', 'pipe', 'inherit'] })
    let text = ''
    proc.stdout.on('data', (b: Buffer) => { text += b.toString() })
    proc.on('error', reject)
    proc.on('close', code => { try { resolve(JSON.parse(text.trim().split('\n').pop() ?? '')) } catch { reject(new Error(`scope-chamber child exited ${code}: ${text.slice(-300)}`)) } })
  })
}

export async function chamberChecks(assert: Assert) {
  physics(assert)
  kinds(assert)
  loop(assert)
  play(assert)
  const [worker, main] = await Promise.all([childRun(true), childRun(false)])
  assert('chamber: the worker build draws the loop as the main thread does and never reads input (the main thread does)',
    worker.slice(0, -1).every((h, i) => h === main[i]) && worker[worker.length - 1] === 'false' && main[main.length - 1] === 'true',
    `same ${worker.slice(0, -1).map((h, i) => h === main[i]).join(',')}, input worker ${worker[worker.length - 1]} main ${main[main.length - 1]}`)
  const r = medianLoaded(i => dots(1.5 + i * .37).length, 15)
  assert('chamber: a loop frame (layers + sample) in ≤ 4 ms (median, warm × load)', r.ms <= 4 * r.load, fmtLoaded(r))
  // a busy visitor frame: three sources and a sweep
  resetChamber()
  for (const [k, x] of [[0, 30], [1, 70], [2, 110]]) dots(5 + k * .05, { pointers: [P(x, 60, false, 4.9 + k * .05, 4.95 + k * .05, true, 10 + k)] })
  for (let t = 5.2; t < 9; t += 1 / 24) dots(t)
  for (let t = 9; t < 9.5; t += 1 / 24) dots(t, { pointers: [P(80, 100, true, 8.99, 0)] })
  const v = medianLoaded(i => dots(9.5 + i / 24, { pointers: [P(80, 100, true, 8.99, 0)] }).length, 15)
  resetChamber()
  assert('chamber: a busy visitor frame (three sources, a sweep) in ≤ 4 ms (median, warm × load)', v.ms <= 4 * v.load, fmtLoaded(v))
}

if (process.argv.includes('--child')) {
  console.log(JSON.stringify(await loopHashes()))
} else if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  const { assert, done } = checker('scope-chamber')
  await chamberChecks(assert)
  done('cloud chamber checks pass')
}

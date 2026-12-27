/**
 * DARKROOM checks (#917, src/widgets/boards/optics-darkroom*.ts):
 * - The attract loop is a pure function of t (any visit order), and seamless: t and t + one loop draw the same frame.
 * - The tones come up in order: nothing through the induction time, then the shadows, the mid-tones and the highlights,
 *   each on its own curve (when the shadows are half way the highlights have barely started), a little unevenly across
 *   the sheet, with the contrast still building near the end.
 * - Fog: past its time the print darkens, the highlights and the white border with it; a visitor's sheet left in fogs.
 * - Rocking (keys) develops faster and more evenly than leaving the tray still.
 * - Lifting: a tap lifts the print, a quick tap between two frames counts, so does the first tap on a thread where
 *   only the worker has drawn; Enter on the tray lifts once (a held key doesn't repeat); after the lift the next sheet
 *   slides in with the next scene, blank. A t = 0 probe changes nothing; `localState` is false until someone touches it.
 * - The one red: only the safelight's image on the developer, a small share of the card.
 * - The viewfinder's shutter puts the frame on the roll, and the darkroom's next sheet prints it, soft if it was unsharp.
 * - Reduced motion: a still; the arrows step the stages, a tap lifts, the next tap brings a blank sheet.
 * - The bake runs in small slices: one row of scene samples (or eleven of exposure) each, so the warm-up and the
 *   per-frame bake never hold the main thread (the page's TBT went over 50 ms when a slice was eight rows).
 * - The warm-up (`prepare`) bakes the prints and runs the frame's code once, in tasks of its own, and changes no frame.
 * - Frame time: layers + sample ≤ 4 ms (median, warm × load).
 * Called from verify (`darkroomChecks(assert)`); also alone: `node_modules/.bin/tsx scripts/optics-darkroom.ts`.
 */
import { createHash } from 'node:crypto'
import { sampleLayers, sampleLayersInto } from '../src/engine/sampler/gridSampler'
import { dot480 } from '../src/engine/theme/tokens'
import type { Pointer } from '../src/engine/context'
import type { DotInstance } from '../src/engine/types'
import { withChrome, type WidgetContext } from '../src/widgets/types'
import { STAGES, STILL_STAGE, blurOf, darkroomState, opticsDarkroom as card, prepareDarkroom, resetDarkroom, shotAt } from '../src/widgets/boards/optics-darkroom'
import { B, FOG_START, IH, IW, bakeStep, density, exposureMap, uAt, type Dev } from '../src/widgets/boards/optics-darkroom-print'
import { scenes } from '../src/widgets/boards/optics-scenes'
import { DEV0, DONE, LEAD, LIFT, NEXT, SEG, attractDev } from '../src/widgets/boards/optics-darkroom-loop'
import { LAMP } from '../src/widgets/boards/optics-darkroom-tray'
import { opticsViewfinder, resetOptics } from '../src/widgets/boards/optics'
import { roll } from '../src/widgets/boards/optics-roll'
import { fmtLoaded, medianLoaded } from './lib/load'

type Assert = (name: string, cond: boolean, detail?: string) => void
const draw = withChrome(card), pitch = card.grid.pitch ?? 2.25
/** The checks count seconds from a sheet going in: two loops on, less the loop's head start, on the board's clock (0 stays 0: a probe). */
const J = 2 * SEG - LEAD, clk = (t: number) => (t === 0 ? 0 : t + J)
const ctxOf = (t: number, extra: Partial<WidgetContext> = {}): WidgetContext => ({ t: clk(t), grid: card.grid, ...extra, data: { ...card.defaults, ...extra.data } })
const frame = (t: number, extra: Partial<WidgetContext> = {}): DotInstance[] => sampleLayers(draw(ctxOf(t, extra)), card.grid, card.style, dot480)
const pure = (t: number, extra: Partial<WidgetContext> = {}) => sampleLayers(draw({ t: clk(t), data: { ...card.defaults }, ...extra }), card.grid, card.style, dot480)
const hash = (d: DotInstance[]) => createHash('sha1').update(d.map(x => `${x.x.toFixed(3)},${x.y.toFixed(3)},${x.r.toFixed(3)},${x.color}`).join(';')).digest('hex')
const lit = (d: DotInstance[]) => d.filter(x => x.r > 0 && x.opacity > 0)
const reds = (d: DotInstance[]) => lit(d).filter(x => x.color === dot480.dotActive || x.color === dot480.dotActiveDim)
const ptr = (id: number, x: number, y: number, tDown: number, o: Partial<Pointer> = {}): Pointer => ({ id, x, y, inside: true, down: true, tDown: clk(tDown), tUp: 0, vx: 0, vy: 0, pressure: .5, ...o, ...(o.tUp && { tUp: clk(o.tUp) }) })
/** Clocked frames from t0 to t1 at 24 fps; `at(t)` adds input to a frame. */
function run(t0: number, t1: number, at: (t: number) => Partial<WidgetContext> = () => ({})) {
  for (let t = t0; t <= t1 + 1e-9; t += 1 / 24) draw(ctxOf(Math.round(t * 1e4) / 1e4, at(t)))
}

/** Mean density of the picture cells whose final density (at u = 1) lies in [lo, hi), and their spread. */
function band(dev: Dev, lo: number, hi: number): { mean: number; sd: number } {
  const E = exposureMap({ scene: 0, blur: 0 })
  let n = 0, s = 0, s2 = 0
  for (let j = 0; j < IH; j++) for (let i = 0; i < IW; i++) {
    const e = E[j * IW + i], want = density(1, e)
    if (want < lo || want >= hi) continue
    const d = density(uAt(dev, i + B, j + B), e)
    n++; s += d; s2 += d * d
  }
  const mean = s / Math.max(1, n)
  return { mean, sd: Math.sqrt(Math.max(0, s2 / Math.max(1, n) - mean * mean)) }
}

export function darkroomChecks(assert: Assert) {
  // ── attract purity and the wrap ──
  resetDarkroom()
  const ts = [.4, 3.1, 7.7, 12.5, 18.9, 21.3, 23.2]
  const fwd = ts.map(t => hash(frame(t)))
  const back = [...ts].reverse().map(t => { resetDarkroom(); return hash(frame(t)) }).reverse()
  assert('darkroom: the attract loop is a pure function of t (any visit order)', fwd.every((h, i) => h === back[i]))
  resetDarkroom()
  const wrap = [.5, 9.2, 19.4].every(t => hash(pure(t)) === hash(pure(t + 2 * SEG)))
  assert('darkroom: t and t + two loops draw the same frame (one print a loop, two scenes)', wrap)
  // across the wrap the tray goes on as it was: the frames either side of t = SEG differ in a few dots only
  const tray = (d: DotInstance[]) => new Map(d.filter(x => x.y > 10 * pitch && x.y < 130 * pitch).map(x => [`${x.x.toFixed(1)},${x.y.toFixed(1)}`, x.r]))
  const a = tray(pure(SEG - 1 / 120)), b = tray(pure(SEG))
  let moved = 0
  for (const [k, r] of a) if (Math.abs((b.get(k) ?? 0) - r) > .05) moved++
  assert('darkroom: the loop wraps seamlessly (the tray either side of the wrap differs in under 2% of its dots)', moved / a.size < .02, `${moved} of ${a.size}`)

  // the first thing a visitor sees is a picture: at the board clock's 0 the sheet lies in the tray, its shadows up
  const first = shotAt({ t: 0, data: { ...card.defaults } }), up0 = band(first.dev, .85, 1.01).mean
  assert('darkroom: the first frame already shows the picture coming up, never an empty tray or blank paper', first.print !== null && first.view.pose.lift === 0 && up0 > .4, `${first.stage}, shadows at ${up0.toFixed(2)}`)

  // ── the tones come up in order ──
  const SH_ = [.85, 1.01], MID = [.4, .6], HI = [.05, .2]
  const curve = (b: number[]) => { const out: number[] = []; for (let s = 0; s <= DONE + .01; s += .1) out.push(band(attractDev(s), b[0], b[1]).mean); return out }
  const cs = curve(SH_), cm = curve(MID), ch = curve(HI)
  const half = (c: number[]) => c.findIndex(v => v >= c[c.length - 1] / 2) / 10
  const ths = half(cs), thm = half(cm), thh = half(ch)
  assert('darkroom: the shadows come up first, then the mid-tones, then the highlights', ths < thm && thm < thh, `half way at ${ths.toFixed(1)} / ${thm.toFixed(1)} / ${thh.toFixed(1)} s`)
  const blank = [cs, cm, ch].every(c => c[Math.floor(DEV0 * 10)] < .005)
  assert('darkroom: nothing shows through the induction time', blank && ths > DEV0 + .5, `shadows half way at ${ths.toFixed(1)} s, developer from ${DEV0.toFixed(2)} s`)
  const k = Math.round(ths * 10), hiShare = ch[k] / ch[ch.length - 1]
  assert('darkroom: each tone on its own curve (highlights under 15% of theirs when the shadows are half way)', hiShare < .15, `${(hiShare * 100).toFixed(0)}%`)
  const mid = band(attractDev(thm), MID[0], MID[1])
  assert('darkroom: the sheet develops a little unevenly (the mid-tones spread while they come up)', mid.sd > .02, `sd ${mid.sd.toFixed(3)}`)
  const gap = (s: number) => band(attractDev(s), SH_[0], SH_[1]).mean - band(attractDev(s), HI[0], HI[1]).mean
  const late = timeAt(.7)
  assert('darkroom: the contrast still builds near the end (shadows against highlights)', gap(DONE) > gap(late) + .05, `${gap(late).toFixed(2)} at u .7, ${gap(DONE).toFixed(2)} done`)

  // ── fog ──
  const done = attractDev(DONE), fogged: Dev = { ...done, u: 3.2 }
  const hiD = band(fogged, HI[0], HI[1]).mean, border = density(uAt(fogged, 2, 2), 0), borderDone = density(uAt(done, 2, 2), 0)
  assert('darkroom: left too long the print fogs: highlights dark, the white border grey', hiD > .5 && border > .3 && borderDone < .02, `highlights ${hiD.toFixed(2)}, border ${border.toFixed(2)} (done ${borderDone.toFixed(2)})`)
  resetDarkroom()
  run(30, 30.1, t => (t > 30.05 ? { data: { rock: .125 }, focus: 'rock' } : {}))
  run(30.15, 95, () => ({ data: { rock: .125 } }))
  const left = shotAt(ctxOf(95, { data: { rock: .125 } }))
  assert('darkroom: the visitor\'s sheet, never lifted, fogs', left.stage === 'FOGGING' && left.dev.u > FOG_START + .5, `${left.stage}, u ${left.dev.u.toFixed(2)}`)

  // ── rocking ──
  const devAfter = (rocked: boolean) => {
    resetDarkroom()
    // the visitor takes the tray at 4 s in (a key press), then presses an arrow twice a second, or leaves it still
    run(4, 12, t => ({ data: { rock: rocked ? ((Math.floor((t - 4) * 2) + 1) * .125) % 1 : .125 }, focus: 'rock' }))
    return darkroomState().sheet!.dev
  }
  const still = devAfter(false), rocked = devAfter(true)
  assert('darkroom: rocking develops faster', rocked.u > still.u * 1.25, `u ${rocked.u.toFixed(3)} rocked, ${still.u.toFixed(3)} still`)
  assert('darkroom: rocking develops more evenly', rocked.spread / rocked.u < .8 * still.spread / still.u, `spread ${(rocked.spread / rocked.u).toFixed(2)} rocked, ${(still.spread / still.u).toFixed(2)} still`)

  // ── lifting ──
  const wrong: string[] = []
  resetDarkroom()
  draw(ctxOf(8))
  if (card.localState?.()) wrong.push('an idle frame keeps the card on the main thread')
  // a tap: down at 8.1, up at 8.2
  draw(ctxOf(8.1, { pointers: [ptr(1, 70, 70, 8.1)], pressed: 'lift' }))
  draw(ctxOf(8.2, { pointers: [ptr(1, 70, 70, 8.1, { down: false, up: true, tUp: 8.2 })] }))
  let st = darkroomState()
  if (st.sheet?.lift !== clk(8.2)) wrong.push(`a tap lifts at ${st.sheet?.lift}`)
  if (!card.localState?.()) wrong.push('a lifted sheet goes back to the worker')
  run(8.25, 8.2 + NEXT + 1.5)
  st = darkroomState()
  if (!st.sheet || st.sheet.lift !== null || st.sheet.print.scene !== 1 || st.sheet.dev.u !== 0) wrong.push(`after the lift the next sheet is ${JSON.stringify(st.sheet?.print)}, u ${st.sheet?.dev.u}`)
  // a quick tap (down and up between two frames), on this thread's first frame (the worker drew the rest)
  resetDarkroom()
  draw(ctxOf(9, { pointers: [ptr(2, 60, 80, 8.97, { down: false, up: true, tUp: 8.99 })] }))
  if (darkroomState().sheet?.lift !== clk(9)) wrong.push('a quick tap on this thread\'s first frame is lost')
  // a held tap on this thread's first frame, lifted on the next
  resetDarkroom()
  draw(ctxOf(9, { pointers: [ptr(3, 60, 80, 8.98)], pressed: 'lift' }))
  draw(ctxOf(9.04, { pointers: [ptr(3, 60, 80, 8.98, { down: false, up: true, tUp: 9.02 })] }))
  if (darkroomState().sheet?.lift !== clk(9.04)) wrong.push('a tap held over this thread\'s first frame is lost')
  // Enter on the tray: once, a held key doesn't lift again, a caller drawing the defaults is no press
  resetDarkroom()
  draw(ctxOf(10)); draw(ctxOf(10.04, { data: { lift: 1 }, focus: 'lift' })); draw(ctxOf(10.08, { data: { lift: 1 }, focus: 'lift' }))
  if (darkroomState().sheet?.lift !== clk(10.04)) wrong.push('Enter does not lift')
  resetDarkroom()
  draw(ctxOf(10)); draw(ctxOf(10.04, { data: { lift: 1 } }))
  if (darkroomState().own) wrong.push('a caller drawing the button up (no focus, no press) lifts')
  // the host's t = 0 probe while the clock runs
  resetDarkroom()
  run(5, 6, t => (t > 5.5 ? { data: { rock: .125 }, focus: 'rock' } : {}))
  const before = JSON.stringify(darkroomState())
  draw(ctxOf(0, { data: { rock: .125 } }))
  if (JSON.stringify(darkroomState()) !== before) wrong.push('a t = 0 probe changes the state')
  // a pure draw (an export from t = 0) changes nothing
  pure(0); pure(1.5)
  if (JSON.stringify(darkroomState()) !== before) wrong.push('a pure draw changes the state')
  resetDarkroom()
  assert('darkroom: taps, quick taps, the first tap after the worker, Enter, probes and pure draws', !wrong.length, wrong.join('; ') || 'all as they should')

  // ── the one red ──
  let stray = 0, share = 0, seen = 0
  const reach = 46 * .25 + 4 + 3.2
  for (let s = 0; s < SEG; s += .7) {
    const d = pure(s), r = reds(d)
    seen += r.length
    share = Math.max(share, r.length / Math.max(1, lit(d).length))
    for (const x of r) if (Math.abs(x.x / pitch - LAMP.x) > LAMP.hw + reach || Math.abs(x.y / pitch - LAMP.y) > LAMP.hh + reach) stray++
  }
  assert('darkroom: red only on the safelight\'s image in the developer', stray === 0 && seen > 0, `${stray} stray of ${seen}`)
  assert('darkroom: the red stays a small share of the card (≤ 4% of lit dots)', share <= .04, `${(share * 100).toFixed(1)}%`)

  // ── the viewfinder's frame on the next sheet ──
  resetDarkroom(); resetOptics()
  const vf = withChrome(opticsViewfinder), vctx = (t: number, extra: Partial<WidgetContext> = {}): WidgetContext => ({ t, grid: opticsViewfinder.grid, ...extra, data: { ...opticsViewfinder.defaults, ...extra.data } })
  vf(vctx(3)); vf(vctx(3.04, { data: { shutter: 1 }, focus: 'shutter' }))
  const shot = roll()[0]
  const next = shot ? shotAt({ t: SEG + 6, data: { ...card.defaults } }) : null
  assert('darkroom: the viewfinder\'s shutter puts the frame on the roll and the next sheet prints it',
    !!shot && !!next && next.print?.scene === shot.scene && next.print?.blur === blurOf(shot.d) && card.localState?.() === true,
    shot ? `scene ${shot.scene}, d ${shot.d.toFixed(2)}, printed ${JSON.stringify(next?.print)}` : 'no frame on the roll')
  assert('darkroom: an unsharp frame prints soft, a sharp one sharp', blurOf(.3) > 2 && blurOf(.01) === 0)
  resetDarkroom(); resetOptics()

  // ── reduced motion ──
  const rm = (t: number, extra: Partial<WidgetContext> = {}) => ctxOf(t, { reducedMotion: true, ...extra })
  const still0 = hash(sampleLayers(draw(rm(0)), card.grid, card.style, dot480)), still1 = hash(sampleLayers(draw(rm(7.3)), card.grid, card.style, dot480))
  const steps: string[] = []
  draw(rm(0, { data: { rock: .125 }, focus: 'rock' }))
  steps.push(`arrow ${darkroomState().stage}`)
  draw(rm(0, { data: { rock: .125, lift: 1 }, focus: 'lift' })); draw(rm(0, { data: { rock: .125, lift: 0 }, focus: 'lift' }))
  const up = darkroomState().up
  draw(rm(0, { data: { rock: .125, lift: 1 }, focus: 'lift' })); draw(rm(0, { data: { rock: .125, lift: 0 }, focus: 'lift' }))
  const fresh = darkroomState()
  assert('darkroom: reduced motion is a still; the arrows step the stages, a tap lifts, the next brings a blank sheet',
    still0 === still1 && steps[0] === `arrow ${STILL_STAGE + 1}` && up && !fresh.up && fresh.stage === 0 && STAGES[0] === 0,
    `${steps.join()}, lifted ${up}, then stage ${fresh.stage}`)
  resetDarkroom()

  // ── the attract print is done before it's lifted, and not fogged ──
  assert('darkroom: the attract print is done before the lift and lifted before it fogs', attractDev(DONE).u >= .99 && attractDev(LIFT).u < FOG_START - .1, `u ${attractDev(DONE).u.toFixed(2)} at done, ${attractDev(LIFT).u.toFixed(2)} at the lift`)

  // ── bake slices ──
  {
    let calls = 0, most = 0, slices = 0
    const k = scenes.length
    scenes.push({ ...scenes[0], luma: (x, y) => { calls++; return scenes[0].luma(x, y) } })
    for (const p of [{ scene: k, blur: 0 }, { scene: k, blur: 2.5 }]) for (let more = true; more; slices++) { calls = 0; more = bakeStep(p); most = Math.max(most, calls) }
    scenes.pop()
    assert('darkroom: the print bake runs one row of scene samples a slice', most <= IW * 9 && slices >= IH + 8, `${most} samples at most, ${slices} slices`)
  }
  // ── warm-up ──
  {
    resetDarkroom()
    const before = hash(pure(30.4)), run = prepareDarkroom({}, false, () => 30.4)
    let tasks = 0
    if (run) while (run.step()) tasks++
    const again = prepareDarkroom({}, false, () => 30.4)
    assert('darkroom: the warm-up bakes the prints, runs the frame\'s code once, and leaves the frame as it was', !!run && tasks >= 2 && again === undefined && hash(pure(30.4)) === before, `${tasks + 1} tasks, again ${again ? 'runs' : 'skipped'}`)
  }
  // ── frame time ──
  for (let i = 0; i < 20; i++) frame(i * .21)
  const r = medianLoaded(i => sampleLayersInto(draw(ctxOf(4 + i * .37)), card.grid, card.style, dot480), 15)
  assert('darkroom: a frame (layers + sample) in ≤ 4 ms (median, warm × load)', r.ms <= 4 * r.load, fmtLoaded(r))
  resetDarkroom()
}
/** The attract loop time at which its developer has done u. */
function timeAt(u: number): number { for (let s = 0; s < SEG; s += .05) if (attractDev(s).u >= u) return s; return SEG }

const self = process.argv[1]?.replace(/\\/g, '/')
if (self && import.meta.url.endsWith(self.split('/').slice(-2).join('/'))) {
  const { assert, done } = (await import('./lib/check')).checker('darkroom')
  darkroomChecks(assert)
  done()
}

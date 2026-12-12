/**
 * GALTON checks (#531, src/widgets/boards/charts-galton*.ts):
 * - The attract loop is a pure function of t (any visit order; t and t + a full cycle of seeds bit-equal). Every seed's
 *   run drops all 260 balls without filling a bin, and each run has red balls; at a full tilt either way (odds .3 and
 *   .7) every run still drops all 260 and lands before the hold.
 * - Swept paths: every ball, sampled every 2 ms of its flight, stays a peg-and-ball apart from every peg (it touches a
 *   peg only from above), stays inside its bin's walls on the way down, and lands after the ball below it.
 * - The one red: at most one red ball in any frame, and red only while a red ball flies or its count flashes.
 * - The bell: the exact shares sum to 1 and the drawn curve holds the run (260 within 2 %); a tilt moves its peak.
 * - The corner readouts stay clear of the pegs and the funnel, at their widest text.
 * - The count over a bin (picked, or a red ball's as it lands) is drawn whole at every pile height, the tallest late
 *   in a run too: no peg, divider, ball, curve dot or focus ring hides a cell of it (#697).
 * - Play: a tap drops a red ball that lands and flashes its count; a hold pours; a sideways drag tilts; Enter drops and
 *   a held key pours; hovering a bin reads it; a t = 0 probe changes nothing; 15 s idle hands back after the run.
 * - Probes (a frame with no grid: `describe()`, an export, the goldens): a press, then `describe()`, then the lift drops
 *   exactly one red ball; a hold or a held Space through `describe()` still pours, with no red; a drag through it drops
 *   nothing; a probe at t = 0 is the golden's t = 0 frame whatever the game, and a sweep of probes changes nothing. A
 *   touch left over from an unmounted card drops nothing, and a lift that lingers as `up` is one tap.
 * - X-ray frames (a grid, no pointers, or a time a second stale): a hold through them still pours with no red ball and
 *   the game stays; two frames well behind (the clock went back) start the board over. The tilt ring clears its
 *   neighbours.
 * - Reduced motion: one still of the finished bell; a drop runs `playing` until its ball lands, then a still again.
 * - Frame time: layers + sample ≤ 4 ms (median, warm × load).
 * Runs as the `galton` group of `pnpm verify` (scripts/verify/groups.ts); also alone: `pnpm exec tsx scripts/charts-galton.ts`.
 */
import { createHash } from 'node:crypto'
import { sampleLayers } from '../src/engine/sampler/gridSampler'
import { dot480 } from '../src/engine/theme/tokens'
import type { Pointer } from '../src/engine/context'
import type { DotInstance, Layer } from '../src/engine/types'
import { withChrome, type WidgetContext } from '../src/widgets/types'
import { describe } from '../src/engine/describe'
import { BINS, CAP, COLS, EXIT_Y, PEG, PEGS, ROWS, HOLD, RUN, THROAT, TOUCH, ballAt, binX, expected, flightOf, share, slotAt } from '../src/widgets/boards/charts-galton-model'
import { FLASH, PERIOD, TIP_AT, addDrop, attractRun, emptyRun, landsAt, sceneAt, settledAt } from '../src/widgets/boards/charts-galton-run'
import { SEEDS, attractAt, chartGalton as card, galtonMode, galtonState, resetGalton } from '../src/widgets/boards/charts-galton'
import { HOPPER, TAG_TOP, WALL, drawGalton, readouts, tagLayer, tagOf, type View } from '../src/widgets/boards/charts-galton-draw'
import { fmtLoaded, medianLoaded } from './lib/load'

type Assert = (name: string, cond: boolean, detail?: string) => void
const draw = withChrome(card), red = dot480.dotActive, pitch = card.grid.pitch ?? 2.25
/** A frame of the card on screen (the host always passes its grid); `probe` is a frame without one. */
const ctxOf = (t: number, extra: Partial<WidgetContext> = {}): WidgetContext => ({ t, grid: card.grid, ...extra, data: { ...card.defaults, ...extra.data } })
const probe = (t: number, extra: Partial<WidgetContext> = {}): DotInstance[] => sampleLayers(draw({ t, ...extra, data: { ...card.defaults, ...extra.data } }), card.grid, card.style, dot480)
const layers = (t: number, extra: Partial<WidgetContext> = {}): Layer[] => draw(ctxOf(t, extra))
const frame = (t: number, extra: Partial<WidgetContext> = {}): DotInstance[] => sampleLayers(layers(t, extra), card.grid, card.style, dot480)
const hash = (d: DotInstance[]) => createHash('sha1').update(d.map(x => `${x.x.toFixed(3)},${x.y.toFixed(3)},${x.r.toFixed(3)},${x.opacity.toFixed(3)},${x.color}`).join(';')).digest('hex')
const lit = (d: DotInstance[]) => d.filter(x => x.r > 0 && x.opacity > 0)
const reds = (d: DotInstance[]) => lit(d).filter(x => x.color === red)
const words = (ls: Layer[]) => ls.map(l => l.field.text).filter(Boolean).join(' | ')
const ptr = (x: number, y: number, down: boolean, tDown: number, up = false): Pointer => ({ id: 1, x, y, inside: !up, down, tDown, tUp: up ? tDown + .1 : 0, vx: 0, vy: 0, pressure: down ? 1 : 0, up })

export function galtonChecks(assert: Assert): void {
  // ── attract: pure, every run whole ──
  resetGalton()
  const cycle = PERIOD * SEEDS.length, h = (t: number) => hash(frame(t))
  const a = h(3.3), mixed = [h(40), h(3.3), h(3.3 + cycle), h(11)]
  resetGalton()
  assert('galton: an attract frame depends on t only (any visit order, and t + a full cycle)', mixed[1] === a && mixed[2] === a && h(3.3) === a && mixed[0] !== a)
  const runs = SEEDS.map(s => attractRun(s, .5))
  const most = Math.max(...runs.map(r => Math.max(...r.taken)))
  assert('galton: every attract run drops all 260 balls and no bin fills', runs.every(r => r.drops.length === RUN) && most < CAP, `fullest bin ${most} of ${CAP}`)
  assert('galton: every attract run has red balls', runs.every(r => r.drops.filter(d => d.red).length >= 6))
  const tilted = [.3, .7].flatMap(p => SEEDS.map(s => attractRun(s, p)))
  const late = Math.max(...tilted.map(settledAt))
  assert('galton: at a full tilt either way every attract run drops all 260 and lands before the hold', tilted.every(r => r.drops.length === RUN && Math.max(...r.taken) <= CAP) && late < TIP_AT - HOLD + .5, `last lands ${late.toFixed(2)} s, hold from ${(TIP_AT - HOLD).toFixed(2)} s`)

  // ── swept paths: never through a peg, inside the bin walls, landing in order ──
  const BY_ROW = Array.from({ length: ROWS }, (_, k) => PEGS.filter(q => Math.abs(q[1] - PEGS[0][1] - 5 * k) < .01))
  let nearPeg = Infinity, wall = 0, order = 0, checked = 0
  for (const r of runs) {
    for (const d of r.drops) {
      checked++
      const f = flightOf(d.slot), [sx] = slotAt(d.bin, d.slot)
      for (let s = 0; s <= f; s += .002) {
        const b = ballAt(d.bits, d.slot, s)
        if (!b) break
        const [x, y] = b.at
        // the pegs of the rows within reach (every other peg is more than a row away)
        const row = Math.round((y - PEGS[0][1]) / 5)
        for (let k = Math.max(0, row - 1); k <= Math.min(ROWS - 1, row + 1); k++) for (const [px, py] of BY_ROW[k]) nearPeg = Math.min(nearPeg, Math.hypot(x - px, y - py))
        if (y > EXIT_Y + .01 && Math.abs(x - binX(d.bin)) > Math.abs(sx - binX(d.bin)) + .01) wall++
      }
      if (d.slot >= COLS) { const below = r.drops.find(e => e.bin === d.bin && e.slot === d.slot - COLS); if (below && landsAt(below) >= landsAt(d)) order++ }
    }
  }
  assert('galton: a ball never passes through a peg (swept every 2 ms, it comes no closer than resting on one)', nearPeg >= TOUCH - .01, `closest ${nearPeg.toFixed(2)} cells (resting ${TOUCH}), ${checked} paths`)
  assert('galton: a falling ball stays in its column inside the bin, and lands after the ball below it', wall === 0 && order === 0, `${wall} samples outside, ${order} out of order`)

  // ── the one red ──
  let twoReds = 0, redFrames = 0, strayRed = 0
  for (let t = 0; t < PERIOD; t += .2) {
    const at = attractAt(t, .5), s = sceneAt(at.run, at.now), rd = reds(frame(t)), balls = rd.filter(x => x.r >= pitch * 1.05)
    if (balls.length > 1) twoReds++
    if (rd.length) redFrames++
    if (rd.length && !s.red && !(s.flash && s.flash.u < .7)) strayRed++
  }
  assert('galton: at most one red ball in a frame, and red only for a red ball in flight or its count', twoReds === 0 && strayRed === 0 && redFrames > 20, `${twoReds} frames with two, ${strayRed} stray, red in ${redFrames} frames`)
  // a count flashing while a newer red ball falls would be two reds: the newer one wins
  const both = emptyRun()
  addDrop(both, 0, 0, true); addDrop(both, flightOf(0) - .1, 0xfff, true)
  const mid = sceneAt(both, flightOf(0) + .2)
  assert('galton: a newer red ball in flight hides the count of an older red ball', !!mid.red && mid.flash === null)

  // ── the bell ──
  const sumShare = Array.from({ length: BINS }, (_, k) => share(k, .5)).reduce((x, y) => x + y, 0)
  const sumCurve = Array.from({ length: BINS }, (_, k) => expected(k, .5)).reduce((x, y) => x + y, 0)
  assert('galton: the shares sum to 1 and the curve holds the whole run', Math.abs(sumShare - 1) < 1e-9 && Math.abs(sumCurve - RUN) / RUN < .02, `curve ${sumCurve.toFixed(1)}`)
  const peak = (p: number) => { let best = 0; for (let k = 0; k < BINS; k += .05) if (expected(k, p) > expected(best, p)) best = k; return best }
  assert('galton: a tilt moves the bell', peak(.6) > peak(.5) + 1 && peak(.4) < peak(.5) - 1, `peaks ${peak(.4).toFixed(1)}, ${peak(.5).toFixed(1)}, ${peak(.6).toFixed(1)}`)

  // ── the corners stay off the pegs ──
  const empty = sceneAt(attractRun(SEEDS[0], .5), 0), base = { ...empty, counts: Array(BINS).fill(69), landed: 260, p: .7, tilt: 1, clock: 0, focus: { drop: false, tilt: false, bin: false } }
  const corners = lit(sampleLayers(readouts({ ...base, pick: 12 }), card.grid, card.style, dot480))
  const board = lit(sampleLayers([{ field: () => 1, sites: [...PEGS, ...WALL, ...HOPPER], size: PEG, tone: 'idle' }], card.grid, card.style, dot480))
  let air = Infinity
  for (const c of corners) for (const q of board) air = Math.min(air, Math.hypot(c.x - q.x, c.y - q.y) / pitch)
  assert('galton: the corner readouts stay clear of the pegs and the funnel (3 cells of air)', air >= 3, `nearest ${air.toFixed(1)} cells`)
  // the tilt control's focus ring: a box in the right corner, clear of the pegs and of "% RIGHT", inside the card
  const ringLayer = drawGalton({ ...base, pick: -1, focus: { drop: false, tilt: true, bin: false } }).at(-1)!
  const ring = lit(sampleLayers([ringLayer], card.grid, card.style, dot480)), text = lit(sampleLayers(readouts({ ...base, pick: -1 }).slice(0, -2), card.grid, card.style, dot480))
  const gap = (a: DotInstance[], b: DotInstance[]) => { let m = Infinity; for (const c of a) for (const q of b) m = Math.min(m, Math.hypot(c.x - q.x, c.y - q.y) / pitch); return m }
  const inCard = ring.every(d => d.x / pitch <= card.grid.cols - .5)
  assert('galton: the tilt focus ring is a box clear of the pegs and the readouts, inside the card', gap(ring, board) >= 2 && gap(ring, text) >= 2 && inCard, `pegs ${gap(ring, board).toFixed(1)}, text ${gap(ring, text).toFixed(1)} cells`)

  // the finished board (the golden and the reduced-motion still) keeps balls in the funnel, so it reads as a hopper
  const finished = lit(sampleLayers(drawGalton({ ...base, waiting: 0, pick: -1 }), card.grid, card.style, dot480))
  const held = finished.filter(d => d.r >= pitch * 1.05 && Math.abs(d.x / pitch - THROAT[0]) < 8 && d.y / pitch < THROAT[1] + 2).length
  assert('galton: with every ball dropped the funnel still holds a reserve of balls', held >= 6, `${held} balls in the funnel`)

  // ── the count over a bin: every cell of its glyphs drawn, at every pile height, the tallest late in a run too (#697) ──
  const at = (d: DotInstance) => `${Math.round(d.x / pitch - .5)},${Math.round(d.y / pitch - .5)}`
  let counts = 0, hidden = 0, capped = 0, worst = ''
  const look = (v: View, why: string) => {
    const tg = tagOf(v)
    if (!tg) return
    const drawn = new Map(lit(sampleLayers(drawGalton(v), card.grid, card.style, dot480)).map(d => [at(d), d]))
    const miss = lit(sampleLayers([tagLayer(tg)], card.grid, card.style, dot480)).filter(g => { const d = drawn.get(at(g)); return !d || d.color !== g.color || Math.abs(d.r - g.r) > 1e-6 })
    counts++
    if (tg.row === TAG_TOP && v.counts[tg.k] / COLS > 18) capped++
    if (miss.length) { hidden++; if (!worst) worst = `${why}, bin ${tg.k + 1} count ${tg.n}: ${miss.length} cells hidden (${miss.slice(0, 4).map(at).join(' ')})` }
  }
  const quiet = { tilt: 0, clock: 0, focus: { drop: false, tilt: false, bin: false } }
  for (const seed of SEEDS) {
    const run = attractRun(seed, .5), end = settledAt(run) + .05
    for (const now of [...Array.from({ length: 6 }, (_, i) => (end * (i + 1)) / 7), end]) {
      const s = sceneAt(run, now)
      for (let k = 0; k < BINS; k++) for (const bin of now === end ? [false, true] : [false]) look({ ...s, flash: null, p: .5, ...quiet, pick: k, focus: { drop: false, tilt: false, bin } }, `seed ${seed} at ${now.toFixed(1)} s${bin ? ', bins focused' : ''}`)
    }
    // every red ball's own count as it lands
    for (const d of run.drops.filter(d => d.red)) for (const u of [.05, .4]) look({ ...sceneAt(run, landsAt(d) + u * FLASH), p: .5, ...quiet, pick: -1 }, `seed ${seed} red flash`)
  }
  assert('galton: a bin\'s count is drawn whole at every pile height (no peg, divider, ball or ring hides a cell)', hidden === 0 && capped > 0, `${hidden} of ${counts} counts cut, ${capped} over a pile of 19+ rows${worst ? `; first: ${worst}` : ''}`)

  // ── play ──
  resetGalton()
  frame(1)
  frame(1.03, { pointers: [ptr(72, 40, true, 1.03)] })
  assert('galton: a press on the board starts play', galtonMode() === 'play')
  const r0 = galtonState().red
  frame(1.1, { pointers: [ptr(72, 40, false, 1.03, true)] })
  assert('galton: a tap drops a red ball', galtonState().red === r0 + 1)
  let t = 1.1, flashed = false
  for (let i = 0; i < 90; i++) { t += 1 / 30; if (words(layers(t)).match(/^\d+$|\| \d+ \|/) && reds(frame(t)).some(x => x.r < pitch * .9)) flashed = true }
  assert('galton: the red ball lands and its bin flashes its count', flashed)
  // hold to pour
  const d0 = galtonState().drops
  for (let i = 0; i <= 45; i++) { t += 1 / 30; frame(t, { pointers: [ptr(72, 50, true, 4.1)] }) }
  t += 1 / 30; frame(t, { pointers: [ptr(72, 50, false, 4.1, true)] })
  const poured = galtonState().drops - d0
  assert('galton: holding pours (more balls than the drip in 1.5 s, no red)', poured >= 15 && galtonState().red === r0 + 1, `${poured} balls`)
  // drag sideways to tilt
  const t0 = t
  for (let i = 0; i <= 15; i++) { t += 1 / 30; frame(t, { pointers: [ptr(50 + i * 4, 40, true, t0)] }) }
  t += 1 / 30; frame(t, { pointers: [ptr(110, 40, false, t0, true)] })
  const dragged = galtonState()
  assert('galton: a sideways drag tilts the board right (no ball dropped by it)', dragged.drag > .8 && dragged.p > .65 && dragged.red === r0 + 1, `drag ${dragged.drag.toFixed(2)}, p ${dragged.p}`)
  // keys: Enter is a short press of the board button
  const r1 = galtonState().red
  t += 1 / 30; frame(t, { focus: 'drop', data: { drop: 1 } })
  for (let i = 0; i < 4; i++) { t += 1 / 30; frame(t, { focus: 'drop', data: { drop: i < 3 ? 1 : 0 } }) }
  assert('galton: Enter drops one red ball', galtonState().red === r1 + 1)
  const d1 = galtonState().drops
  for (let i = 0; i < 40; i++) { t += 1 / 30; frame(t, { focus: 'drop', data: { drop: 1 } }) }
  t += 1 / 30; frame(t, { focus: 'drop', data: { drop: 0 } })
  assert('galton: a held key pours', galtonState().drops - d1 >= 12 && galtonState().red === r1 + 1, `${galtonState().drops - d1} balls`)
  // the arrows tilt through the slider's value (on top of the drag, which holds the board at full right)
  const odds = (tilt: number) => { t += 1 / 30; return words(layers(t, { data: { tilt } })).split(' | ').at(-2) }
  const keyed = [odds(0), odds(-1), odds(-2)]
  assert('galton: the tilt control value moves the odds (the drag and the keys add, and clamp)', keyed.join() === '70,50,30', keyed.join())
  // hover a bin to read it
  t += 1 / 30
  const hovered = words(layers(t, { pointers: [{ ...ptr(binX(8), 120, false, 0), down: false }] }))
  assert('galton: hovering a bin reads its count', hovered.includes('BIN 9') && hovered.includes('BELL'), hovered)
  frame(0)
  assert('galton: a t = 0 probe while the clock runs leaves the game alone', galtonMode() === 'play')
  for (let s = t; s < t + 70; s += .25) layers(s)
  assert('galton: without input the run finishes and the attract loop takes over', galtonMode() === 'attract')

  // ── probes: describe(), exports and goldens never act as input ──
  resetGalton()
  const golden0 = hash(probe(0)), say = (drop: number) => describe(card, { data: { ...card.defaults, drop }, reducedMotion: true })
  let pt = 1
  frame(pt)
  frame(pt += .03, { pointers: [ptr(72, 40, true, pt)] })
  const p0 = galtonState().red
  say(1)
  frame(pt += .07, { pointers: [ptr(72, 40, false, 1.03, true)] })
  frame(pt += .03)
  assert('galton: a press, then describe(), then the lift drops exactly one red ball', galtonState().red === p0 + 1, `${galtonState().red - p0} red`)
  const h0 = galtonState().drops, hr = galtonState().red, hold0 = pt
  for (let i = 0; i <= 45; i++) { frame(pt += 1 / 30, { pointers: [ptr(72, 50, true, hold0)] }); if (i === 5) say(1) }
  frame(pt += 1 / 30, { pointers: [ptr(72, 50, false, hold0, true)] })
  assert('galton: a hold through describe() still pours, with no red ball', galtonState().drops - h0 >= 25 && galtonState().red === hr, `${galtonState().drops - h0} balls, ${galtonState().red - hr} red`)
  const drag0 = pt
  for (let i = 0; i <= 15; i++) { frame(pt += 1 / 30, { pointers: [ptr(50 + i * 4, 40, true, drag0)] }); if (i === 4) say(1) }
  frame(pt += 1 / 30, { pointers: [ptr(110, 40, false, drag0, true)] })
  assert('galton: a drag through describe() drops no red ball', galtonState().red === hr, `${galtonState().red - hr} red`)
  const k0 = galtonState().drops
  for (let i = 0; i < 40; i++) { frame(pt += 1 / 30, { focus: 'drop', data: { drop: 1 } }); if (i === 3) say(1) }
  frame(pt += 1 / 30, { focus: 'drop', data: { drop: 0 } })
  assert('galton: a held Space through describe() still pours, with no red ball', galtonState().drops - k0 >= 20 && galtonState().red === hr, `${galtonState().drops - k0} balls, ${galtonState().red - hr} red`)
  const midGame = JSON.stringify(galtonState())
  const swept = [0, .5, 1, 30, 0].map(s => hash(probe(s)))
  assert('galton: a probe at t = 0 mid-game is the golden t = 0 frame, and a sweep of probes changes nothing', swept[0] === golden0 && swept[4] === golden0 && JSON.stringify(galtonState()) === midGame)
  for (let s = pt; s < pt + 70; s += .25) layers(s)
  assert('galton: after the hand-back the probe at t = 0 is still the golden one, and the drag is gone', galtonMode() === 'attract' && galtonState().drag === 0 && hash(probe(0)) === golden0)
  resetGalton()
  frame(1)
  frame(1.03, { pointers: [ptr(72, 40, true, 1.03)] })
  const u0 = galtonState().red
  frame(6)
  assert('galton: a touch left over from an unmounted card drops nothing', galtonState().red === u0, `${galtonState().red - u0} red`)
  // a lift whose pointer lingers as `up` for several frames is one tap
  resetGalton()
  let lt = 1
  frame(lt)
  frame(lt += .03, { pointers: [ptr(72, 40, true, 1.03)] })
  const l0 = galtonState().red
  for (let i = 0; i < 4; i++) frame(lt += 1 / 30, { pointers: [ptr(72, 40, false, 1.03, true)] })
  assert('galton: a lift that lingers as `up` for four frames drops one red ball', galtonState().red === l0 + 1, `${galtonState().red - l0} red`)

  // ── frames from the X-ray overlay and inspector: a grid, no pointers, or a time a second stale ──
  resetGalton()
  let xt = 1
  frame(xt)
  const held0 = xt += .03
  frame(xt, { pointers: [ptr(72, 50, true, held0)] })
  const xr0 = galtonState().red, xd0 = galtonState().drops
  for (let i = 0; i <= 45; i++) { xt += 1 / 30; frame(xt, i % 5 === 4 ? {} : { pointers: [ptr(72, 50, true, held0)] }) }
  frame(xt += 1 / 30, { pointers: [ptr(72, 50, false, held0, true)] })
  assert('galton: a hold through frames drawn without pointers still pours, with no red ball', galtonState().drops - xd0 >= 25 && galtonState().red === xr0, `${galtonState().drops - xd0} balls, ${galtonState().red - xr0} red`)
  const sd0 = galtonState().drops, sr0 = galtonState().red, held1 = xt + .03
  for (let i = 0; i <= 45; i++) { xt += 1 / 30; frame(xt, { pointers: [ptr(72, 50, true, held1)] }); if (i % 15 === 7) frame(xt - .8) }
  frame(xt += 1 / 30, { pointers: [ptr(72, 50, false, held1, true)] })
  assert('galton: a frame 0.8 s stale between live ones keeps the game, and a held touch still pours', galtonMode() === 'play' && galtonState().drops - sd0 >= 25 && galtonState().red === sr0, `${galtonState().mode}, ${galtonState().drops - sd0} balls, ${galtonState().red - sr0} red`)
  const back = xt - 3
  frame(back); frame(back + 1 / 30)
  const scrubbed = galtonMode(), b1 = hash(frame(back + 1))
  assert('galton: the clock going back (two frames well behind) starts the board over, and it runs on', scrubbed === 'attract' && b1 !== hash(frame(back + 2)))

  // ── reduced motion ──
  resetGalton()
  const still = [3, 11, 20].map(s => frame(s, { reducedMotion: true }))
  const stillWords = words(layers(25, { reducedMotion: true }))
  assert('galton: reduced motion holds one still of the finished bell, no red', still.every(s => hash(s) === hash(still[0])) && reds(still[0]).length === 0 && stillWords.includes(`| ${RUN} |`), stillWords)
  frame(25, { reducedMotion: true, data: { drop: 1 } })
  frame(25, { reducedMotion: true, data: { drop: 0 } })
  assert('galton: under reduced motion a drop declares `playing`', galtonMode() === 'play' && card.playing?.() === true)
  let rt = 30
  const redSeen = (() => { let seen = false; for (let i = 0; i < 90; i++) { rt += 1 / 30; if (reds(frame(rt, { reducedMotion: true, playing: true })).length) seen = true } return seen })()
  assert('galton: the dropped ball falls (red) and then the card is a still again', redSeen && card.playing?.() === false)
  resetGalton()

  // ── frame time ──
  for (let i = 0; i < 20; i++) frame(i * .21)
  const r = medianLoaded(i => frame(1.5 + i * .37).length, 15)
  assert('galton: a frame (layers + sample) in ≤ 4 ms (median, warm × load)', r.ms <= 4 * r.load, fmtLoaded(r))
  resetGalton()
}

const self = process.argv[1]?.replace(/\\/g, '/')
if (self && import.meta.url.endsWith(self.split('/').slice(-2).join('/'))) {
  const { assert, done } = (await import('./lib/check')).checker('galton')
  galtonChecks(assert)
  done()
}

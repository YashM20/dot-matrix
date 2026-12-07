/**
 * AURORA checks (#532, src/data/aurora.ts, src/widgets/boards/live-aurora*.ts):
 * - The Kp feed: both row shapes parse (objects, and arrays under a header row), oldest first; bad times, Kp out of
 *   0 to 9, an empty or oversized list are refused; the map keeps the last three days, padding a short feed.
 * - The feed fails soft: offline, a bad payload or a reply slower than 15 s leaves the fixture on show (SAMPLE) and
 *   retries later; a good reply goes live. A browser probe never fetches (probes and shots use the fixture).
 * - The fixture maps deterministically, and the fixture frame is the same on every sample (goldens never fetch).
 * - Readouts: Kp in thirds (5-, 5, 5+), NOAA's level words, the slot time in UTC (the latest reads NOW).
 * - The one red: none below Kp 6-, some at Kp 7; a quiet night (Kp 1) still lights a faint arc over the peaks.
 * - Input: the slider maps the strip's columns to slots (left is three days back); the arrows step toward now on the
 *   right and End is now (the value counts slots from three days back, so the schema's positive step holds); a tap
 *   goes back to now and a drag does not; a t = 0 probe changes nothing; Space and Enter do nothing on the slider
 *   (the card has no button, so a held key can't repeat an action).
 * - Card state: only live host frames (`grid` without `pure`, see `pureDraw`) move it. A describe() call in the middle of a press adds or loses
 *   no action; a stale host frame (0.8 s back, as X-ray and the Inspector redraw) keeps the visitor's state.
 * - Reduced motion: one still frame, the same whatever t says.
 * - Frame time: layers + sample ≤ 4 ms (median, warm × load).
 * Called from verify.ts (`auroraChecks(assert)`); also alone: `node_modules/.bin/tsx scripts/live-aurora.ts`.
 */
import { createHash } from 'node:crypto'
import { sampleLayers } from '../src/engine/sampler/gridSampler'
import { dot480 } from '../src/engine/theme/tokens'
import { keyValue } from '../src/engine/interaction/controls'
import type { Pointer } from '../src/engine/context'
import type { DotInstance } from '../src/engine/types'
import { withChrome, type WidgetContext } from '../src/widgets/types'
import { KP_FIXTURE, KP_SLOTS, kpSource, mapKp, parseKp } from '../src/data/aurora'
import { fakeEnv, ok } from './live'
import { describe } from '../src/engine/describe'
import { auroraState, kpThirds, levelOf, liveAurora as card, resetAurora, slotTime } from '../src/widgets/boards/live-aurora'
import { LC, RANGE, paintSky, skyAt } from '../src/widgets/boards/live-aurora-sky'
import { fmtLoaded, medianLoaded } from './lib/load'

type Assert = (name: string, cond: boolean, detail?: string) => void
const draw = withChrome(card), red = dot480.dotActive, dimRed = dot480.dotActiveDim
/** A host frame (DotCanvas sends the grid); describe(), exports and goldens call the card without one. */
const ctxOf = (t: number, extra: Partial<WidgetContext> = {}): WidgetContext => ({ t, grid: card.grid, ...extra, data: { ...card.defaults, ...extra.data } })
const frame = (t: number, extra: Partial<WidgetContext> = {}): DotInstance[] => sampleLayers(draw(ctxOf(t, extra)), card.grid, card.style, dot480)
const hash = (d: DotInstance[]) => createHash('sha1').update(d.map(x => `${x.x.toFixed(3)},${x.y.toFixed(3)},${x.r.toFixed(3)},${x.color}`).join(';')).digest('hex')
const flat = (kp: number) => Object.fromEntries(Array.from({ length: KP_SLOTS }, (_, i) => [`kp${i}`, kp]))
const reds = (d: DotInstance[]) => d.filter(x => (x.color === red || x.color === dimRed) && x.r > 0)
const throws = (f: () => unknown) => { try { f(); return false } catch { return true } }
const ptr = (o: Partial<Pointer>): Pointer => ({ id: 1, x: 70, y: 60, inside: true, down: false, tDown: 0, tUp: 0, vx: 0, vy: 0, pressure: 0, ...o })

export async function auroraChecks(assert: Assert): Promise<void> {
  // ── the feed ──
  const rows = parseKp([{ time_tag: '2026-12-04T06:00:00', Kp: 3.33 }, { time_tag: '2026-12-04T03:00:00', Kp: 2 }])
  const old = parseKp([['time_tag', 'Kp', 'a_running', 'station_count'], ['2026-12-04 03:00:00.000', '2.00', '7', '8'], ['2026-12-04 06:00:00.000', '3.33', '18', '8']])
  assert('aurora feed: object rows and header-row arrays parse the same, oldest first',
    rows.length === 2 && rows[0].kp === 2 && rows[1].kp === 3.33 && JSON.stringify(rows) === JSON.stringify(old), JSON.stringify(old))
  assert('aurora feed: a bad time, a Kp past 9, an empty or oversized list are refused',
    throws(() => parseKp([{ time_tag: 'soon', Kp: 3 }])) && throws(() => parseKp([{ time_tag: '2026-12-04T06:00:00', Kp: 12 }])) && throws(() => parseKp([]))
    && throws(() => parseKp(Array.from({ length: 401 }, () => ({ time_tag: '2026-12-04T06:00:00', Kp: 1 })))) && throws(() => parseKp({ Kp: 3 })))
  const short = mapKp([{ time_tag: '2026-12-04T03:00:00', Kp: 2 }, { time_tag: '2026-12-04T06:00:00', Kp: 4 }])
  assert('aurora feed: the map keeps 24 slots, newest last, a short feed padded with its oldest value',
    short.kp23 === 4 && short.kp22 === 2 && short.kp0 === 2 && short.kpEnd === Date.UTC(2026, 11, 4, 6) / 3_600_000)
  // a dropped row (06:00 missing): the slots go by time, so 06:00 carries 03:00's value and 03:00 keeps its own
  const gap = mapKp([{ time_tag: '2026-12-04T00:00:00', Kp: 1 }, { time_tag: '2026-12-04T03:00:00', Kp: 2 }, { time_tag: '2026-12-04T09:00:00', Kp: 4 }])
  assert('aurora feed: slots map by time, so a dropped row does not shift the slots before it',
    gap.kp23 === 4 && gap.kp22 === 2 && gap.kp21 === 2 && gap.kp20 === 1 && gap.kp0 === 1, [gap.kp20, gap.kp21, gap.kp22, gap.kp23].join())
  // ── the feed fails soft: offline, a bad payload, a slow reply; then a good one goes live ──
  {
    const f = fakeEnv([() => new Error('offline'), () => ok({ Kp: 'storm' })])
    let slow = 0, signal: AbortSignal | undefined
    const fetch = f.env.fetch
    f.env.fetch = (url, init) => (f.calls.length === 2 ? (f.calls.push({ url, at: 0 }), slow++, signal = init?.signal, new Promise(() => {})) : fetch(url, init))
    const src = kpSource(60_000, f.env), off = src.subscribe(() => {})
    const seen: string[] = []
    const fixture = JSON.stringify(mapKp(KP_FIXTURE))
    const kept = () => JSON.stringify(Object.fromEntries(Object.entries(src.snapshot().data).filter(([k]) => k !== 'kpStatus'))) === fixture
    await f.advance(0); seen.push(`${src.snapshot().status}:${kept()}`)
    await f.advance(30_000); seen.push(`${src.snapshot().status}:${kept()}`)
    await f.advance(60_000 + 15_000); seen.push(`${src.snapshot().status}:${kept()}`)
    f.env.fetch = async url => { f.calls.push({ url, at: 0 }); return ok([{ time_tag: '2026-12-04T06:00:00', Kp: 3.33 }]) }
    await f.advance(2 * 60 * 60_000)
    const live = src.snapshot()
    off()
    assert('aurora feed: offline, a bad payload and a slow reply each leave the fixture on show and retry; a good reply goes live',
      seen.every(x => x === 'offline:true') && slow === 1 && live.status === 'live' && live.data.kp23 === 3.33 && f.pending() === 0, `${seen.join(' ')} slow ${slow} then ${live.status}`)
    assert('aurora feed: a reply slower than 15 s is aborted, so hung requests cannot pile up', signal?.aborted === true, `aborted ${signal?.aborted}`)
  }
  {
    const f = fakeEnv([() => ok([{ time_tag: '2026-12-04T06:00:00', Kp: 3.33 }])])
    const src = kpSource(60_000, f.env, true), off = src.subscribe(() => {})
    await f.advance(2 * 60 * 60_000)
    const snap = src.snapshot()
    off()
    assert('aurora feed: a browser probe never fetches and keeps the fixture (SAMPLE)', f.calls.length === 0 && snap.status === 'offline' && snap.data.kp23 === 5, `${f.calls.length} calls, ${snap.status}`)
  }
  const fx = mapKp(KP_FIXTURE)
  assert('aurora fixture: maps deterministically, now at Kp 5 with a storm of 7 in the history',
    JSON.stringify(fx) === JSON.stringify(mapKp(KP_FIXTURE)) && fx.kp23 === 5 && Math.max(...Array.from({ length: KP_SLOTS }, (_, i) => fx[`kp${i}`])) === 7)

  // ── readouts ──
  assert('aurora readout: Kp in thirds, NOAA level words, slot times in UTC',
    kpThirds(4.67).join('') === '5-' && kpThirds(5).join('') === '5' && kpThirds(5.33).join('') === '5+' && kpThirds(0).join('') === '0'
    && levelOf(1.33) === 'QUIET' && levelOf(4.67) === 'G1 STORM' && levelOf(5.67) === 'G2 STORM' && levelOf(9) === 'G5 EXTREME'
    && slotTime(fx.kpEnd, 0) === 'NOW' && slotTime(fx.kpEnd, 4) === 'WED 21:00 UTC', slotTime(fx.kpEnd, 4))

  // ── the one red, the quiet arc ──
  resetAurora()
  const at = (kp: number, t = 2) => { resetAurora(); return frame(t, { data: flat(kp) }) }
  const red5 = reds(at(5.33)).length, red7 = reds(at(7)).length
  assert('aurora red: none below Kp 6-, a fringe at Kp 7', red5 === 0 && red7 > 12, `Kp 5+ ${red5}, Kp 7 ${red7}`)
  paintSky(2, { kp: 1 })
  let arc = 0
  for (let i = 0; i < LC; i++) for (let j = 0; j < RANGE[i]; j++) if (skyAt(i, j).v > .45) arc++
  assert('aurora quiet: Kp 1 still lights an arc over the peaks', arc >= 40, `${arc} sites`)

  // ── fixture frames, input ──
  resetAurora()
  assert('aurora fixture: the same frame on every sample', hash(frame(0)) === hash(frame(0)))
  const c = card.controls![0]
  assert('aurora keys: End is now, Home three days back, the right arrow steps toward now, the left back; a positive step',
    (c.step ?? 0) > 0 && card.defaults.slot === 23
    && keyValue(c, 10, 'End') === 23 && keyValue(c, 10, 'Home') === 0 && keyValue(c, 10, 'ArrowRight') === 11 && keyValue(c, 10, 'ArrowLeft') === 9 && keyValue(c, 23, 'ArrowRight') === 23)
  assert('aurora drag: the strip maps left to three days back and right to now', c.map!(3, 120, 0) === 0 && c.map!(141, 120, 0) === 23 && c.map!(72, 60, 0) === 11)
  // a tap: the slider jumped to slot 9 on the press; the release with no move shows now
  resetAurora()
  const scene = (t: number, slot: number, p: Pointer[]) => draw(ctxOf(t, { data: { slot }, pointers: p })).map(l => l.field.text ?? '').join('|')
  scene(1, 9, [ptr({ down: true, tDown: 1 })]); scene(1.1, 9, [ptr({ down: false, tDown: 1, tUp: 1.1 })])
  const afterTap = scene(1.2, 9, [ptr({ down: false, tDown: 1, tUp: 1.1 })])
  // a drag: the slider moved during the press, so the release keeps the slot
  resetAurora()
  scene(1, 9, [ptr({ down: true, tDown: 1 })]); scene(1.1, 12, [ptr({ down: true, tDown: 1, x: 50 })]); scene(1.2, 12, [ptr({ down: false, tDown: 1, tUp: 1.2, x: 50 })])
  const afterDrag = scene(1.3, 12, [ptr({ down: false, tDown: 1, tUp: 1.2, x: 50 })])
  // a key edit after the tap shows the slider's slot again
  resetAurora()
  scene(1, 9, [ptr({ down: true, tDown: 1 })]); scene(1.1, 9, [ptr({ tDown: 1, tUp: 1.1 })])
  const afterKey = scene(1.2, 10, [ptr({ tDown: 1, tUp: 1.1 })])
  assert('aurora tap: a tap goes back to now, a drag keeps its slot, a key press after a tap moves again',
    afterTap.includes('NOW') && !afterDrag.includes('NOW') && afterDrag.includes('UTC') && !afterKey.includes('NOW'), [afterTap, afterDrag, afterKey].map(s => s.split('|').filter(x => /NOW|UTC/.test(x)).join()).join(' / '))
  assert('aurora keys: Space and Enter do nothing on the slider (no button to repeat)', keyValue(c, 10, ' ') === null && keyValue(c, 10, 'Enter') === null)

  // ── describe() in the middle of a press: no extra or lost action ──
  resetAurora()
  const said = (slot: number, p: Pointer[]) => describe(card, { t: 0, data: { slot }, pointers: p }).text.join('|')
  scene(1, 9, [ptr({ down: true, tDown: 1 })]); said(9, [ptr({ down: true, tDown: 1 })])
  scene(1.1, 9, [ptr({ tDown: 1, tUp: 1.1 })]); said(9, [ptr({ tDown: 1, tUp: 1.1 })])
  const tapNow = scene(1.2, 9, [ptr({ tDown: 1, tUp: 1.1 })]), tapState = auroraState()
  resetAurora()
  scene(1, 9, [ptr({ down: true, tDown: 1 })]); scene(1.1, 12, [ptr({ down: true, tDown: 1, x: 50 })])
  // describe() sees the release first; the host frame after it must still read the press as a drag
  said(12, [ptr({ tDown: 1, tUp: 1.15, x: 50 })])
  const dragShown = scene(1.2, 12, [ptr({ tDown: 1, tUp: 1.15, x: 50 })]), dragState = auroraState()
  assert('aurora describe: a describe() call mid-press changes nothing; the tap still goes to now once, the drag keeps its slot',
    tapNow.includes('NOW') && tapState.nowFor === 9 && tapState.lastT === 1.2 && !dragShown.includes('NOW') && dragState.nowFor === null && !dragState.pressing,
    JSON.stringify({ tapState, dragState }))

  // ── a stale host frame (0.8 s back) keeps the visitor's state; a fresh board clock starts over ──
  resetAurora()
  for (let t = 20; t <= 21; t += .1) scene(t, 6, [])
  scene(21.05, 6, [ptr({ down: true, tDown: 21.05 })]); scene(21.1, 6, [ptr({ tDown: 21.05, tUp: 21.1 })])
  const live = auroraState()
  scene(21.1 - .8, 6, [ptr({ tDown: 21.05, tUp: 21.1 })])
  const stale = auroraState()
  // a frame just behind the clock (t − 0.3) changes nothing either, and never moves the clock back
  scene(21.1 - .3, 6, [ptr({ tDown: 21.05, tUp: 21.1 })])
  const near = auroraState()
  const after = scene(21.2, 6, [ptr({ tDown: 21.05, tUp: 21.1 })]), later = auroraState()
  scene(.2, 6, [])
  const fresh = auroraState()
  assert('aurora stale: a host frame 0.8 s or 0.3 s back keeps the tap, the eased Kp and the clock; t under 1 starts over',
    live.nowFor === 6 && JSON.stringify(stale) === JSON.stringify(live) && JSON.stringify(near) === JSON.stringify(live) && after.includes('NOW') && later.nowFor === 6 && later.lastT === 21.2 && fresh.nowFor === null && fresh.lastT === .2,
    JSON.stringify({ live, stale, later, fresh }))

  resetAurora()
  const h0 = hash(frame(5))
  frame(0)
  assert('aurora probe: a t = 0 call while the clock runs changes nothing', hash(frame(5)) === h0)
  // X-ray and the Inspector send `pure` with the grid; even far behind the clock (a scrub back) they change nothing
  resetAurora()
  for (let t = 20; t <= 21; t += .1) frame(t, { data: { slot: 6 } })
  const beforePure = JSON.stringify(auroraState())
  frame(2, { pure: true, data: { slot: 20 } }); frame(25, { pure: true })
  assert('aurora pure: a pure frame with the grid (X-ray, the Inspector) keeps the state, even 19 s back', JSON.stringify(auroraState()) === beforePure, `${beforePure} → ${JSON.stringify(auroraState())}`)

  // ── reduced motion ──
  resetAurora()
  const s1 = hash(frame(3, { reducedMotion: true })), s2 = hash(frame(17, { reducedMotion: true }))
  assert('aurora still: reduced motion holds one frame', s1 === s2)

  // ── frame time ──
  resetAurora()
  for (let i = 0; i < 20; i++) frame(i * .21)
  const r = medianLoaded(i => frame(1.5 + i * .37).length, 15)
  assert('aurora: a frame (layers + sample) in ≤ 4 ms (median, warm × load)', r.ms <= 4 * r.load, fmtLoaded(r))
  resetAurora()
}

const self = process.argv[1]?.replace(/\\/g, '/')
if (self && import.meta.url.endsWith(self.split('/').slice(-2).join('/'))) {
  const { assert, done } = (await import('./lib/check')).checker('aurora')
  await auroraChecks(assert)
  done()
}

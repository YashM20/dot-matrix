/**
 * AURORA checks (#532, src/data/aurora.ts, src/widgets/boards/live-aurora*.ts):
 * - The Kp feed: both row shapes parse (objects, and arrays under a header row), oldest first; bad times, Kp out of
 *   0 to 9, an empty or oversized list are refused; rows dated past now + 6 h are dropped (a list of only those is
 *   refused); the map keeps the last three days, padding a short feed.
 * - The feed fails soft: offline, a bad payload or a reply slower than 15 s leaves the fixture on show (SAMPLE) and
 *   retries later; a good reply goes live. A browser probe never fetches (probes and shots use the fixture).
 * - The fixture maps deterministically, and the fixture frame is the same on every sample (goldens never fetch).
 * - Readouts: Kp in thirds (5-, 5, 5+), NOAA's level words, the slot time in UTC. The latest reads NOW and the footer
 *   LIVE only while the latest slot ended under 6 h ago (else the hour, and DELAYED); a cached time past now + 6 h or
 *   not a number is not believed (the slots read as hours back, never NaN).
 * - The one red: none below Kp 6-, some at Kp 7; a quiet night (Kp 1) still lights a faint arc over the peaks.
 * - Input: the slider maps the strip's columns to slots (left is three days back); the arrows step toward now on the
 *   right and End is now (the value counts slots from three days back, so the schema's positive step holds); a tap
 *   picks the slot under it like any slider (the value text agrees, and the right arrow steps on from there); a t = 0
 *   probe changes nothing; Space and Enter do nothing on the slider (no button, so a held key can't repeat an action).
 * - Card state: only live host frames (`grid` without `pure`, see `pureDraw`) move it. A describe() call in the middle
 *   of a press changes nothing; a stale host frame (0.8 s back) keeps the eased Kp; a finished tap still listed under a
 *   resting mouse moves nothing after the clock is scrubbed back.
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
import { KP_FIXTURE, KP_FIXTURE_END, KP_SLOTS, kpSource, mapKp, parseKp } from '../src/data/aurora'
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
  // ── the feed ── (each parse gets its `now`: verify pins the wall clock, and rows past now + 6 h are dropped)
  const NOW = Date.UTC(2026, 11, 4, 8), FX_NOW = KP_FIXTURE_END * 1000
  const rows = parseKp([{ time_tag: '2026-12-04T06:00:00', Kp: 3.33 }, { time_tag: '2026-12-04T03:00:00', Kp: 2 }], NOW)
  const old = parseKp([['time_tag', 'Kp', 'a_running', 'station_count'], ['2026-12-04 03:00:00.000', '2.00', '7', '8'], ['2026-12-04 06:00:00.000', '3.33', '18', '8']], NOW)
  assert('aurora feed: object rows and header-row arrays parse the same, oldest first',
    rows.length === 2 && rows[0].kp === 2 && rows[1].kp === 3.33 && JSON.stringify(rows) === JSON.stringify(old), JSON.stringify(old))
  assert('aurora feed: a bad time, a Kp past 9, an empty or oversized list are refused',
    throws(() => parseKp([{ time_tag: 'soon', Kp: 3 }], NOW)) && throws(() => parseKp([{ time_tag: '2026-12-04T06:00:00', Kp: 12 }], NOW)) && throws(() => parseKp([], NOW))
    && throws(() => parseKp(Array.from({ length: 401 }, () => ({ time_tag: '2026-12-04T06:00:00', Kp: 1 })), NOW)) && throws(() => parseKp({ Kp: 3 }, NOW)))
  const short = mapKp([{ time_tag: '2026-12-04T03:00:00', Kp: 2 }, { time_tag: '2026-12-04T06:00:00', Kp: 4 }], NOW)
  assert('aurora feed: the map keeps 24 slots, newest last, a short feed padded with its oldest value',
    short.kp23 === 4 && short.kp22 === 2 && short.kp0 === 2 && short.kpEnd === Date.UTC(2026, 11, 4, 6) / 3_600_000)
  // a dropped row (06:00 missing): the slots go by time, so 06:00 carries 03:00's value and 03:00 keeps its own
  const gap = mapKp([{ time_tag: '2026-12-04T00:00:00', Kp: 1 }, { time_tag: '2026-12-04T03:00:00', Kp: 2 }, { time_tag: '2026-12-04T09:00:00', Kp: 4 }], NOW)
  assert('aurora feed: slots map by time, so a dropped row does not shift the slots before it',
    gap.kp23 === 4 && gap.kp22 === 2 && gap.kp21 === 2 && gap.kp20 === 1 && gap.kp0 === 1, [gap.kp20, gap.kp21, gap.kp22, gap.kp23].join())
  // rows from the future: a 2199 row and one 7 h ahead are dropped (one 5 h ahead is kept); a list of only those fails
  {
    const now = Date.UTC(2026, 11, 4, 7), h = (n: number) => new Date(now + n * 3_600_000).toISOString().slice(0, 19)
    const m = mapKp([{ time_tag: '2026-12-04T03:00:00', Kp: 2 }, { time_tag: '2026-12-04T06:00:00', Kp: 4 }, { time_tag: h(7), Kp: 9 }, { time_tag: '2199-01-01T00:00:00', Kp: 9 }], now)
    const soon = mapKp([{ time_tag: '2026-12-04T06:00:00', Kp: 4 }, { time_tag: h(5), Kp: 6 }], now)
    assert('aurora feed: rows dated past now + 6 h (a 2199 row, one 7 h ahead) are dropped, one 5 h ahead is kept, and only-future rows fail',
      m.kp23 === 4 && m.kpEnd === Date.UTC(2026, 11, 4, 6) / 3_600_000 && soon.kp23 === 6 && throws(() => mapKp([{ time_tag: '2199-01-01T00:00:00', Kp: 9 }], now)),
      `kp23 ${m.kp23}, end ${m.kpEnd}, soon ${soon.kp23}`)
  }
  // ── the feed fails soft: offline, a bad payload, a slow reply; then a good one goes live ──
  {
    const f = fakeEnv([() => new Error('offline'), () => ok({ Kp: 'storm' })])
    let slow = 0, signal: AbortSignal | undefined
    const fetch = f.env.fetch, clock = f.env.now
    // the fake clock starts in 1970; the source checks row times against it, so move it to the reply's day
    f.env.now = () => clock() + Date.UTC(2026, 11, 4, 8)
    f.env.fetch = (url, init) => (f.calls.length === 2 ? (f.calls.push({ url, at: 0 }), slow++, signal = init?.signal, new Promise(() => {})) : fetch(url, init))
    const src = kpSource(60_000, f.env), off = src.subscribe(() => {})
    const seen: string[] = []
    const fixture = JSON.stringify(mapKp(KP_FIXTURE, FX_NOW))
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
  const fx = mapKp(KP_FIXTURE, FX_NOW)
  assert('aurora fixture: maps deterministically, now at Kp 5 with a storm of 7 in the history',
    JSON.stringify(fx) === JSON.stringify(mapKp(KP_FIXTURE, FX_NOW)) && fx.kp23 === 5 && Math.max(...Array.from({ length: KP_SLOTS }, (_, i) => fx[`kp${i}`])) === 7)

  // ── readouts ──
  assert('aurora readout: Kp in thirds, NOAA level words, slot times in UTC',
    kpThirds(4.67).join('') === '5-' && kpThirds(5).join('') === '5' && kpThirds(5.33).join('') === '5+' && kpThirds(0).join('') === '0'
    && levelOf(1.33) === 'QUIET' && levelOf(4.67) === 'G1 STORM' && levelOf(5.67) === 'G2 STORM' && levelOf(9) === 'G5 EXTREME'
    && slotTime(fx.kpEnd, 0, fx.kpEnd + 1) === 'NOW' && slotTime(fx.kpEnd, 4, fx.kpEnd + 1) === 'WED 21:00 UTC', slotTime(fx.kpEnd, 4, fx.kpEnd + 1))
  assert('aurora readout: a latest slot that ended over 6 h ago reads its hour, not NOW',
    slotTime(fx.kpEnd, 0, fx.kpEnd + 9) === 'NOW' && slotTime(fx.kpEnd, 0, fx.kpEnd + 9.5) === 'THU 09:00 UTC', slotTime(fx.kpEnd, 0, fx.kpEnd + 9.5))
  {
    const nowH = fx.kpEnd + 1, said = [1e12, NaN, Infinity, fx.kpEnd + 7.5, undefined].flatMap(e => [slotTime(e, 0, nowH), slotTime(e, 9, nowH)])
    assert('aurora readout: a cached time past now + 6 h, or not a number, is not believed: hours back, never NaN or undefined',
      said.every((x, i) => x === (i % 2 ? '27 H BACK' : 'LATEST')), said.join(' / '))
  }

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
    (c.step ?? 0) > 0 && card.defaults!.slot === 23
    && keyValue(c, 10, 'End') === 23 && keyValue(c, 10, 'Home') === 0 && keyValue(c, 10, 'ArrowRight') === 11 && keyValue(c, 10, 'ArrowLeft') === 9 && keyValue(c, 23, 'ArrowRight') === 23)
  assert('aurora drag: the strip maps left to three days back and right to now', c.map!(3, 120, 0) === 0 && c.map!(141, 120, 0) === 23 && c.map!(72, 60, 0) === 11)
  // the label row as drawn, with the fixture's latest slot an hour old (so the latest reads NOW)
  const nowH = () => Date.now() / 3_600_000, end = Math.floor(nowH()) - 1
  const labels = (ls: ReturnType<typeof draw>) => ls.map(l => l.field.text ?? '').join('|')
  const scene = (t: number, slot: number, p: Pointer[], data: Record<string, number> = {}) => labels(draw(ctxOf(t, { data: { slot, kpEnd: end, ...data }, pointers: p })))
  const when = (back: number) => slotTime(end, back)
  // a tap on slot 9 (the host set the slider there on the press): the card shows slot 9, the value text says the
  // same, and the right arrow steps on to 10 (it used to show NOW for 9 and jump two days back on the next key)
  resetAurora()
  scene(1, 9, [ptr({ down: true, tDown: 1 })]); scene(1.1, 9, [ptr({ tDown: 1, tUp: 1.1 })])
  // @ts-expect-error (#553): open type error, fix and drop this line
  const tapped = scene(1.2, 9, [ptr({ tDown: 1, tUp: 1.1 })]), text9 = c.valueText!(9, { ...card.defaults, kpEnd: end })
  const next = keyValue(c, 9, 'ArrowRight'), stepped = scene(1.3, next ?? 9, [ptr({ tDown: 1, tUp: 1.1 })])
  assert('aurora tap: a tap picks the slot under it; the value text agrees, and the right arrow steps to 10',
    tapped.includes(when(14)) && !tapped.includes('NOW') && text9.startsWith(when(14).toLowerCase()) && next === 10 && stepped.includes(when(13)),
    `${tapped.split('|').find(x => /UTC|NOW/.test(x))} / ${text9} / ${next}`)
  const atNow = scene(1.4, 23, [])
  // @ts-expect-error (#553): open type error, fix and drop this line
  assert('aurora slot: the label reads NOW only on the latest slot', atNow.includes('NOW') && c.valueText!(23, { ...card.defaults, kpEnd: end }).startsWith('now'))
  // a finished tap stays listed while the mouse rests on the card; scrubbing the clock back (a reset) must not replay it
  resetAurora()
  const rest = [ptr({ tDown: 21.05, tUp: 21.1 })]
  for (let t = 20; t <= 21; t += .1) scene(t, 9, [])
  scene(21.05, 9, [ptr({ down: true, tDown: 21.05 })]); scene(21.1, 9, rest)
  scene(21.2, 8, rest) // the left arrow
  scene(15, 8, rest); const replay = scene(15.1, 8, rest), afterReset = auroraState()
  assert('aurora replay: after a tap, a key and a scrub back, the resting pointer moves nothing; slot 8 stays on show',
    replay.includes(when(15)) && !replay.includes('NOW') && afterReset.kp === card.defaults!.kp8, `${replay.split('|').find(x => /UTC|NOW/.test(x))} kp ${afterReset.kp}`)
  // the footer: LIVE while the latest slot is current, DELAYED once it ended over 6 h ago (SAMPLE stays SAMPLE)
  const foot = (e: number, status: number) => scene(30, 23, [], { kpEnd: e, kpStatus: status })
  assert('aurora feed: a live feed whose latest slot ended over 6 h ago says DELAYED and shows the hour, not NOW or LIVE',
    foot(end, 2).includes('live data') && foot(end - 9, 2).includes('live feed, but') && !foot(end - 9, 2).includes('NOW') && foot(end - 9, 0).includes('offline'))
  assert('aurora keys: Space and Enter do nothing on the slider (no button to repeat)', keyValue(c, 10, ' ') === null && keyValue(c, 10, 'Enter') === null)

  // ── describe() in the middle of a press changes nothing ──
  const run = (withDescribe: boolean) => {
    resetAurora()
    const said = (slot: number, p: Pointer[]) => { if (withDescribe) describe(card, { t: 0, data: { slot, kpEnd: end }, pointers: p }) }
    scene(1, 9, [ptr({ down: true, tDown: 1 })]); said(9, [ptr({ down: true, tDown: 1 })])
    scene(1.1, 12, [ptr({ down: true, tDown: 1, x: 50 })]); said(12, [ptr({ tDown: 1, tUp: 1.15, x: 50 })])
    return scene(1.2, 12, [ptr({ tDown: 1, tUp: 1.15, x: 50 })]) + JSON.stringify(auroraState())
  }
  assert('aurora describe: a describe() call mid-press changes nothing', run(true) === run(false))

  // ── a stale host frame (0.8 s or 0.3 s back) keeps the eased Kp and the clock; a fresh board clock starts over ──
  resetAurora()
  for (let t = 20; t <= 21; t += .1) scene(t, 23, [])
  scene(21.1, 6, [])
  const live = auroraState()
  scene(21.1 - .8, 6, [])
  const stale = auroraState()
  scene(21.1 - .3, 6, [])
  const near = auroraState()
  scene(21.2, 6, []); const later = auroraState()
  scene(.2, 6, [])
  const fresh = auroraState()
  assert('aurora stale: a host frame 0.8 s or 0.3 s back keeps the eased Kp and the clock; t under 1 starts over',
    JSON.stringify(stale) === JSON.stringify(live) && JSON.stringify(near) === JSON.stringify(live) && later.lastT === 21.2 && later.kp !== live.kp && fresh.lastT === .2 && fresh.kp === card.defaults!.kp6,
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

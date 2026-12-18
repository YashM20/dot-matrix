/**
 * #18 checks, E4 bindings with sources (editor document v4): a v3 document (and a link, which carries no version) opens
 * as v4 with its LFO given the v3 sine, so it draws as before, and a v4 document validates to itself; each source reads
 * what it should at known times (the LFO shapes, rate and depth; the clock in local time, also where the zone is off by
 * half an hour; the pointer over the card; the fixtures); a binding drives a data key or a layer parameter (sites
 * centre and radius, text column in whole cells); the edits keep a document that opens; and a bound frame sampled the
 * sample worker's way is the main thread's frame dot for dot. `pnpm verify` runs them (group `editor-bindings`).
 * Alone: `node_modules/.bin/tsx scripts/editor/bindings.ts`.
 */
import { addBinding, boundToPointer, boundToTime, normBindings, removeBinding, setBinding, targetsOf } from '../../src/components/editor/bindings'
import { addFrame, blankCard, docFromJSON, docToJSON, EDITOR_VERSION, presetCard, saveChecked, seedDoc, themeOf, validateDoc, type EditorDoc, type EditorFrame } from '../../src/components/editor/doc'
import { readsPointer } from '../../src/components/editor/frameLoop'
import { decodeLink, encodeLink, linkPayload, type LinkPayload } from '../../src/components/editor/link'
import { frameDots, isAnimated } from '../../src/components/editor/render'
import { CONTRIB_FIXTURE_NOW, contribFixture, mapContribs } from '../../src/data'
import { sitesLayer, textLayer, type Binding, type StudioCard } from '../../src/components/studio/doc'
import { paramKey, paramsAt } from '../../src/components/studio/params'
import { bindingsAt, boundValues, DEFAULT_LFO, lfoValue, sourceValue } from '../../src/components/studio/playback'
import { specDots } from '../../src/workers/editorFrames'
import type { EditorFrameRequest } from '../../src/workers/protocol'
import type { DotInstance } from '../../src/engine/types'

type Assert = (name: string, cond: boolean, detail?: string) => void
const near = (a: number, b: number, e = 1e-9) => Math.abs(a - b) <= e
const sameDots = (a: DotInstance[], b: DotInstance[]) => a.length === b.length && JSON.stringify(a) === JSON.stringify(b)
const docOf = (card: StudioCard, v = EDITOR_VERSION): EditorDoc => ({ ...addFrame({ kind: 'dot480.editor', v, name: 'b', frames: [] }, card, { at: { x: 0, y: 0 } }).doc, v })
const src = (key: string, source: Binding['source'], o: Partial<Binding> = {}): Binding => ({ key, kind: 'source', min: 0, max: 1, step: .01, source, ...o })

/** A 40×40 card: a ring (sites) and a word (text), with ids the bindings can name. */
function boundCard(bindings: (ids: { ring: string; word: string }) => Binding[]): StudioCard {
  const c = blankCard({ cols: 40, rows: 40, pitch: 4 }, 'bound')
  const ring = sitesLayer({ id: 'ring', params: { cx: 20, cy: 20, r: 12, spacing: 3 } }), word = textLayer('HI', { id: 'word', params: { col: 4, row: 30 } })
  c.layers = [ring, word]
  c.bindings = bindings({ ring: ring.id, word: word.id })
  return c
}

export async function editorBindingChecks(assert: Assert) {
  // ── v3 → v4: an LFO gets the v3 sine, a stray wave goes, a binding of a missing layer goes; v4 is itself
  const v3card = boundCard(({ ring }) => [src('k', 'lfo'), src('j', 'clock.sec', { lfo: { shape: 'saw', rate: 1, depth: 1 } }), src(paramKey('gone', 'r'), 'lfo'), src(paramKey(ring, 'r'), 'clock.min', { min: 4, max: 12, step: .5 })])
  // a v3 document could not hold a wave on a clock (v4 refuses it): it only arrives through older hand-written JSON, so build it raw
  const v3 = JSON.parse(JSON.stringify(docOf(v3card, 3))) as EditorDoc
  let opened: EditorDoc | undefined, why = ''
  try { opened = docFromJSON(JSON.stringify({ ...v3, frames: v3.frames.map(f => ({ ...f, card: { ...f.card, bindings: f.card.bindings.filter(b => b.key !== 'j') } })) })) } catch (e) { why = String(e) }
  const bs = opened?.frames[0].card.bindings ?? []
  assert('#18 bindings migrate: a v3 document opens as v4; its LFO gets the v3 sine (rate .5, depth 1), a binding of a layer the card lacks goes, the rest stay',
    EDITOR_VERSION === 4 && opened?.v === 4 && bs.length === 2 && JSON.stringify(bs[0].lfo) === JSON.stringify(DEFAULT_LFO) && bs[1].key === paramKey('ring', 'r') && bs[1].lfo === undefined, why || JSON.stringify(bs))
  const stray = normBindings(v3card)
  assert('#18 bindings migrate: a wave on a non-LFO source is dropped by normBindings; validating twice changes nothing; JSON round trip is equal',
    stray.bindings.length === 3 && !('lfo' in stray.bindings[1]) && !!opened && validateDoc(opened) === opened && normBindings(opened.frames[0].card) === opened.frames[0].card && docToJSON(docFromJSON(docToJSON(opened))) === docToJSON(opened))
  const lfo3 = (t: number) => .5 + .5 * Math.sin(t * Math.PI) // the v3 (Studio) formula
  assert('#18 bindings migrate: a migrated LFO reads what v3 drew (.5 + .5 sin(πt)) at any t', [0, .25, .5, 1.3, 7.77, 100.1].every(t => near(boundValues(bs, t, 0)!.k, lfo3(t), 1e-9)))
  const future = (() => { try { docFromJSON(JSON.stringify({ ...v3, v: EDITOR_VERSION + 1 })); return '' } catch (e) { return (e as Error).message } })()
  const seed3 = docFromJSON(JSON.stringify({ ...structuredClone(seedDoc()), v: 3 }))
  assert('#18 bindings migrate: the v3 seed document opens as v4 with every frame; a v5 document is refused', seed3.v === 4 && seed3.frames.length === seedDoc().frames.length && /version/.test(future), future)
  const badRate = (() => { try { docFromJSON(docToJSON(docOf(boundCard(() => [src('k', 'lfo', { lfo: { shape: 'sine', rate: 99, depth: 1 } })])))); return '' } catch (e) { return (e as Error).message } })()
  assert('#18 bindings validate: an LFO rate out of range is refused with a reason', /rate/.test(badRate), badRate)
  // an older link (no version) with a bare LFO opens with the sine
  const d = docOf(v3card), p = linkPayload(d, [d.frames[0].id]) as LinkPayload
  const old = await decodeLink(await encodeLink({ ...p, frames: [{ ...p.frames[0], card: { ...p.frames[0].card, bindings: [src('k', 'lfo')] } }] }))
  const v4link = await decodeLink(await encodeLink(linkPayload(opened!, [opened!.frames[0].id]) as LinkPayload))
  assert('#18 bindings link: an older link with a bare LFO opens with the v3 sine; a v4 frame link carries its bindings as they are',
    JSON.stringify(old.frames[0].card.bindings[0]?.lfo) === JSON.stringify(DEFAULT_LFO) && JSON.stringify(v4link.frames[0].card.bindings) === JSON.stringify(bs))

  // ── each source at known times
  const sine = { ...DEFAULT_LFO, rate: 1 }, at = (shape: typeof sine.shape, t: number, depth = 1) => lfoValue({ shape, rate: 1, depth }, t)
  assert('#18 sources: LFO sine (rate 1 Hz) is .5, 1, .5, 0 at t 0, .25, .5, .75; rate 2 is the same at half the time',
    near(lfoValue(sine, 0), .5) && near(lfoValue(sine, .25), 1) && near(lfoValue(sine, .5), .5) && near(lfoValue(sine, .75), 0) && near(lfoValue({ ...sine, rate: 2 }, .125), 1))
  assert('#18 sources: triangle .5 → 1 → 0 → .5, saw ramps 0 → 1, square is 1 then 0; depth .5 swings .25..75; negative t wraps',
    near(at('triangle', 0), .5) && near(at('triangle', .25), 1) && near(at('triangle', .75), 0) && near(at('triangle', .875), .25)
    && near(at('saw', 0), 0) && near(at('saw', .4), .4) && near(at('saw', .99), .99) && at('square', .1) === 1 && at('square', .6) === 0
    && near(at('sine', .25, .5), .75) && near(at('square', .6, .5), .25) && near(at('saw', -.25), .75))
  const when = new Date(2026, 11, 18, 15, 30, 45, 500).getTime()
  const clocks = () => [sourceValue('clock.sec', 0, when), sourceValue('clock.min', 0, when), sourceValue('clock.hour', 0, when)]
  const [sec, min, hour] = clocks()
  assert('#18 sources: the clock reads local time: 15:30:45.5 is seconds 45.5/60, minutes 30.76/60, hours 15.51/24',
    near(sec, 45.5 / 60) && near(min, (30 * 60 + 45.5) / 3600) && near(hour, (15 * 3600 + 30 * 60 + 45.5) / 86400), `${sec} ${min} ${hour}`)
  // the Studio read minutes from the epoch, a half hour off where the zone is (UTC+5:30); local fields read the wall clock there too
  const tz = process.env.TZ
  process.env.TZ = 'Asia/Kolkata'
  const k = new Date(2026, 11, 18, 9, 10, 0).getTime(), kMin = sourceValue('clock.min', 0, k), kHour = sourceValue('clock.hour', 0, k)
  if (tz === undefined) delete process.env.TZ; else process.env.TZ = tz
  assert('#18 sources: in a zone off by half an hour (Asia/Kolkata) 09:10 reads minutes 10/60 and hours 9.17/24', near(kMin, 10 / 60) && near(kHour, (9 * 60 + 10) / 1440), `${kMin} ${kHour}`)
  const card = boundCard(({ ring }) => [src('px', 'pointer.x'), src('py', 'pointer.y', { min: -2, max: 2 }), src('pd', 'pointer.down'), src(paramKey(ring, 'cx'), 'weather.temp', { min: 0, max: 50 }), src('gh', 'github.today')])
  const pv = bindingsAt(card, 0, 0, { x: 10, y: 30, down: true })!, up = bindingsAt(card, 0, 0, { x: 50, y: -5, down: false })!, none = bindingsAt(card, 0, 0)!
  assert('#18 sources: the pointer reads x and y over the card (clamped to it) mapped onto MIN..MAX, and pressed as 1 / 0; no pointer reads 0',
    near(pv.px, .25) && near(pv.py, 1) && pv.pd === 1 && up.px === 1 && near(up.py, -2) && up.pd === 0 && none.px === 0 && none.pd === 0, JSON.stringify(pv))
  const g = mapContribs(contribFixture(), CONTRIB_FIXTURE_NOW)
  assert('#18 sources: the fixtures read the live board\'s sample data (weather 18.4 °C → .568, GitHub today over the best day)',
    near(pv[paramKey('ring', 'cx')], 50 * (18.4 + 10) / 50, 1e-9) && near(pv.gh, Math.min(1, (g.ghToday as number) / Math.max(1, g.ghBest as number))) && pv.gh > 0)

  // ── layer parameters: a bound ring radius and text column move the dots; positions in whole cells
  const lay = boundCard(({ ring, word }) => [src(paramKey(ring, 'r'), 'lfo', { min: 4, max: 16, step: .5, lfo: { shape: 'saw', rate: 1, depth: 1 } }), src(paramKey(word, 'col'), 'lfo', { min: 2, max: 20, step: 1, lfo: { shape: 'saw', rate: 1, depth: 1 } })])
  const ld = docOf(lay), lf = ld.frames[0]
  const a = frameDots(lf, { t: .1, now: 0 }), b = frameDots(lf, { t: .6, now: 0 }), a2 = frameDots(lf, { t: 1.1, now: 0 })
  assert('#18 layer params: a ring radius and a text column bound to an LFO draw different dots at two phases, and the same one cycle later',
    a.length > 20 && !sameDots(a, b) && sameDots(a, a2), `${a.length} ${b.length}`)
  assert('#18 layer params: positions land on whole cells (col 7.6 → 8), a radius keeps its fraction, an unset one keeps the layer\'s',
    paramsAt({ col: 1, row: 2 }, [['col', 'k']], { k: 7.6 }).col === 8 && paramsAt({ r: 1 }, [['r', 'k']], { k: 7.6 }).r === 7.6 && paramsAt({ r: 3 }, [['r', 'k']], {}).r === 3)
  const still = boundCard(() => [src('k', 'weather.temp')]), timed = boundCard(() => [src('k', 'clock.sec')])
  assert('#18 redraw: an LFO or clock binding makes a still card animate; a pointer one makes it want the pointer; a fixture does neither',
    boundToTime(lay) && isAnimated(timed) && !isAnimated(still) && !boundToTime(still) && boundToPointer(card) && readsPointer({ card } as EditorFrame) && !readsPointer({ card: still } as EditorFrame))

  // ── edits through the pure helpers, and the document still opens
  const e0 = boundCard(() => []), keys = ['k']
  e0.bindings = [{ key: 'k', kind: 'slider', min: -1, max: 3, step: .1 }]
  const e1 = addBinding(e0, keys), e2 = addBinding(e1, keys)
  assert('#18 edits: + BINDING drives the first free target on an LFO (a slider binding of it becomes the source, its range kept), then the next target',
    e1.bindings.length === 1 && e1.bindings[0].source === 'lfo' && e1.bindings[0].min === -1 && e1.bindings[0].max === 3 && e2.bindings[1]?.key === paramKey('ring', 'cx') && targetsOf(e0, keys).length === 1 + 5 + 2)
  const e3 = setBinding(e2, 1, { key: paramKey('word', 'row') }), clash = setBinding(e2, 1, { key: 'k' }), toClock = setBinding(e3, 1, { source: 'clock.hour' }), back = setBinding(toClock, 1, { source: 'lfo' })
  assert('#18 edits: a new target takes its range (a row spans the grid); a target taken by another binding is refused; to a clock drops the wave, back to LFO brings it',
    e3.bindings[1].key === paramKey('word', 'row') && e3.bindings[1].max === 39 && clash === e2 && toClock.bindings[1].lfo === undefined && JSON.stringify(back.bindings[1].lfo) === JSON.stringify(DEFAULT_LFO))
  const lo = setBinding(back, 1, { min: 50 }), shaped = setBinding(lo, 1, { lfo: { shape: 'square', rate: 999 } })
  assert('#18 edits: MIN past MAX moves MAX after it; a wave edit keeps the rate in range; REMOVE drops one; the edited document saves and opens',
    lo.bindings[1].max > lo.bindings[1].min && shaped.bindings[1].lfo?.shape === 'square' && shaped.bindings[1].lfo?.rate === 20 && removeBinding(shaped, 0).bindings.length === 1
    && saveChecked(docOf(shaped), { getItem: () => null, setItem: () => {} }) === true)

  // ── worker = main thread for bound frames: the request carries t, the clock and the pointer
  const wcard = boundCard(({ ring, word }) => [src(paramKey(ring, 'r'), 'lfo', { min: 4, max: 16, step: .5, lfo: { shape: 'triangle', rate: .7, depth: .8 } }), src(paramKey(ring, 'cx'), 'pointer.x', { min: 8, max: 32, step: 1 }), src(paramKey(word, 'col'), 'clock.sec', { min: 2, max: 20, step: 1 })])
  const wf = docOf(wcard).frames[0], theme = themeOf(wf)
  const timer = presetCard('timer'), dk = Object.keys(timer.data)[0] // a reference frame whose preset reads data.progress
  const pf: EditorFrame | undefined = dk ? docOf({ ...timer, bindings: [src(dk, 'lfo', { min: 0, max: 1 })] }).frames[0] : undefined
  const req = (card: number, o: EditorFrameRequest['o'], s?: StudioCard): EditorFrameRequest => ({ kind: 'editor', card, seq: 1, theme, o, px: { w: 10, h: 10 }, ...(s && { spec: s }) })
  const diffs: string[] = [], seen = new Set<string>()
  const os: EditorFrameRequest['o'][] = [{ t: 0, now: when }, { t: .4, now: when + 21_000 }, { t: 1.9, now: when, pointer: { x: 30, y: 4, down: true } }, { t: .9, timeline: true, now: when + 7000 }]
  for (const [i, o] of os.entries()) {
    const mine = frameDots(wf, o), theirs = specDots(req(910, o, i === 0 ? structuredClone(wf.card) : undefined)).dots
    seen.add(JSON.stringify(mine))
    if (!sameDots(mine, theirs)) diffs.push(`${JSON.stringify(o)}: ${mine.length} vs ${theirs.length}`)
    if (pf && !sameDots(frameDots(pf, o), specDots(req(911, o, i === 0 ? structuredClone(pf.card) : undefined)).dots)) diffs.push(`preset ${dk} at ${o.t}`)
  }
  assert('#18 bindings worker: a frame whose ring radius (LFO), centre (pointer) and text column (clock) are bound, and a preset with a bound data key, sample in the worker dot for dot as on the main thread',
    !diffs.length && seen.size === os.length && !!pf, diffs.join(' | ') || `${seen.size} distinct of ${os.length}; preset key ${dk}`)
}

if (process.argv[1]?.replace(/\\/g, '/').endsWith('editor/bindings.ts')) {
  let failed = 0
  await editorBindingChecks((name, cond, detail = '') => { console.log(`${cond ? '✓' : '✗'} ${name}${detail && !cond ? ` · ${detail}` : ''}`); if (!cond) failed++ })
  if (failed) { console.error(`\n${failed} editor binding check(s) failed`); process.exit(1) }
  console.log('\nAll editor binding checks passed')
  process.exit(0)
}

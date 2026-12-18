/**
 * #18 checks, E4 timeline strip and bound layers: the strip's time mapping (a pointer x to a time and back, clamped, to
 * the hundredth; keyboard steps), its lanes (motion, a data key the change moves, each driving binding; a driven key gets
 * no key lane; an LFO lane is its wave, a clock lane is flat and live), the states marked on it, and that a scrubbed t
 * draws that moment on the main thread and in the sample worker alike. Then the bound layer: its hit test, box and
 * marquee follow the values it drew with (`drawn.ts`), not the saved ones; a layer with no binding keeps its saved
 * values; and a key a source drives is named as driven for the DATA panels. `pnpm verify` runs them (group
 * `editor-timeline`). Alone: `node_modules/.bin/tsx scripts/editor/timeline.ts`.
 */
import { driverOf } from '../../src/components/editor/bindings'
import { layerBox } from '../../src/components/editor/direct'
import { addFrame, blankCard, hitLayer, layerBounds, layerDots, lit, pitchOf, themeOf, type EditorDoc } from '../../src/components/editor/doc'
import { drawnAt, drawnData, drawnState, forgetDrawn, noteDrawn } from '../../src/components/editor/drawn'
import { frameDots } from '../../src/components/editor/render'
import { marqueeLayers } from '../../src/components/editor/select'
import { fracAt, lanesOf, laneValue, stateMarks, stepTime, timeAt } from '../../src/components/editor/timeline'
import { sitesLayer, textLayer, type Binding, type StudioCard } from '../../src/components/studio/doc'
import { paramKey } from '../../src/components/studio/params'
import { lfoValue, sourceValue } from '../../src/components/studio/playback'
import { specDots } from '../../src/workers/editorFrames'
import type { EditorFrameRequest } from '../../src/workers/protocol'

type Assert = (name: string, cond: boolean, detail?: string) => void
const near = (a: number, b: number, e = 1e-9) => Math.abs(a - b) <= e
const src = (key: string, source: Binding['source'], o: Partial<Binding> = {}): Binding => ({ key, kind: 'source', min: 0, max: 1, step: .01, source, ...o })
const frameOf = (card: StudioCard) => addFrame({ kind: 'dot480.editor', v: 4, name: 't', frames: [] } as EditorDoc, card, { at: { x: 0, y: 0 } }).doc.frames[0]

/** A 40×40 card: a small ring whose centre column a saw LFO drives from 5 (t = 0) up to 35, and a word nothing drives. */
function movingCard(): StudioCard {
  const c = blankCard({ cols: 40, rows: 40, pitch: 4 }, 'moving')
  c.layers = [sitesLayer({ id: 'ring', params: { cx: 20, cy: 12, r: 3, spacing: 2 } }), textLayer('HI', { id: 'word', params: { col: 4, row: 30 } })]
  c.bindings = [src(paramKey('ring', 'cx'), 'lfo', { min: 5, max: 35, step: 1, lfo: { shape: 'saw', rate: .25, depth: 1 } })]
  return c
}

export function editorTimelineChecks(assert: Assert) {
  // ── time mapping
  assert('#18 strip time: x 0 / half / full of a 300 px lane is 0 / 1.5 / 3 s of a 3 s timeline; past either end clamps; no width reads 0',
    timeAt(0, 300, 3) === 0 && timeAt(150, 300, 3) === 1.5 && timeAt(300, 300, 3) === 3 && timeAt(-40, 300, 3) === 0 && timeAt(900, 300, 3) === 3 && timeAt(10, 0, 3) === 0)
  const xs = Array.from({ length: 301 }, (_, i) => i), L = 4
  const back = xs.every(x => Math.abs(fracAt(timeAt(x, 300, L), L) * 300 - x) <= (.005 / L) * 300 + 1e-9)
  assert('#18 strip time: every px maps to a time to the hundredth and back to within half a hundredth; fracAt clamps',
    back && xs.every(x => near(timeAt(x, 300, L) * 100, Math.round(timeAt(x, 300, L) * 100))) && fracAt(-1, 3) === 0 && fracAt(9, 3) === 1 && fracAt(1, 0) === 0)
  assert('#18 strip keys: arrows step .1 s (Shift 1 s) and stop at the ends; Home and End jump; other keys do nothing',
    stepTime('ArrowRight', 1, 3) === 1.1 && stepTime('ArrowLeft', 1, 3, true) === 0 && stepTime('ArrowRight', 2.95, 3) === 3 && stepTime('Home', 2, 3) === 0 && stepTime('End', 0, 3) === 3 && stepTime('a', 1, 3) === undefined)

  // ── lanes and marks
  const c = movingCard()
  c.data = { v: 0, k: 0 }
  c.states = [{ name: 'calm', data: { v: 0, k: 0 } }, { name: 'loud', data: { v: 8, k: 1 } }]
  c.bindings = [...c.bindings, src('k', 'lfo', { lfo: { shape: 'triangle', rate: 1, depth: .5 } }), src('w', 'clock.min')]
  c.timeline = { length: 3, changeAt: 1.2 }
  const lanes = lanesOf(c, ['v', 'k', 'w'], 0), ids = lanes.map(l => l.id)
  assert('#18 strip lanes: motion first, then the key the change moves (v), then each driving binding; a key a source drives (k) has no key lane',
    JSON.stringify(ids) === JSON.stringify(['motion', 'key:v', `bind:${paramKey('ring', 'cx')}`, 'bind:k', 'bind:w']), ids.join())
  const kl = lanes.find(l => l.id === 'bind:k')!, wl = lanes.find(l => l.id === 'bind:w')!, vl = lanes.find(l => l.id === 'key:v')!
  assert('#18 strip lanes: an LFO lane is its wave at every t; a clock lane is flat at its reading now and says LIVE',
    [0, .3, 1.1, 2.7].every(t => near(laneValue(kl, t)!, lfoValue({ shape: 'triangle', rate: 1, depth: .5 }, t))) && wl.kind === 'binding' && wl.live && /LIVE/.test(wl.sub)
    && [0, 2].every(t => near(laneValue(wl, t)!, sourceValue('clock.min', 0, 0))))
  assert('#18 strip lanes: a key lane holds its first state until the change, ends at the second after it, and is labelled with both values',
    laneValue(vl, 0) === 0 && laneValue(vl, 1.19) === 0 && laneValue(vl, 2.9) === 1 && vl.kind === 'key' && vl.sub === '0 → 8')
  const marks = stateMarks(c), one = stateMarks({ ...c, states: [c.states[0]] })
  assert('#18 strip marks: the first state at 0, the second where the change starts; one state, one mark',
    JSON.stringify(marks) === JSON.stringify([{ name: 'calm', t: 0 }, { name: 'loud', t: 1.2 }]) && one.length === 1 && one[0].t === 0, JSON.stringify(marks))

  // ── a scrubbed t draws that moment, on the main thread and in the worker
  const f = frameOf(movingCard()), theme = themeOf(f)
  const req = (o: EditorFrameRequest['o']): EditorFrameRequest => ({ kind: 'editor', card: 920, seq: 1, theme, o, px: { w: 10, h: 10 }, spec: structuredClone(f.card) })
  const at0 = frameDots(f, { timeline: true, t: 0, now: 0 }), at2 = frameDots(f, { timeline: true, t: 2, now: 0 })
  assert('#18 strip scrub: the frame at t 0 and t 2 differ (the bound ring moved), and the sample worker draws each scrubbed t dot for dot as the canvas',
    JSON.stringify(at0) !== JSON.stringify(at2) && [0, 2].every(t => JSON.stringify(specDots(req({ timeline: true, t, now: 0 })).dots) === JSON.stringify(frameDots(f, { timeline: true, t, now: 0 }))))

  // ── a bound layer is hit and boxed where it drew
  const ring = f.card.layers[0], word = f.card.layers[1], p = pitchOf(f.card)
  forgetDrawn(f.id)
  const before = drawnAt(f)
  noteDrawn(f.id, { t: 0, now: 0 })
  const at = drawnAt(f)!, saved = layerBounds(f, ring)!, drawn = layerBounds(f, ring, at)!
  const cx = (b: number[]) => (b[0] + b[2]) / 2 / p
  assert('#18 bound layer: before a draw there is nothing to follow; after one, the ring\'s box centres on the drawn column 5, not the saved 20',
    before === undefined && at.data[paramKey('ring', 'cx')] === 5 && Math.abs(cx(drawn) - 5.5) < 1 && Math.abs(cx(saved) - 20.5) < 1, `drawn ${cx(drawn)}, saved ${cx(saved)}`)
  const dot = layerDots(f, ring, at).find(lit)!, oldDot = layerDots(f, ring).find(lit)!
  assert('#18 bound layer: a press on a dot the ring drew hits it; a press where it was saved (and is not drawn) hits nothing',
    hitLayer(f, dot.x, dot.y, at)?.id === ring.id && hitLayer(f, oldDot.x, oldDot.y, at) === undefined && hitLayer(f, oldDot.x, oldDot.y)?.id === ring.id)
  const box = layerBox(f, ring)!, wordBox = layerBox(f, word), wordSaved = layerBounds(f, word)
  assert('#18 bound layer: the selection box (layerBox) and the marquee use the drawn place; a layer nothing drives keeps its saved box',
    JSON.stringify(box) === JSON.stringify(drawn) && marqueeLayers(f, [drawn[0], drawn[1], drawn[2], drawn[3]]).includes(ring.id) && !marqueeLayers(f, [saved[0] + p, saved[1] + p, saved[2] - p, saved[3] - p]).includes(ring.id)
    && JSON.stringify(wordBox) === JSON.stringify(wordSaved))
  noteDrawn(f.id, { t: 2, now: 0 })
  const later = layerBox(f, ring)!
  assert('#18 bound layer: drawn again at t 2 (the saw half way: column 20) the box follows', Math.abs(cx(later) - 20.5) < 1, `${cx(later)}`)
  // the timeline previews the change pair: before the change the first state's data, after it the second's
  const sc = { ...movingCard(), states: [{ name: 'a', data: { q: 1 } }, { name: 'b', data: { q: 2 } }], timeline: { length: 3, changeAt: 1 } }
  assert('#18 bound layer: the drawn state is the previewed one live, and the change pair\'s first or second on the timeline',
    drawnState(sc, { t: 0, state: 'b' }) === 'b' && drawnState(sc, { t: .5, timeline: true }) === 'a' && drawnState(sc, { t: 1.5, timeline: true }) === 'b' && drawnData(sc, { t: 1.5, timeline: true, now: 0 }).data.q === 2)
  forgetDrawn(f.id)
  const still = frameOf({ ...movingCard(), bindings: [] })
  noteDrawn(still.id, { t: 0, now: 0 })
  assert('#18 bound layer: a frame with no bound layer follows nothing (its boxes stay on the saved values)', drawnAt(still) === undefined)
  forgetDrawn(still.id)

  // ── a driven key in the DATA panels
  const dc = { bindings: [src('k', 'lfo'), { key: 's', kind: 'slider', min: 0, max: 1, step: .1 } as Binding, src('m', 'pointer.down')] }
  assert('#18 DATA: a key a source drives is named by its source (LFO, POINTER PRESSED); a slider binding or an unbound key is not driven',
    driverOf(dc, 'k') === 'LFO' && driverOf(dc, 'm') === 'POINTER PRESSED' && driverOf(dc, 's') === undefined && driverOf(dc, 'zz') === undefined)
}

if (process.argv[1]?.replace(/\\/g, '/').endsWith('editor/timeline.ts')) {
  let failed = 0
  editorTimelineChecks((name, cond, detail = '') => { console.log(`${cond ? '✓' : '✗'} ${name}${detail && !cond ? ` · ${detail}` : ''}`); if (!cond) failed++ })
  if (failed) { console.error(`\n${failed} editor timeline check(s) failed`); process.exit(1) }
  console.log('\nAll editor timeline checks passed')
  process.exit(0)
}

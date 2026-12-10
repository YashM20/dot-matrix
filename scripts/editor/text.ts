/**
 * #33 checks, on-canvas editing gaps: a double-click selects a word (not all the text), text of several lines typed in
 * place (Enter adds a line; each line set by `textAt` / `T.big`, whole card rows apart), the arc start handle, and the
 * first-visit tip surviving a shared link's prompt. `pnpm verify` runs them through `editorTextChecks()` (group
 * `editor-text`); `scripts/editor.ts` runs them too. Alone: `node_modules/.bin/tsx scripts/editor/text.ts`.
 */
import { addFrame, addLayer, blankCard, docFromJSON, docToJSON, EDITOR_VERSION, frameById, layerDots, lit, seedDoc, type EditorDoc } from '../../src/components/editor/doc'
import { caretAt, caretSpot, charAt, dragSiteHandle, ringCount, siteHandles, textGeo, typedText, withText, wordAt } from '../../src/components/editor/direct'
import { bindTypingInput, commitTyping, startTyping, typeText } from '../../src/components/editor/typing'
import { isLinkStep, markLinkStep, useEditor } from '../../src/components/editor/store'
import { linkPayload, type LinkPayload } from '../../src/components/editor/link'
import { compileCard, historyOf, sitesLayer, textLayer, type SpecLayer, type StudioLayer, type TextLayer } from '../../src/components/studio/doc'
import { lineStep } from '../../src/components/studio/textLines'
import type { DotInstance } from '../../src/engine/types'

type Assert = (name: string, cond: boolean, detail?: string) => void
const TAU = Math.PI * 2

function frameWith(...layers: StudioLayer[]): EditorDoc {
  let d = addFrame({ kind: 'dot480.editor', v: EDITOR_VERSION, name: 't', frames: [] }, blankCard({ cols: 80, rows: 80, pitch: 4 }), { at: { x: 0, y: 0 } }).doc
  for (const l of layers) d = addLayer(d, d.frames[0].id, l)
  return d
}
/** The lit dots of `l` as "x,y" in card cells (through compileCard and the sampler). */
const cells = (l: StudioLayer) => { const d = frameWith(l), f = d.frames[0]; return layerDots(f, f.card.layers.find(x => x.id === l.id)!).filter(lit) }
const key = (ds: DotInstance[], dy = 0) => ds.map(d => `${d.x.toFixed(2)},${(d.y + dy).toFixed(2)},${d.r.toFixed(2)}`).sort().join(' ')

export function editorTextChecks(assert: Assert) {
  // ── a word under a double-click
  const t = 'AB CD\nEF  G'
  assert('#33 word: a double-click on a letter selects its word, on a space the run of spaces; a word stops at a line break',
    wordAt(t, 4).join() === '3,5' && wordAt(t, 0).join() === '0,2' && wordAt(t, 2).join() === '2,3' && wordAt(t, 6).join() === '6,8' && wordAt(t, 8).join() === '8,10' && wordAt(t, 10).join() === '10,11' && wordAt(t, 5).join() === '5,5' && wordAt('', 0).join() === '0,0')
  const two = textLayer('HELLO BIG', { params: { col: 4, row: 10 } }), g2 = textGeo(two)!
  // card cell of the middle of glyph i (5 wide, 6 apart), as the canvas computes it from a pointer
  const mid = (i: number) => 4 + i * 6 + 2.5
  assert('#33 word: the glyph under the pointer is the character a double-click picks (BIG, not HELLO BIG)',
    charAt(g2, mid(7), 13) === 7 && wordAt('HELLO BIG', charAt(g2, mid(7), 13)).join() === '6,9' && charAt(g2, mid(0), 13) === 0 && charAt(g2, 99, 13) === 8 && charAt(g2, -9, 13) === 0)

  // ── lines: Enter keeps a line break; each line is drawn like a one-line layer, `lineStep` rows down
  assert('#33 lines: a text layer keeps its line breaks (\\r\\n folds to one), a spec text stays one line, the cap stays 64',
    typedText('ab\r\ncd', true) === 'AB\nCD' && typedText('ab\ncd') === 'AB CD' && (withText(textLayer('x'), 'a\nb') as TextLayer).params.text === 'A\nB' &&
    ((withText({ id: 's', name: 's', kind: 'spec', tone: 'preset', z: 0, blend: 'normal', visible: true, spec: { kind: 'text', text: 'X', at: [1, 1] } }, 'a\nb') as SpecLayer).spec as { text: string }).text === 'A B' &&
    typedText('a\n'.repeat(40), true).length === 64)
  const step = lineStep({ scale: 1, smooth: false }, 1), stepBig = lineStep({ scale: 1, smooth: false }, 2), stepS = lineStep({ scale: 2, smooth: true }, 1)
  assert('#33 lines: a line is the glyph height and 3 font rows (5×7: 10 rows; T.big on lattice 2: 20; smooth ×2: 40), whole cells', step === 10 && stepBig === 20 && stepS === 40 && lineStep({ scale: 1, smooth: false }, 2.5) === 25, `${step} ${stepBig} ${stepS}`)
  const one = textLayer('AB', { params: { col: 6, row: 8 } }), lineA = textLayer('CD', { params: { col: 6, row: 18 } })
  const both = textLayer('AB\nCD', { params: { col: 6, row: 8 } }), dots = cells(both), parts = key([...cells(one), ...cells(lineA)])
  const single = compileCard({ ...blankCard({ cols: 80, rows: 80, pitch: 4 }), layers: [one] }).layers({ t: 0, data: {} })
  assert('#33 lines: two lines draw exactly the dots of each line as its own text layer, 10 rows apart; one line is still one engine layer',
    dots.length > 0 && key(dots) === parts && single.length === 1 && compileCard({ ...blankCard({ cols: 80, rows: 80, pitch: 4 }), layers: [both] }).layers({ t: 0, data: {} }).length === 2, `${dots.length}`)
  const bigTwo = textLayer('AB\nCD', { lattice: 2, params: { col: 4, row: 4 } }), bigA = textLayer('AB', { lattice: 2, params: { col: 4, row: 4 } }), bigB = textLayer('CD', { lattice: 2, params: { col: 4, row: 24 } })
  const centred = textLayer('WIDE\nI', { params: { col: 40, row: 8, align: 'center' } }), cW = textLayer('WIDE', { params: { col: 40, row: 8, align: 'center' } }), cI = textLayer('I', { params: { col: 40, row: 18, align: 'center' } })
  assert('#33 lines: T.big lines sit 20 card rows apart on their own lattice; centred lines centre each on its own (dot-aligned)',
    key(cells(bigTwo)) === key([...cells(bigA), ...cells(bigB)]) && key(cells(centred)) === key([...cells(cW), ...cells(cI)]))
  const blank = textLayer('A\n\nB', { params: { col: 6, row: 8 } }), lB = textLayer('B', { params: { col: 6, row: 28 } })
  assert('#33 lines: an empty line keeps its place (the next line goes two steps down)', key(cells(blank)) === key([...cells(textLayer('A', { params: { col: 6, row: 8 } })), ...cells(lB)]))

  // ── carets on several lines: every line's carets in its own glyph gaps, a press picks the line by its row
  const g = textGeo(both)!, tops = g.lines.map(l => l.top).join()
  const gapsClear = g.lines.every(line => line.carets.slice(1, -1).every(c => dots.every(d => Math.abs(d.x / 4 - .5 - c) >= .5 - 1e-6 || d.y / 4 - .5 < line.top || d.y / 4 - .5 > line.top + g.h)))
  assert('#33 lines: the text geometry has a line per line (tops 8 and 18, starts 0 and 3); carets on each line sit in glyph gaps',
    g.lines.length === 2 && tops === '8,18' && g.lines[1].start === 3 && g.bottom === 25 && gapsClear, `${tops} ${g.lines.map(l => l.start)} ${g.bottom}`)
  assert('#33 lines: a press on line 2 puts the caret on line 2; a caret index is drawn on its own line',
    caretAt(g, 6.2, 20) === 3 && caretAt(g, 99, 21) === 5 && caretAt(g, 99, 9) === 2 && caretSpot(g, 4).line.top === 18 && caretSpot(g, 2).line.top === 8 && caretSpot(g, 3).x === g.lines[1].left)

  // ── typing: a line break typed on the canvas stays in the layer (through the store and a stand-in input)
  let d = frameWith(); const tx = textLayer('OLD', { params: { col: 4, row: 4 } }), FID = d.frames[0].id
  d = addLayer(d, FID, tx)
  useEditor.setState({ h: historyOf(d), note: '' })
  const fake = { value: '', selectionStart: 0 as number | null, selectionEnd: 0 as number | null, focus() {}, select() {}, blur() {}, setSelectionRange(a: number, b: number) { this.selectionStart = a; this.selectionEnd = b } }
  bindTypingInput(fake as unknown as HTMLTextAreaElement)
  startTyping(FID, tx.id, { range: [0, 1] })
  const ranged = `${fake.selectionStart},${fake.selectionEnd}`
  fake.value = 'ab\ncd'; fake.selectionStart = 5; typeText(fake.value)
  bindTypingInput(null); commitTyping()
  const saved = (frameById(useEditor.getState().h.present, FID)!.card.layers.find(l => l.id === tx.id) as TextLayer).params.text
  const back = docFromJSON(docToJSON(useEditor.getState().h.present)).frames[0].card.layers.find(l => l.id === tx.id) as TextLayer
  assert('#33 lines: a double-click starts typing with its word selected; a typed line break stays in the layer and through save and load',
    ranged === '0,1' && saved === 'AB\nCD' && back.params.text === 'AB\nCD' && useEditor.getState().h.past.length === 1, `${ranged} ${JSON.stringify(saved)} ${JSON.stringify(back.params.text)}`)

  // ── the arc start handle
  const ring = sitesLayer({ params: { shape: 'ring', cx: 40, cy: 40, r: 20, spacing: 4.5, start: 0, sweep: TAU } })
  const f = frameWith(ring).frames[0], n = ringCount(20, 4.5), stp = TAU / n, q = { ...ring, params: { ...ring.params, sweep: 10 * stp } }
  const ids = (l: typeof ring) => siteHandles(f, l).map(h => h.id).join()
  const at = (a: number) => [(40.5 + 20 * Math.sin(a)) * 4, (40.5 - 20 * Math.cos(a)) * 4] as const
  const fwd = dragSiteHandle(f, q, 'start', ...at(3.2 * stp)), back3 = dragSiteHandle(f, q, 'start', ...at(-3.1 * stp))
  const past = dragSiteHandle(f, q, 'start', ...at(14 * stp)), round = dragSiteHandle(f, { ...q, params: { ...q.params, sweep: (n - 2) * stp } }, 'start', ...at(-3 * stp))
  const near = (a: number, b: number) => Math.abs(a - b) < 1e-9
  const sh = siteHandles(f, q).find(h => h.id === 'start')!
  assert('#33 arc start: an arc has a start handle at its first dot; a full ring has none (its sweep handle sits there)', ids(q) === 'c,r,sweep,start' && ids(ring) === 'c,r,sweep' && near(sh.x, 40.5 * 4) && near(sh.y, 20.5 * 4), `${ids(q)} / ${ids(ring)}`)
  assert('#33 arc start: dragging the start moves it in whole site steps while the end stays put (forward and back)',
    near(fwd.params.start, 3 * stp) && near(fwd.params.sweep, 7 * stp) && near(back3.params.start, TAU - 3 * stp) && near(back3.params.sweep, 13 * stp), `${fwd.params.start / stp} ${fwd.params.sweep / stp} ${back3.params.start / stp} ${back3.params.sweep / stp}`)
  assert('#33 arc start: past the end the arc keeps one step; all the way round it is the full ring', near(past.params.start, 9 * stp) && near(past.params.sweep, stp) && round.params.sweep === TAU, `${past.params.start / stp} ${past.params.sweep / stp} ${round.params.sweep}`)
  const arcDots = cells(fwd), ringDots = cells(ring)
  assert('#33 arc start: the moved arc draws its 8 dots, each on a dot of the full ring', arcDots.length === 8 && arcDots.every(a => ringDots.some(r => Math.abs(r.x - a.x) < 1e-6 && Math.abs(r.y - a.y) < 1e-6)), `${arcDots.length}`)

  // ── the first-visit tip: the undo step a kept link makes is marked, an edit after it is not
  const seed = seedDoc()
  useEditor.setState({ h: historyOf(seed) })
  const p = linkPayload(seed, [seed.frames[0].id]) as LinkPayload
  useEditor.getState().stageLink(p).confirm(); markLinkStep()
  const linked = useEditor.getState().h.past
  useEditor.getState().edit(x => ({ ...x, name: 'edited' }))
  assert('#33 tip: keeping a shared link marks its undo step as not an edit (the tip stays); the visitor\'s next edit is one', linked.length === 1 && isLinkStep(linked) && !isLinkStep(useEditor.getState().h.past))
}

if (process.argv[1]?.replace(/\\/g, '/').endsWith('editor/text.ts')) {
  let failed = 0
  editorTextChecks((name, cond, detail = '') => { console.log(`${cond ? '✓' : '✗'} ${name}${detail && !cond ? ` · ${detail}` : ''}`); if (!cond) failed++ })
  if (failed) { console.error(`\n${failed} editor text check(s) failed`); process.exit(1) }
  console.log('\nAll editor text checks passed')
  process.exit(0)
}

/**
 * Checks for the DESK board's printer (#464, src/widgets/boards/desk*.ts):
 * - Determinism: the same t gives the same dots in any call order; the paper at t and t + one receipt is bit-equal.
 * - The receipt: every line sits inside its form and print bands; below the stipple every block (a line, the barcode,
 *   TOTAL, a hero line) has a blank row round it and the last row before the perforation is blank; a receipt is
 *   printed and out well before the next one starts; at rest the whole receipt shows above the tear bar.
 * - The one red: the TOTAL line only, at rest and while it prints.
 * - The head: it fires only while it sweeps a band, and the pins it lights are the band's ink under it.
 * - Input: a tap on the paper or PRINT prints another (no jump: it starts when this one is out); a drag down the paper
 *   or TEAR tears the receipt off along the perforation; typed words print as hero lines on the next receipt.
 * - Reduced motion: a still of a finished receipt, read again when the visit moves on; PRINT runs the clock (`playing`)
 *   until the receipt is out, then stops.
 * - The visit note (src/site/visit.ts): boards in the order last opened, once each; a card page is the last card.
 * - The last card's stipple never runs a card that keeps state (a game): its layers are not called; the boards and
 *   cards it skips are the ones the worker build stubs (vite.config.ts `mainThreadOnly`).
 * - Frame time: layers + sample ≤ 4 ms (median, warm × load).
 * Called from verify.ts (`deskChecks(assert)`); also alone: `node_modules/.bin/tsx scripts/desk.ts`.
 */
import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { sampleLayers } from '../src/engine/sampler/gridSampler'
import { dot480 } from '../src/engine/theme/tokens'
import type { Pointer } from '../src/engine/context'
import type { DotInstance } from '../src/engine/types'
import { textId } from '../src/data/text'
import { noteView, seen } from '../src/site/visit'
import { withChrome, type WidgetContext } from '../src/widgets/types'
import { P, STILL, deskPlaying, deskPrinter as card, deskState, resetDesk } from '../src/widgets/boards/desk'
import { BAND, BANDS, COLS, FIRST, FORM, L2, LR, ROW, receiptOf } from '../src/widgets/boards/desk-receipt'
import { planOf, printAt } from '../src/widgets/boards/desk-print'
import { PT, PY, TB, cells } from '../src/widgets/boards/desk-paint'
import { DEMO, MAIN_THREAD_BOARDS, MAIN_THREAD_CARDS, canSample, visitNow } from '../src/widgets/boards/desk-visit'
import { registeredPreset } from '../src/widgets/registry'
import type { WidgetPreset } from '../src/widgets/types'
import { fmtLoaded, medianLoaded } from './lib/load'

type Assert = (name: string, cond: boolean, detail?: string) => void
const draw = withChrome(card), active = dot480.dotActive, pitch = card.grid.pitch ?? 2.25
// a live frame carries the card's grid, as DotCanvas sends it (a call without one only draws, #565)
const ctxOf = (t: number, extra: Partial<WidgetContext> = {}): WidgetContext => ({ t, grid: card.grid, ...extra, data: { ...card.defaults, ...extra.data } })
const frame = (t: number, extra: Partial<WidgetContext> = {}): DotInstance[] => sampleLayers(draw(ctxOf(t, extra)), card.grid, card.style, dot480)
const hash = (d: DotInstance[]) => createHash('sha1').update(d.map(x => `${x.x.toFixed(3)},${x.y.toFixed(3)},${x.r.toFixed(3)},${x.opacity.toFixed(3)},${x.color}`).join(';')).digest('hex')
const redRows = (d: DotInstance[]) => d.filter(x => x.color === active && x.r > 0).map(x => x.y / pitch)
const pointer = (x: number, y: number, down: boolean, t: number, tDown = t): Pointer => ({ id: 1, x, y, inside: true, down, tDown, tUp: down ? 0 : t, vx: 0, vy: 0, pressure: down ? .5 : 0, up: !down })

export async function deskChecks(assert: Assert): Promise<void> {
  // ── the receipt ──
  for (const typed of ['', 'HELLO', 'HELLO THERE']) {
    const r = receiptOf({ ...DEMO, typed }), name = typed ? `a typed (${typed.split(' ').length} line) receipt` : 'a receipt'
    let outside = 0
    for (let y = 0; y < FORM; y++) for (let x = 0; x < COLS; x++) if (r.ink1[y * COLS + x] && (y < FIRST || y >= FIRST + BANDS * BAND)) outside++
    for (let y = 0; y < LR; y++) for (let c = 0; c < L2; c++) if (r.ink2[y * L2 + c] > .02 && (2 * y < FIRST || 2 * y + 1 >= FORM)) outside++
    assert(`desk: ${name} prints inside its form's bands`, outside === 0, `${outside} dots outside`)
    const end = planOf(r).end
    assert(`desk: ${name} is printed and out in ${end.toFixed(1)} s, at least 2 s before the next`, end <= P - 2)
    assert(`desk: ${name} prints its words`, !typed || typed.split(' ').every(w => r.text.includes(w)), r.text)
    // blocks below the stipple: runs of inked rows, each with a blank row round it
    const inked = (y: number) => r.ink1.subarray(y * COLS, (y + 1) * COLS).some(Boolean) || r.ink2.subarray((y >> 1) * L2, ((y >> 1) + 1) * L2).some(v => v > .02)
    let runs = 0
    for (let y = ROW.site; y < FORM; y++) if (inked(y) && !inked(y - 1)) runs++
    const want = typed ? (typed.includes(' ') ? 3 : 4) : 5
    assert(`desk: ${name} keeps a blank row round each block, and off the perforation`, runs === want && !inked(ROW.site - 1) && !inked(FORM - 1), `${runs} blocks, want ${want}`)
  }
  assert('desk: at rest the whole form shows between the paper\'s top and the tear bar', TB - FORM + ROW.date >= PT && TB === PY - FIRST)

  // ── determinism and the loop ──
  resetDesk()
  const a = hash(frame(3.2)); frame(9.1); frame(1)
  resetDesk(); frame(1); const b = hash(frame(3.2))
  assert('desk: the same t gives the same dots in any order', a === b)
  resetDesk(); draw(ctxOf(4.3)); const p0 = Float32Array.from(cells)
  resetDesk(); draw(ctxOf(4.3 + P)); const p1 = Float32Array.from(cells)
  assert('desk: the paper at t and t + one receipt is the same', p0.every((v, i) => v === p1[i]))

  // ── the one red ──
  resetDesk()
  const rest = redRows(frame(STILL)), totalTop = TB - FORM + ROW.total, totalEnd = totalTop + 14
  assert('desk: at rest the red is the TOTAL line only', rest.length > 20 && rest.every(y => y >= totalTop - 1 && y <= totalEnd + 1), `${rest.length} red dots, rows ${Math.min(...rest).toFixed(0)}..${Math.max(...rest).toFixed(0)}`)
  let stray = 0
  resetDesk()
  for (let t = 0; t < P; t += .25) {
    const top = PY + ROW.total - printAt(receiptOf(DEMO), t).feed
    stray += redRows(frame(t)).filter(y => ![0, -FORM, -2 * FORM].some(o => y - (top + o) >= -1 && y - (top + o) <= 15)).length
  }
  assert('desk: no red anywhere but TOTAL while it prints', stray === 0)

  // ── the head ──
  const r = receiptOf(DEMO)
  let idleFire = 0, wrong = 0
  for (let u = 0; u < planOf(r).end + 1; u += .05) {
    const st = printAt(r, u)
    if (st.firing && (st.band < 0 || st.band >= BANDS)) idleFire++
    if (!st.firing) continue
    resetDesk(); draw(ctxOf(u))
    for (let j = 0; j < BAND; j++) {
      const row = st.feed + j, ink = r.ink1[row * COLS + st.head] || (r.ink2[(row >> 1) * L2 + (st.head >> 1)] > .02 ? 1 : 0)
      if (!!ink !== (cells[(PY + j) * COLS + st.head] === 1)) wrong++
    }
  }
  assert('desk: the head fires only on a band, and lights the pins of the ink under it', idleFire === 0 && wrong === 0, `${idleFire} idle, ${wrong} wrong pins`)

  // ── input ──
  resetDesk(); frame(5)
  frame(5.1, { pointers: [pointer(70, 50, true, 5.1)] }); frame(5.2, { pointers: [pointer(70, 50, false, 5.2, 5.1)] })
  let s = deskState()
  assert('desk: a tap while printing queues the next receipt (no jump)', s.queue && s.k0 === 0, JSON.stringify(s))
  frame(planOf(receiptOf(DEMO)).end + .3)
  s = deskState()
  assert('desk: the queued receipt starts when this one is out', !s.queue && s.own && s.k0 === 1, JSON.stringify(s))
  resetDesk(); frame(14)
  frame(14.05, { data: { print: 1 }, focus: 'print' }); frame(14.1, { focus: 'print' })
  s = deskState()
  assert('desk: Space on PRINT at rest prints another at once', s.own && s.k0 === 1 && Math.abs(s.t0 - 14.05) < 1e-9, JSON.stringify(s))
  resetDesk(); frame(14)
  frame(14.1, { pointers: [pointer(70, 40, true, 14.1)] }); frame(14.2, { pointers: [pointer(70, 60, true, 14.1)] }); frame(14.3, { pointers: [pointer(70, 60, false, 14.3, 14.1)] })
  s = deskState()
  assert('desk: a drag down the paper tears the receipt off at the perforation', s.cut === FORM, JSON.stringify(s))
  frame(15)
  const rise = printAt(receiptOf(DEMO), 15 - 14.3).feed - FIRST
  let above = 0
  for (let y = PT; y < TB - 1 - rise; y++) for (let x = 0; x < COLS; x++) if (cells[y * COLS + x] > 0) above++
  assert('desk: once torn off, no paper shows above the tear bar until the next receipt rises', above === 0, `${above} dots`)
  resetDesk(); frame(14)
  frame(14.05, { data: { tear: 1 }, focus: 'tear' })
  assert('desk: Space on TEAR tears it off too', deskState().cut === FORM)
  resetDesk(); frame(3)
  const words = textId('HELLO THERE', true)
  frame(3.1, { data: { words } }); frame(12, { data: { words } })
  s = deskState()
  assert('desk: typed words print on the next receipt', s.k0 === 1 && s.typedOn.get(1) === 'HELLO THERE', JSON.stringify([...s.typedOn]))

  // ── reduced motion ──
  resetDesk()
  const still = hash(frame(0, { reducedMotion: true }))
  assert('desk: reduced motion holds a still of a finished receipt', still === hash(frame(7, { reducedMotion: true })) && !deskPlaying())
  frame(0, { reducedMotion: true, data: { print: 1 }, focus: 'print' })
  assert('desk: under reduced motion PRINT asks for the clock', deskPlaying())
  resetDesk(); frame(0, { reducedMotion: true })
  frame(0, { reducedMotion: true, data: { print: 1 }, pressed: 'print', pointers: [pointer(70, 137, true, 0)] })
  frame(0, { reducedMotion: true, pointers: [pointer(70, 137, false, 0, 0)] })
  assert('desk: under reduced motion a click on PRINT asks for the clock too, once', deskPlaying() && deskState().wait)
  resetDesk(); frame(0, { reducedMotion: true }); frame(0, { reducedMotion: true, data: { print: 1 }, focus: 'print' })
  let t = 30, n = 0
  while (deskPlaying() && n++ < 400) { frame(t, { reducedMotion: true, playing: true }); t += .1 }
  assert('desk: the clock runs until the receipt is out, then the card is a still again', !deskPlaying() && n < 400 && deskState().k0 === 1, `${n} frames`)
  resetDesk(); frame(0, { reducedMotion: true })
  frame(0, { reducedMotion: true, data: { words } })
  assert('desk: under reduced motion a typed line comes out at once, finished', !deskPlaying() && deskState().typedOn.get(1) === 'HELLO THERE' && hash(frame(0, { reducedMotion: true, data: { words } })) === hash(frame(5, { reducedMotion: true, data: { words } })))
  resetDesk(); frame(0, { reducedMotion: true }); frame(0, { reducedMotion: true, data: { print: 1 }, focus: 'print' })
  t = 30; n = 0
  while (deskPlaying() && n++ < 400) { frame(t, { reducedMotion: true, playing: true }); t += .1 }
  assert('desk: that still is the new receipt, finished', hash(frame(0, { reducedMotion: true })) === hash(frame(9, { reducedMotion: true })))

  // ── the visit note ──
  seen.boards = []; seen.card = ''
  noteView('mosaic', undefined); noteView('levels', undefined); noteView('mosaic', undefined); noteView('mosaic', undefined); noteView(undefined, 'thermal-monitor')
  assert('desk: the visit note keeps boards once each, last opened last, and the last card page', seen.boards.join() === 'levels,mosaic' && seen.card === 'thermal-monitor', JSON.stringify(seen))
  seen.boards = []; seen.card = ''
  await import('../src/widgets/index')
  resetDesk()
  const before = hash(frame(0, { reducedMotion: true }))
  seen.boards = ['mosaic', 'levels']
  const after = hash(frame(0, { reducedMotion: true })), rebuilt = visitNow('desk-printer', '').boards
  seen.boards = []
  assert('desk: a reduced-motion still is read again when the visit moves on', before !== after && rebuilt === 3 && hash(frame(0, { reducedMotion: true })) === before)

  // ── the last card's stipple ──
  const poise = registeredPreset('arc-poise')
  if (poise) {
    const layers = poise.layers
    let calls = 0
    poise.layers = ctx => { calls++; return layers(ctx) }
    seen.card = 'arc-poise'
    try { visitNow('desk-printer', '') } finally { poise.layers = layers; seen.card = '' }
    assert('desk: the receipt never runs a game card to sample it (its state stays as it was)', calls === 0 && !canSample(poise), `${calls} calls`)
  } else assert('desk: the game card for the stipple check is registered', false)
  const vite = readFileSync(new URL('../vite.config.ts', import.meta.url), 'utf8')
  const stubbed = [...(/mainThreadOnly\(\{([^}]*)\}\)/.exec(vite)?.[1] ?? '').matchAll(/'\/([^']+)':/g)].map(m => m[1].replace(/\/index$/, ''))
  const boards = stubbed.filter(k => k.startsWith('boards/')).map(k => k.slice(7)).sort()
  const cards = await Promise.all(stubbed.filter(k => !k.startsWith('boards/')).map(async k => Object.values(await import(`../src/widgets/boards/${k}.ts`) as Record<string, unknown>)
    .filter((v): v is WidgetPreset => !!v && typeof v === 'object' && 'layers' in v && 'id' in v).map(p => p.id)))
  const cardIds = cards.flat().sort()
  assert('desk: the stipple skips the boards and cards the worker build stubs', boards.join() === [...MAIN_THREAD_BOARDS].sort().join() && cardIds.join() === [...MAIN_THREAD_CARDS].sort().join(), `${boards} / ${cardIds}`)

  // ── frame time ──
  resetDesk()
  frame(0); frame(2)
  const m = medianLoaded(i => sampleLayers(draw(ctxOf(1.5 + i * .37)), card.grid, card.style, dot480).length, 15)
  assert('desk: a frame (layers + sample) in ≤ 4 ms (median, warm × load)', m.ms <= 4 * m.load, fmtLoaded(m))
  resetDesk()
}

const self = process.argv[1]?.replace(/\\/g, '/')
if (self && import.meta.url.endsWith(self.split('/').slice(-2).join('/'))) {
  const { assert, done } = (await import('./lib/check')).checker('desk')
  await deskChecks(assert)
  done()
}

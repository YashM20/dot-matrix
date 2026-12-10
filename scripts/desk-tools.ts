/**
 * Checks for the DESK board's calculator and label maker (#618, src/widgets/boards/desk-calc.ts, desk-label.ts):
 * - Calculator: keys add and subtract, TOTAL prints the sum and starts again, C clears the entry then the sum; a
 *   pointer press counts once (its button data going up is the same press); the newest line prints on the print row
 *   and then rolls up a line, and leaves the top of the tape whole; the demo is a pure function of t; the one red is the
 *   TOTAL line.
 * - Label maker: a turn of the wheel moves the letter in the hub by as much, from the letter the demo showed; PUNCH
 *   punches that letter; a typed word is punched letter by letter, in order; the demo is a pure function of t.
 * - Both: a frame (layers + sample) in ≤ 4 ms (median, warm × load), like the printer.
 * Called from verify.ts (`deskToolChecks(assert)`); also alone: `node_modules/.bin/tsx scripts/desk-tools.ts`.
 */
import { createHash } from 'node:crypto'
import { sampleLayers } from '../src/engine/sampler/gridSampler'
import { dot480 } from '../src/engine/theme/tokens'
import type { Pointer } from '../src/engine/context'
import type { DotInstance } from '../src/engine/types'
import { textId } from '../src/data/text'
import { withChrome, type WidgetContext, type WidgetPreset } from '../src/widgets/types'
import { LOOP, TAPE, calcState, deskCalc, resetCalc } from '../src/widgets/boards/desk-calc'
import { CHARS, LABEL_STILL, demoAt as labelDemo, deskLabel, labelState, resetLabel } from '../src/widgets/boards/desk-label'
import { fmtLoaded, medianLoaded } from './lib/load'

type Assert = (name: string, cond: boolean, detail?: string) => void
const pitch = 2.25, active = dot480.dotActive
const ctxOf = (p: WidgetPreset, t: number, extra: Partial<WidgetContext> = {}): WidgetContext => ({ t, grid: p.grid, ...extra, data: { ...p.defaults, ...extra.data } })
const sample = (p: WidgetPreset, ctx: WidgetContext): DotInstance[] => sampleLayers(withChrome(p)(ctx), p.grid, p.style, dot480)
const hash = (d: DotInstance[]) => createHash('sha1').update(d.map(x => `${x.x.toFixed(3)},${x.y.toFixed(3)},${x.r.toFixed(3)},${x.color}`).join(';')).digest('hex')
const pointer = (x: number, y: number, down: boolean, t: number, tDown: number): Pointer => ({ id: 1, x, y, inside: true, down, tDown, tUp: down ? 0 : t, vx: 0, vy: 0, pressure: down ? .5 : 0, up: !down })

/** Press keys on a still calculator (reduced motion): each press is its button's data going up, then down. */
function stillPresses(p: WidgetPreset, keys: string[]) {
  for (const k of keys) {
    p.layers(ctxOf(p, 0, { reducedMotion: true, data: { [k]: 1 } }))
    p.layers(ctxOf(p, 0, { reducedMotion: true }))
  }
}

export async function deskToolChecks(assert: Assert): Promise<void> {
  // ── calculator: the sums ──
  resetCalc()
  stillPresses(deskCalc, ['c1', 'c2', 'c5', 'cadd', 'c4', 'c8', 'cadd', 'c3', 'c0', 'csub', 'ctot'])
  let s = calcState(), mine = s.lines.slice(-5).map(l => l.text)
  assert('desk-calc: 125 + 48 + 30 - TOTAL prints 143 *', mine.join('|') === '125 +|48 +|30 -|143 *|' && s.sum === 0, mine.join('|'))
  assert('desk-calc: only the TOTAL line is red', s.lines.slice(-5).every(l => l.red === l.text.endsWith('*')))
  stillPresses(deskCalc, ['c9', 'cadd', 'c7', 'cclr'])
  s = calcState()
  assert('desk-calc: C clears the entry and keeps the sum', s.entry === '' && s.sum === 9, `entry ${s.entry} sum ${s.sum}`)
  stillPresses(deskCalc, ['cclr'])
  assert('desk-calc: a second C clears the sum', calcState().sum === 0)
  const r = sample(deskCalc, ctxOf(deskCalc, 0, { reducedMotion: true })).filter(d => d.color === active && d.r > 0)
  assert('desk-calc: the red sits on the tape', r.length > 10 && r.every(d => d.x / pitch >= TAPE.x0 && d.x / pitch <= TAPE.x1 && d.y / pitch < TAPE.cut), `${r.length} red dots`)

  // ── calculator: a pointer press counts once, and the line prints on the print row ──
  resetCalc()
  const key = (id: string) => deskCalc.controls!.find(c => c.key === id)!.box, at = (id: string): [number, number] => { const [x, y, w, h] = key(id); return [x + w / 2, y + h / 2] }
  let t = 30
  for (const id of ['c7', 'cadd']) {
    const [x, y] = at(id), t0 = t
    deskCalc.layers(ctxOf(deskCalc, t, { pointers: [pointer(x, y, true, t, t0)], pressed: id }))
    t += 1 / 12
    deskCalc.layers(ctxOf(deskCalc, t, { pointers: [pointer(x, y, true, t, t0)], pressed: id, data: { [id]: 1 } }))
    t += 1 / 12
    deskCalc.layers(ctxOf(deskCalc, t, { pointers: [pointer(x, y, false, t, t0)] }))
    t += 1 / 12
  }
  s = calcState()
  assert('desk-calc: a tap is one press (its data going up is the same press)', s.own && s.lines[s.lines.length - 1].text === '7 +' && s.lines.filter(l => l.text === '77 +').length === 0, s.lines.map(l => l.text).join('|'))
  const printing = s.lines[s.lines.length - 1].at + .15
  const rows = sample(deskCalc, ctxOf(deskCalc, printing)).filter(d => d.r > 0 && d.x / pitch > TAPE.x0 + 1 && d.x / pitch < TAPE.x1 - 1 && d.y / pitch < TAPE.cut).map(d => Math.floor(d.y / pitch))
  assert('desk-calc: the newest line prints on the print row, under the lines before it', rows.some(y => y >= TAPE.print && y <= TAPE.print + 6) && rows.some(y => y < TAPE.print - 2), `rows ${[...new Set(rows)].sort((a, b) => a - b).join(',')}`)

  // ── calculator: the demo ──
  resetCalc(); const a1 = hash(sample(deskCalc, ctxOf(deskCalc, 5.3))); sample(deskCalc, ctxOf(deskCalc, 11)); resetCalc(); sample(deskCalc, ctxOf(deskCalc, 2))
  const a2 = hash(sample(deskCalc, ctxOf(deskCalc, 5.3)))
  assert('desk-calc: the demo gives the same dots at the same t in any order', a1 === a2)
  // a line leaves the top of the tape whole (#641: the top line was cut in half by the paper's edge as the tape rolled):
  // every run of inked rows on the tape is a whole 7-row line, across a loop of the demo and in the still
  resetCalc()
  const cut: string[] = []
  for (let k = -1; k <= LOOP * 10; k++) {
    const t = LOOP + k / 10, still = k < 0
    const tape = sample(deskCalc, ctxOf(deskCalc, t, { reducedMotion: still })).filter(d => d.r > 0 && d.x / pitch > TAPE.x0 + 1 && d.x / pitch < TAPE.x1 - 1)
    const inked = [...new Set(tape.map(d => Math.floor(d.y / pitch)).filter(y => y >= TAPE.top && y < TAPE.cut))].sort((a, b) => a - b)
    const runs: number[][] = []
    for (const y of inked) { const last = runs[runs.length - 1]; if (last && last[last.length - 1] === y - 1) last.push(y); else runs.push([y]) }
    const part = runs.find(r => r.length !== 7)
    if (part && cut.length < 3) cut.push(`${still ? 'still' : `t ${t.toFixed(2)}`}: rows ${part[0]}-${part.at(-1)}`)
  }
  resetCalc()
  assert('desk-calc: a line leaves the top of the tape whole, never cut by the paper\'s edge', !cut.length, cut.join(', '))

  // ── label maker: the wheel and PUNCH ──
  resetLabel()
  const t1 = 40.2, demo = Math.round(labelDemo(t1 + .1).wheel) % CHARS.length
  deskLabel.layers(ctxOf(deskLabel, t1, { data: { wheel: 0 } }))
  deskLabel.layers(ctxOf(deskLabel, t1 + .1, { data: { wheel: 3 } }))
  let l = labelState()
  assert('desk-label: a turn of 3 moves the hub 3 letters on from the demo\'s', l.own && l.shown === (demo + 3) % CHARS.length, `${CHARS[demo]} → ${CHARS[l.shown]}`)
  const want = CHARS[l.shown], n0 = l.tape.length
  deskLabel.layers(ctxOf(deskLabel, t1 + .2, { data: { wheel: 3, punch: 1 } }))
  deskLabel.layers(ctxOf(deskLabel, t1 + .3, { data: { wheel: 3, punch: 0 } }))
  l = labelState()
  assert('desk-label: PUNCH punches the letter in the hub', l.tape.length === n0 + 1 && l.tape[l.tape.length - 1].ch === want, l.tape.map(p => p.ch).join(''))

  // ── label maker: a typed word ──
  const word = textId('Hi 42')
  for (let k = 0; k < 60; k++) deskLabel.layers(ctxOf(deskLabel, t1 + 1 + k / 12, { data: { wheel: 3, word } }))
  l = labelState()
  assert('desk-label: a typed word is punched on a new label, in order', l.tape.map(p => p.ch).join('') === 'HI 42' && l.run === 0, l.tape.map(p => p.ch).join(''))
  resetLabel()
  deskLabel.layers(ctxOf(deskLabel, 0, { reducedMotion: true, data: { word } }))
  assert('desk-label: in a still a typed word is punched at once', labelState().tape.map(p => p.ch).join('') === 'HI 42')

  // ── label maker: the demo ──
  resetLabel(); const b1 = hash(sample(deskLabel, ctxOf(deskLabel, 8.1))); sample(deskLabel, ctxOf(deskLabel, 15)); resetLabel(); sample(deskLabel, ctxOf(deskLabel, 1))
  assert('desk-label: the demo gives the same dots at the same t in any order', b1 === hash(sample(deskLabel, ctxOf(deskLabel, 8.1))))
  assert('desk-label: the still shows a whole label', labelDemo(LABEL_STILL).tape.map(p => p.ch).join('') === 'DESK')

  // ── frame time ──
  for (const p of [deskCalc, deskLabel]) {
    resetCalc(); resetLabel()
    const m = medianLoaded(i => sample(p, ctxOf(p, 1.5 + i * .37)).length, 15)
    assert(`${p.id}: a frame (layers + sample) in ≤ 4 ms (median, warm × load)`, m.ms <= 4 * m.load, fmtLoaded(m))
  }
  resetCalc(); resetLabel()
}

const self = process.argv[1]?.replace(/\\/g, '/')
if (self && import.meta.url.endsWith(self.split('/').slice(-2).join('/'))) {
  const { assert, done } = (await import('./lib/check')).checker('desk tools')
  await deskToolChecks(assert)
  done()
}

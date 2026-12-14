/**
 * Checks for the DESK typewriter (#673, src/widgets/boards/desk-type.ts and desk-typewriter.ts):
 * - The machine: letters land in order, one column each; backspace moves back and erases nothing (the next letter
 *   strikes over); a full line returns on its own and Enter returns, each ringing the bell once; strokes queue so only
 *   the newest one moves; a still press lands at once with no glide.
 * - The card: a tap on a key types it once; the text field types what it gained and backs over what it lost; the page's
 *   Space and Enter wait while a key is focused; RED colours the letters struck after it, and the red stays on the
 *   paper, the type guide and the bell; a pure draw changes nothing; the demo is a pure function of t and its still
 *   shows a typed line with the carriage at rest.
 * - A frame (layers + sample) in ≤ 4 ms (median, warm × load), like the other desk tools.
 * Called from verify.ts (`deskTypewriterChecks(assert)`); also alone: `node_modules/.bin/tsx scripts/desk-typewriter.ts`.
 */
import { createHash } from 'node:crypto'
import { sampleLayers } from '../src/engine/sampler/gridSampler'
import { dot480 } from '../src/engine/theme/tokens'
import type { Pointer } from '../src/engine/context'
import type { DotInstance } from '../src/engine/types'
import { textId } from '../src/data/text'
import { withChrome, type WidgetContext, type WidgetPreset } from '../src/widgets/types'
import { BELL, DEMO, LINE, TYPE_STILL, demoAt, machine, press, viewAt, type Machine } from '../src/widgets/boards/desk-type'
import { PAPER, deskTypewriter, keyOf, resetType, typeState } from '../src/widgets/boards/desk-typewriter'
import { fmtLoaded, medianLoaded } from './lib/load'

type Assert = (name: string, cond: boolean, detail?: string) => void
const p = deskTypewriter, pitch = 2.25, active = dot480.dotActive
const ctxOf = (t: number, extra: Partial<WidgetContext> = {}): WidgetContext => ({ t, grid: p.grid, ...extra, data: { ...p.defaults, ...extra.data } })
const sample = (preset: WidgetPreset, ctx: WidgetContext): DotInstance[] => sampleLayers(withChrome(preset)(ctx), preset.grid, preset.style, dot480)
const hash = (d: DotInstance[]) => createHash('sha1').update(d.map(x => `${x.x.toFixed(3)},${x.y.toFixed(3)},${x.r.toFixed(3)},${x.color}`).join(';')).digest('hex')
const pointer = (x: number, y: number, down: boolean, t: number, tDown: number): Pointer => ({ id: 1, x, y, inside: true, down, tDown, tUp: down ? 0 : t, vx: 0, vy: 0, pressure: down ? .5 : 0, up: !down })
/** The current line as it reads, and the line before it. */
const lineOf = (m: Machine, back = 0, t = Infinity) => {
  const lines = viewAt(m, t).page.lines, cols: string[] = []
  for (const g of lines[lines.length - 1 - back] ?? []) cols[g.col] = (cols[g.col] ?? '') + g.ch
  return Array.from(cols, c => c ?? ' ').join('|')
}
/** The visitor's page with every stroke in. */
const pageNow = () => viewAt(typeState().m, Infinity).page
/** A still card handed over and returned to a fresh line (the demo's line would fill up). */
const freshStill = () => { resetType(); p.layers(ctxOf(0, { reducedMotion: true, data: { kret: 1 } })); p.layers(ctxOf(0, { reducedMotion: true })) }
const typeAll = (m: Machine, s: string, t: number) => [...s].forEach((ch, i) => press(m, 'ch', t + i * .01, ch))

export async function deskTypewriterChecks(assert: Assert): Promise<void> {
  // ── the machine ──
  let m = machine()
  typeAll(m, 'AB', 0); press(m, 'bs', 0); press(m, 'ch', 0, 'C')
  assert('typewriter: backspace moves back without erasing; the next letter strikes over', lineOf(m) === 'A|BC' && viewAt(m, Infinity).page.col === 2, lineOf(m))
  m = machine(); typeAll(m, 'ABCDEFGHIJKL', 0)
  const ret = m.strokes[m.strokes.length - 1], v0 = viewAt(m, Infinity)
  assert(`typewriter: a full line (${LINE} letters) returns on its own`, ret.kind === 'ret' && v0.page.col === 0 && lineOf(m, 1).replace(/\|/g, '') === 'ABCDEFGHIJKL' && m.tail === 0)
  const rings = (mm: Machine) => { let n = 0, was = false; for (let t = 0; t < 8; t += 1 / 60) { const on = viewAt(mm, t).bell < BELL; if (on && !was) n++; was = on } return n }
  assert('typewriter: the bell rings once at the end of a full line', rings(m) === 1)
  m = machine(); typeAll(m, 'HI', 0); press(m, 'ret', 0)
  assert('typewriter: Enter rings the bell once and returns the carriage', rings(m) === 1 && viewAt(m, 8).page.col === 0 && viewAt(m, 8).carriage === 0)
  // the queue: each stroke waits for the one before, so at most one moves at a time
  m = machine(); for (let i = 0; i < 20; i++) press(m, i % 7 === 6 ? 'ret' : 'ch', i * .03, 'X')
  const gaps = m.strokes.slice(1).every((s, i) => s.at - m.strokes[i].at >= (m.strokes[i].kind === 'ret' ? .42 : .1) - 1e-9)
  assert('typewriter: fast presses queue, each stroke after the one before has finished', gaps, m.strokes.map(s => s.at.toFixed(2)).join(' '))
  // a still press lands at once, with no glide
  m = machine(); typeAll(m, 'ABC', -Infinity)
  const vs = viewAt(m, Infinity)
  assert('typewriter: a still press types at once, the carriage at rest', vs.page.col === 3 && vs.carriage === 3 && vs.bar === null)
  // backspace at the margin does nothing
  m = machine()
  assert('typewriter: backspace at the margin does nothing', !press(m, 'bs', 0) && m.strokes.length === 0)

  // ── the card: a tap types once ──
  resetType()
  const box = (id: string) => p.controls!.find(c => c.key === id)!.box, mid = (id: string): [number, number] => { const [x, y, w, h] = box(id); return [x + w / 2, y + h / 2] }
  let t = 30
  for (const ch of 'TYPE') {
    const id = keyOf(ch), [x, y] = mid(id), t0 = t
    p.layers(ctxOf(t, { pointers: [pointer(x, y, true, t, t0)], pressed: id, data: { [id]: 1 } }))
    t += 1 / 12
    p.layers(ctxOf(t, { pointers: [pointer(x, y, false, t, t0)] }))
    t += 1 / 12
  }
  for (let k = 0; k < 24; k++) p.layers(ctxOf(t += 1 / 12))
  assert('typewriter: a tap on a key types it once', lineOf(typeState().m).replace(/\|/g, '') === 'TYPE', lineOf(typeState().m))

  // ── a pure draw changes nothing ──
  const before = JSON.stringify(typeState())
  p.layers({ t: t + 3, data: { ...p.defaults, kQ: 1, words: textId('ZZ') }, pure: true })
  p.layers({ t: 0, data: p.defaults! })
  assert('typewriter: a pure draw changes nothing', JSON.stringify(typeState()) === before)

  // ── the text field: gained letters typed, lost ones backed over ──
  freshStill()
  p.layers(ctxOf(1, { reducedMotion: true, data: { words: textId('HI') } }))
  p.layers(ctxOf(1, { reducedMotion: true, data: { words: textId('HO') } }))
  assert('typewriter: the text field types what it gained and backs over what it lost', lineOf(typeState().m) === 'H|IO', lineOf(typeState().m))

  // ── the page's Space and Enter wait while a key is focused (that key takes them) ──
  freshStill()
  p.layers(ctxOf(0, { reducedMotion: true, focus: 'kA', data: { kA: 1, pSp: 1 } }))
  const pg = pageNow()
  assert('typewriter: Space on a focused key types that key, not a space as well', pg.col === 1 && lineOf(typeState().m) === 'A', lineOf(typeState().m))

  // ── RED: the letters after it, and the red stays on the paper, the guide and the bell ──
  freshStill()
  p.layers(ctxOf(0, { reducedMotion: true, data: { ribbon: 1, words: textId('RED') } }))
  const g = pageNow().lines.at(-1)!
  assert('typewriter: RED colours the letters struck after it', g.length === 3 && g.every(x => x.red))
  const reds = sample(p, ctxOf(0, { reducedMotion: true, data: { ribbon: 1, words: textId('RED') } })).filter(d => d.color === active && d.r > 0)
  assert('typewriter: the red sits on the paper and the type guide', reds.length > 10 && reds.every(d => d.y / pitch <= 52), `${reds.length} red dots`)
  resetType()
  const quiet = sample(p, ctxOf(0, { reducedMotion: true })).filter(d => d.color === active && d.r > 0)
  assert('typewriter: no red at rest with the black ribbon', quiet.length === 0, `${quiet.length} red dots`)

  // ── the demo ──
  resetType(); const h1 = hash(sample(p, ctxOf(7.3))); sample(p, ctxOf(14)); resetType(); sample(p, ctxOf(1))
  assert('typewriter: the demo gives the same dots at the same t in any order', h1 === hash(sample(p, ctxOf(7.3))))
  const still = demoAt(TYPE_STILL), sv = viewAt(still, TYPE_STILL)
  assert('typewriter: the still shows a typed line, the carriage at rest', lineOf(still, 0, TYPE_STILL).replace(/\|/g, '') === DEMO[2] && sv.carriage === DEMO[2].length && sv.bar === null && sv.bell >= BELL)
  // a line's letters stay inside the card at every carriage position it rests at (column 12 lasts only until the return)
  const xs = [0, LINE - 1].map(c => PAPER.gx - 2 - c * 6)
  assert('typewriter: a whole line stays on the card wherever the carriage is', xs[0] + LINE * 6 - 1 <= 143 && xs[1] >= -1, xs.join(' '))

  // ── frame time ──
  resetType()
  const ms = medianLoaded(i => sample(p, ctxOf(1.5 + i * .37)).length, 15)
  assert(`${p.id}: a frame (layers + sample) in ≤ 4 ms (median, warm × load)`, ms.ms <= 4 * ms.load, fmtLoaded(ms))
  resetType()
}

const self = process.argv[1]?.replace(/\\/g, '/')
if (self && import.meta.url.endsWith(self.split('/').slice(-2).join('/'))) {
  const { assert, done } = (await import('./lib/check')).checker('desk typewriter')
  await deskTypewriterChecks(assert)
  done()
}

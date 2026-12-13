/**
 * Checks for the DESK board's typewriter (#673, src/widgets/boards/desk-type.ts, desk-type-model.ts):
 * - The key stream (src/data/keystrokes.ts): keys sent between two reads all arrive, in order; a new field starts over.
 * - Typing: a letter strikes at the carriage's column and the carriage steps on; Backspace steps back and erases
 *   nothing (the next letter strikes over the old one); Enter rings the bell and returns the carriage a line down; a
 *   letter in the last column returns on its own; the keys drawn on the card type too; RED strikes in the one red.
 * - A pure draw (#565) changes nothing; a still (reduced motion) strikes at once and draws no glide.
 * - The demo is a pure function of t; a frame (layers + sample) in ≤ 4 ms (median, warm × load).
 * Called from verify.ts (`deskTypeChecks(assert)`); also alone: `node_modules/.bin/tsx scripts/desk-type.ts`.
 */
import { createHash } from 'node:crypto'
import { sampleLayers } from '../src/engine/sampler/gridSampler'
import { dot480 } from '../src/engine/theme/tokens'
import type { Pointer } from '../src/engine/context'
import type { DotInstance } from '../src/engine/types'
import { BACK, ENTER, keyStream, keysSince } from '../src/data/keystrokes'
import { withChrome, type WidgetContext } from '../src/widgets/types'
import { KEYCAPS, deskType, resetType, typeState } from '../src/widgets/boards/desk-type'
import { COLS, LOOP, SHIFT, demoAt } from '../src/widgets/boards/desk-type-model'
import { fmtLoaded, medianLoaded } from './lib/load'

type Assert = (name: string, cond: boolean, detail?: string) => void
const p = deskType, active = dot480.dotActive
const ctxOf = (t: number, extra: Partial<WidgetContext> = {}): WidgetContext => ({ t, grid: p.grid, ...extra, data: { ...p.defaults, ...extra.data } })
const sample = (ctx: WidgetContext): DotInstance[] => sampleLayers(withChrome(p)(ctx), p.grid, p.style, dot480)
const hash = (d: DotInstance[]) => createHash('sha1').update(d.map(x => `${x.x.toFixed(3)},${x.y.toFixed(3)},${x.r.toFixed(3)},${x.color}`).join(';')).digest('hex')
const pointer = (x: number, y: number, down: boolean, t: number, tDown: number): Pointer => ({ id: 1, x, y, inside: true, down, tDown, tUp: down ? 0 : t, vx: 0, vy: 0, pressure: down ? .5 : 0, up: !down })
const cur = () => { const s = typeState(); return s.lines[s.lines.length - 1] }

export async function deskTypeChecks(assert: Assert): Promise<void> {
  // ── the key stream ──
  const ks = keyStream()
  ks.send('h'); ks.send('é!'); const v = ks.send(BACK + ENTER)!
  const got = keysSince(v, 1)
  assert('keystrokes: the keys after the ones read arrive in order, folded to the font', got.keys === `E!${BACK}${ENTER}` && got.count === 5, JSON.stringify(got))
  assert('keystrokes: a field that starts over counts from 0', keysSince(keyStream().send('AB')!, 9).keys === 'AB')

  // ── typing on a live card ──
  resetType()
  const stream = keyStream()
  let t = 20, data: Record<string, number> = { keys: 0 }
  const frame = (extra: Partial<WidgetContext> = {}) => { p.layers(ctxOf(t, { ...extra, data: { ...data, ...extra.data } })); t += 1 / 30 }
  const type = (s: string, extra: Partial<WidgetContext> = {}) => { data = { ...data, keys: stream.send(s) ?? data.keys }; frame(extra); for (let i = 0; i < 20; i++) frame(extra) }
  frame()
  assert('desk-type: no key, no hand-over', !typeState().own)
  type(ENTER)
  let s = typeState()
  assert('desk-type: Enter takes the page over, returns the carriage and starts a line', s.own && s.col === 0 && cur() === '', `col ${s.col} line "${cur()}"`)
  type('HI')
  assert('desk-type: letters strike at the carriage and it steps on', cur() === 'HI' && typeState().col === 2, `"${cur()}" col ${typeState().col}`)
  type(BACK + 'O')
  assert('desk-type: Backspace steps back without erasing, the next letter strikes over', cur() === 'HO' && typeState().col === 2, `"${cur()}"`)
  const n0 = typeState().lines.length
  type(ENTER)
  s = typeState()
  assert('desk-type: Enter rings the bell and returns a line down', s.rang && s.col === 0 && s.lines[s.lines.length - 2] === 'HO', `col ${s.col} lines ${s.lines.length} vs ${n0}`)
  type('ABCDEFGHIJK')
  s = typeState()
  assert(`desk-type: the ${COLS}th letter of a line rings and returns on its own`, s.col === 0 && s.rang && s.lines[s.lines.length - 2] === 'ABCDEFGHIJK', `col ${s.col}`)
  // the keys drawn on the card: a tap on Q
  const q = KEYCAPS.find(k => k.ch === 'Q')!, t0 = t
  frame({ pointers: [pointer(q.x, q.y, true, t, t0)], pressed: q.id })
  frame({ pointers: [pointer(q.x, q.y, true, t, t0)], pressed: q.id, data: { [q.id]: 1 } })
  for (let i = 0; i < 10; i++) frame({ pointers: [pointer(q.x, q.y, false, t, t0)] })
  assert('desk-type: a tap on a drawn key strikes it once', cur() === 'Q', `"${cur()}"`)
  // the one red: RED strikes the next letters in it, and only them
  type('Z', { data: { ribbon: 1 } })
  const red = sample(ctxOf(t, { data: { ...data, ribbon: 1 } })).filter(d => d.color === active && d.r > 0)
  const ink = sample(ctxOf(t, { data })).filter(d => d.color === active && d.r > 0)
  assert('desk-type: RED strikes in the one red, and the ribbon shows it', red.length > 10 && ink.length > 0 && ink.length < red.length, `${red.length} red with RED up, ${ink.length} after`)

  // ── a pure draw changes nothing ──
  const before = JSON.stringify(typeState())
  data = { ...data, keys: stream.send('XYZ')! }
  p.layers(ctxOf(t, { data, pure: true }))
  assert('desk-type: a pure draw types nothing', JSON.stringify(typeState()) === before)
  frame()
  assert('desk-type: the next live frame types what the pure draw left', cur() === 'QZXYZ', `"${cur()}"`)

  // ── a still: letters at once, no glide ──
  resetType()
  p.layers(ctxOf(0, { reducedMotion: true }))
  const still0 = typeState()
  p.layers(ctxOf(0, { reducedMotion: true, data: { keys: keyStream().send('O')! } }))
  s = typeState()
  assert('desk-type: in a still a key strikes at once', s.own && cur().endsWith('O') && s.col === demoAt(0).col + 1, `"${cur()}" col ${s.col} (was ${still0.col})`)
  const a = hash(sample(ctxOf(0, { reducedMotion: true, data: { keys: keyStream().send('OK')! } })))
  const b = hash(sample(ctxOf(5, { reducedMotion: true, data: { keys: keyStream().send('OK')! } })))
  assert('desk-type: a still is the same at any t (no glide, no swing)', a === b)

  // ── the demo ──
  resetType(); const d1 = hash(sample(ctxOf(7.3))); sample(ctxOf(15)); resetType(); sample(ctxOf(1))
  assert('desk-type: the demo gives the same dots at the same t in any order', d1 === hash(sample(ctxOf(7.3))))
  const seams = Array.from({ length: 8 }, (_, k) => LOOP * (k + 1) - SHIFT).filter(t => hash(sample(ctxOf(t - 1e-4))) !== hash(sample(ctxOf(t + 1e-4))))
  assert('desk-type: each line\'s loop ends where the next begins', !seams.length, `seams at t ${seams.map(t => t.toFixed(2)).join(', ')}`)

  // ── frame time ──
  resetType()
  const m = medianLoaded(i => sample(ctxOf(1.5 + i * .37)).length, 15)
  assert('desk-type: a frame (layers + sample) in ≤ 4 ms (median, warm × load)', m.ms <= 4 * m.load, fmtLoaded(m))
  resetType()
}

const self = process.argv[1]?.replace(/\\/g, '/')
if (self && import.meta.url.endsWith(self.split('/').slice(-2).join('/'))) {
  const { assert, done } = (await import('./lib/check')).checker('desk typewriter')
  await deskTypeChecks(assert)
  done()
}

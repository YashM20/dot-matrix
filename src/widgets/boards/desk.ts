/**
 * Board · DESK (#464): a 9-pin dot-matrix printer that prints a receipt of your visit, beside a printing calculator
 * (`./desk-calc.ts`), a label maker (`./desk-label.ts`, #618) and a typewriter (`./desk-typewriter.ts`, #673). This file
 * is the printer.
 *
 * Continuous paper with tractor holes and perforations rises past a print head that sweeps both ways, firing its nine
 * pins column by column, a 5 × 7 line per pass. The receipt (`./desk-receipt.ts`) holds a stipple of the last card
 * seen, the date and time, time on site, boards seen, a barcode and the TOTAL line (dots drawn this visit), the
 * board's one red, like a two-colour ribbon. What it prints is read on this device when a receipt starts
 * (`./desk-visit.ts`) and never leaves it.
 *
 * The loop: one receipt every `P` seconds; each ends with its perforation at the tear bar, the next form under the
 * head. Without input a frame is a pure function of t. Input: a tap on the paper (or PRINT, Space / Enter) prints
 * another; dragging down on the paper tears the receipt off along the perforation (or TEAR); on the card's page
 * typed words print as hero lines. Reduced motion holds a finished receipt; PRINT runs the clock (`playing`, #495)
 * until it is out, then the card is a still again.
 *
 * The visit, the paper and the tear are card state on the main thread: the worker build resolves this module to
 * `./desk-worker-stub.ts`.
 */
import type { Control } from '../../engine/context'
import type { CellBounds, Field, Layer, Tone } from '../../engine/types'
import { pick } from '../../engine/interaction/controls'
import { stampDirty } from '../../engine/sampler/dirty'
import { frameMemo } from '../../engine/sampler/repeat'
import { textOf } from '../../data/text'
import { TILE, layer, layoutFor, pureDraw, tileStyle, type WidgetContext, type WidgetPreset } from '../types'
import { marching, rr, ui } from '../dot-controls'
import { FORM, L2, receiptOf, type Receipt } from './desk-receipt'
import { HOME, planOf, printAt } from './desk-print'
import { BODY, CART, HEAD, NY2, PT, PY, TB, latOrigin, liveTarget, makePaintTarget, paint, type PaintTarget } from './desk-paint'
import { visitKey, visitNow } from './desk-visit'
import { deskCalc } from './desk-calc'
import { deskLabel } from './desk-label'
import { deskTypewriter } from './desk-typewriter'

const T = layoutFor(TILE)
export const ID = 'desk-printer'
/** Seconds a receipt takes, printing and resting; the still's time into it; seconds a torn receipt takes to go. */
export const P = 15, STILL = 14, GONE = .5
/** Drag (cells) that tears a receipt off. */
const TEAR_DY = 10

// ── state ─────────────────────────────────────────────────────────────────────
interface Drag { y0: number; dy: number; t0: number; key: string }
/**
 * `k0`, `t0`: form k0 started at board time t0 (the loop: 0, 0); `live`: it started on a clocked frame. `queue`: print again once this one is out. `typed`:
 * the words for the next receipt and the form they went on. `cut`, `cutFrom`, `cutAt`: paper torn below row `cut`.
 * `stillKey`: the visit the reduced-motion still was printed from (`visitKey`).
 */
const S = {
  lastT: -Infinity, k0: 0, t0: 0, own: false, live: false, queue: false, wait: false, typed: '', typedSeen: 0, typedOn: new Map<number, string>(),
  cut: -Infinity, cutFrom: -Infinity, cutAt: -Infinity, drags: new Map<number | string, Drag>(), taps: new Set<string>(), held: { print: false, tear: false },
  forms: new Map<number, Receipt>(), stillKey: '',
}
export function resetDesk() {
  Object.assign(S, { lastT: -Infinity, k0: 0, t0: 0, own: false, live: false, queue: false, wait: false, typed: '', typedSeen: 0, cut: -Infinity, cutFrom: -Infinity, cutAt: -Infinity, held: { print: false, tear: false }, stillKey: '' })
  S.typedOn.clear(); S.drags.clear(); S.taps.clear(); S.forms.clear()
  lastLiveFullKey = ''; lastBandKey = ''
}
/** Receipts a pure draw read (an export draws many frames): kept apart, so the live paper's receipts never change. */
const peeked = new Map<string, Receipt>()
/** The receipt on form k, read from the device the first time it is needed. `keep` false (a pure draw) keeps nothing in the live state. */
const formAt = (k: number, keep = true): Receipt => {
  let r = S.forms.get(k)
  if (!r && !keep) {
    const typed = S.typedOn.get(k) ?? '', key = `${k}|${typed}`
    if (!peeked.has(key)) { if (peeked.size > 8) peeked.clear(); peeked.set(key, receiptOf(visitNow(ID, typed))) }
    return peeked.get(key)!
  }
  if (!r) {
    r = receiptOf(visitNow(ID, S.typedOn.get(k) ?? ''))
    S.forms.set(k, r)
    for (const old of S.forms.keys()) if (old < k - 3 || old > k + 1) S.forms.delete(old)
  }
  return r
}
/** Form index and seconds into it at board time t. Reduced motion holds a finished receipt. */
function where(t: number, still: boolean): { k: number; u: number } {
  if (still) return S.own ? { k: S.k0, u: Infinity } : { k: 0, u: STILL }
  const d = Math.max(0, t - S.t0), k = S.k0 + Math.floor(d / P)
  return { k, u: d - (k - S.k0) * P }
}

// ── input ─────────────────────────────────────────────────────────────────────
/** The paper (a tap prints, a drag down tears), PRINT and TEAR on the front panel. */
const PAPER: [number, number, number, number] = [0, PT, TILE.cols, TB - PT + 4]
const PRINT_BTN = { x: 56, y: 133, w: 36, h: 10 }, TEAR_BTN = { x: 100, y: 133, w: 36, h: 10 }
export const deskControls: Control[] = [
  { key: 'paper', kind: 'button', gesture: 'surface', box: PAPER, label: 'Receipt: tap to print another, drag down to tear it off' },
  { key: 'print', kind: 'button', box: [PRINT_BTN.x - 2, PRINT_BTN.y - 2, PRINT_BTN.w + 4, PRINT_BTN.h + 4], label: 'Print a receipt' },
  { key: 'tear', kind: 'button', box: [TEAR_BTN.x - 2, TEAR_BTN.y - 2, TEAR_BTN.w + 4, TEAR_BTN.h + 4], label: 'Tear off the receipt' },
]
/** Start form k at board time t0; a typed line waiting goes on it. */
function begin(k: number, t0: number, clocked = true) {
  S.own = true; S.k0 = k; S.t0 = t0; S.queue = false; S.live = clocked
  if (S.typed && S.typedSeen) { S.typedOn.set(k, S.typed); S.typedSeen = 0 }
}
/** Print another: now if the head is resting, else as soon as this receipt is out. */
function printNext(t: number, clocked: boolean) {
  if (!clocked) { S.wait = true; return }
  const { k, u } = where(t, false)
  if (u < planOf(formAt(k)).end) S.queue = true
  else begin(k + 1, t)
}
/** Tear along the perforation nearest above the tear bar; a finished receipt then makes way for the next. */
function tear(t: number, still: boolean) {
  const { k, u } = where(t, still), r = formAt(k), st = printAt(r, u), s = Math.floor((k * FORM + st.feed + TB - PY) / FORM) * FORM
  if (s <= S.cut) return
  S.cutFrom = Number.isFinite(S.cut) ? S.cut : s - 2 * FORM; S.cut = s; S.cutAt = still ? -Infinity : t
  if (!still && u >= planOf(r).end) printNext(t, true)
}

const IN_WORKER = typeof (globalThis as { WorkerGlobalScope?: unknown }).WorkerGlobalScope !== 'undefined'
function input(ctx: WidgetContext) {
  if (IN_WORKER) throw new Error('the printer keeps its paper on the main thread')
  const rm = !!ctx.reducedMotion, clocked = !rm || !!ctx.playing, t = ctx.t
  if (clocked) {
    if (t === 0 && S.lastT > .5) return
    if (!rm && t < S.lastT - .5) resetDesk()
    if (S.wait) { S.wait = false; begin(where(t, true).k + 1, t) }
    S.lastT = t
  }
  // typed words: a new line prints on the next receipt. Typing is not a press on the card, so a still gets no clock
  // for it: there the receipt comes out at once
  const typed = textOf(ctx.data.words)
  if (typed !== S.typed) { S.typed = typed; if (typed) { S.typedSeen = 1; if (clocked) printNext(t, true); else begin(where(t, true).k + 1, t, false) } }
  // pointers: a tap prints, a drag down the paper tears
  const seenIds = new Set<number | string>()
  for (const p of ctx.pointers ?? []) {
    seenIds.add(p.id)
    const key = `${p.id}:${p.tDown}`
    if (p.down && !p.up) {
      let d = S.drags.get(p.id)
      if (!d) S.drags.set(p.id, (d = { y0: p.y, dy: 0, t0: t, key }))
      d.dy = Math.max(d.dy, p.y - d.y0)
      continue
    }
    const d = S.drags.get(p.id)
    if (d) { release(d, p.x, p.y, t, clocked, rm); S.drags.delete(p.id); S.taps.add(key) }
    else if (p.up && p.tUp - p.tDown < .5 && !S.taps.has(key)) { if (clocked) press(pick(deskControls, p.x, p.y), t, clocked, rm); S.taps.add(key) }
  }
  for (const [id, d] of S.drags) if (!seenIds.has(id)) { release(d, -1, -1, t, clocked, rm); S.drags.delete(id); S.taps.add(d.key) }
  if (S.taps.size > 32) S.taps.clear()
  // Space / Enter on PRINT or TEAR (a key press: a pointer press already counted). In a still the clock stands, so
  // there a press is only the button's value going up, which a pointer press sets too (like OPTICS)
  for (const key of ['print', 'tear'] as const) {
    const on = (ctx.data[key] ?? 0) >= .5, mine = ctx.focus === key || ctx.pressed === key
    if (on && !S.held[key] && mine && (!clocked || !(ctx.pointers ?? []).some(p => p.down || t - p.tDown < .35))) press(key, t, clocked, rm)
    S.held[key] = on
  }
}
function press(key: string | null | undefined, t: number, clocked: boolean, rm: boolean) {
  if (key === 'tear') tear(t, !clocked && rm)
  else if (key === 'paper' || key === 'print') printNext(t, clocked)
}
function release(d: Drag, x: number, y: number, t: number, clocked: boolean, rm: boolean) {
  if (d.dy >= TEAR_DY) tear(t, !clocked && rm)
  else if (clocked && d.dy < 2 && t - d.t0 < .5 && x >= 0) press(pick(deskControls, x, y), t, clocked, rm)
}
/** Under reduced motion the host runs the clock while a receipt the visitor asked for prints (#495). */
export const deskPlaying = () => S.wait || (S.live && S.lastT - S.t0 < planOf(formAt(S.k0)).end + .2)

// ── a frame ───────────────────────────────────────────────────────────────────
const TONES: Tone[] = ['faint', 'faint', 'mid', 'value', 'active', 'idle']
const cellIdx = (u: number, v: number) => Math.round(v * (TILE.rows - 1)) * TILE.cols + Math.round(u * (TILE.cols - 1))
const pureTarget = makePaintTarget()
const cellLayerFor = (dst: PaintTarget, text: string, dirty?: CellBounds): Layer => {
  const field: Field = Object.assign((u: number, v: number) => dst.cells[cellIdx(u, v)], {
    text,
    cells: { cols: TILE.cols, rows: TILE.rows, data: dst.cells, tones: dst.cellToneIdx },
  })
  return { field, toneOf: (_v, u, v) => TONES[dst.cellTone[cellIdx(u, v)]], ...(dirty ? { dirty } : {}) }
}
const latLayerFor = (dst: PaintTarget, oy: number, dirty?: CellBounds | null): Layer => {
  const rows = Math.floor((TILE.rows - oy) / 2), at = (u: number, v: number) => Math.round(v * (rows - 1)) * L2 + Math.round(u * (L2 - 1))
  const field: Field = (u, v) => dst.lat[at(u, v)]
  field.cells = { cols: L2, rows, data: dst.lat.subarray(0, L2 * rows), tones: dst.latToneIdx.subarray(0, L2 * rows) }
  return { field, lattice: 2, origin: [0, oy], toneOf: (_v, u, v) => TONES[dst.latTone[at(u, v)]], ...(dirty !== undefined ? { dirty } : {}) }
}
const ON_LINE_DOT = layer(T.dots([[4, 138]], 2.4), 'value')
const ON_LINE_TXT = layer(T.text('ON LINE', 9, 135), 'idle')
const PRINT_OUTLINE = rr(PRINT_BTN.x, PRINT_BTN.y, PRINT_BTN.w, PRINT_BTN.h, 3)
const TEAR_OUTLINE = rr(TEAR_BTN.x, TEAR_BTN.y, TEAR_BTN.w, TEAR_BTN.h, 3)
const PAPER_OUTLINE = rr(1, PT, 141, BODY - PT - 2, 4)
const PRINT_BOX_UP = layer(T.dots(PRINT_OUTLINE(0, 2.2), 1), 'mid'), PRINT_BOX_DN = layer(T.dots(PRINT_OUTLINE(0, 2.2), 1), 'idle')
const TEAR_BOX_UP = layer(T.dots(TEAR_OUTLINE(0, 2.2), 1), 'mid'), TEAR_BOX_DN = layer(T.dots(TEAR_OUTLINE(0, 2.2), 1), 'idle')
const PRINT_TXT = layer(T.text('PRINT', PRINT_BTN.x + PRINT_BTN.w / 2, 135, { align: 'center' }), 'value')
const TEAR_TXT = layer(T.text('TEAR', TEAR_BTN.x + TEAR_BTN.w / 2, 135, { align: 'center' }), 'value')
const HEAD_DIRTY: CellBounds = [0, HEAD.top - 2, TILE.cols - 1, CART.bottom + 1]
const liveMemo = frameMemo()
let dirtySeq = 0, lastBandKey = '', lastBandToken = 0, lastLiveFullKey = ''

export function deskLayers(ctx: WidgetContext): Layer[] {
  // a pure draw (#565: describe(), an export, X-ray) draws the paper as it stands and keeps nothing, not even a receipt read
  const live = !pureDraw(ctx), form = (k: number) => formAt(k, live)
  if (live) input(ctx)
  const still = !!ctx.reducedMotion && !ctx.playing, t = ctx.t
  // the still receipt is read again when the visit it printed has moved on (the card opened again, another board seen)
  if (live && still && !S.own) { const key = visitKey(); if (key !== S.stillKey) { S.stillKey = key; S.forms.clear() } }
  let { k, u } = where(t, still)
  // a queued receipt starts as soon as this one is out (a pure draw only looks ahead to it)
  if (!still && S.queue && u >= planOf(form(k)).end) {
    const t0 = t - (u - planOf(form(k)).end)
    if (live) { begin(k + 1, t0); ({ k, u } = where(t, false)) } else { k += 1; u = t - t0 }
  }
  const r = form(k), st = printAt(r, u), hx = st.head
  const tearing = Math.max(0, ...[...S.drags.values()].map(d => Math.min(1, d.dy / TEAR_DY)))
  const fade = still || !Number.isFinite(S.cutAt) ? 1 : Math.min(1, (t - S.cutAt) / GONE)
  const clock = still ? 0 : t
  const pUi = ui(ctx, 'print'), tUi = ui(ctx, 'tear'), paperUi = ui(ctx, 'paper')
  const bandKey = `${k}|${st.feed}|${S.cut}|${S.cutFrom}|${fade}|${tearing}|${pUi.pressed ? 1 : 0}|${tUi.pressed ? 1 : 0}|${pUi.focus ? clock : ''}|${tUi.focus ? clock : ''}|${paperUi.focus ? clock : ''}|${r.text}`
  const fullKey = `${bandKey}|${st.head}|${st.firing ? 1 : 0}|${st.band}|${st.dir}`
  const build = (dst: PaintTarget, dirty?: CellBounds): Layer[] => {
    paint({ k, st, forms: j => (j >= k - 2 && j <= k ? form(j) : undefined), cut: S.cut, cutFrom: S.cutFrom, fade, tearing }, hx, dst)
    const oy = latOrigin(st.feed)
    const noDirty = dirty ? { dirty: null } : {}
    return [
      { ...layer(T.text(`NO ${String(k + 1).padStart(4, '0')}`, 143, 0, { align: 'right' }), 'idle'), ...noDirty },
      cellLayerFor(dst, r.text, dirty),
      latLayerFor(dst, oy, dirty),
      { ...layer(T.dots(dst.pins.slice(), 2.6), 'value'), ...(dirty ? { dirty } : {}) },
      // the head's pin bank: a lamp per pin, lit while it strikes
      { ...layer(T.dots(dst.bankRest.slice(), 1.8), 'faint'), ...(dirty ? { dirty } : {}) },
      { ...layer(T.dots(dst.bankLit.slice(), 2.2), 'value'), ...(dirty ? { dirty } : {}) },
      // the front panel: the ON LINE lamp, PRINT and TEAR
      { ...ON_LINE_DOT, ...noDirty },
      { ...ON_LINE_TXT, ...noDirty },
      { ...(pUi.pressed ? PRINT_BOX_DN : PRINT_BOX_UP), ...noDirty },
      { ...PRINT_TXT, ...noDirty },
      { ...(tUi.pressed ? TEAR_BOX_DN : TEAR_BOX_UP), ...noDirty },
      { ...TEAR_TXT, ...noDirty },
      ...(pUi.focus ? [marching(PRINT_OUTLINE, clock, 2)] : []),
      ...(tUi.focus ? [marching(TEAR_OUTLINE, clock, 2)] : []),
      ...(paperUi.focus ? [marching(PAPER_OUTLINE, clock, 0)] : []),
    ]
  }
  if (!live) return build(pureTarget)
  if (fullKey === lastLiveFullKey) return liveMemo(fullKey, () => build(liveTarget))
  const canDirty = bandKey === lastBandKey && !pUi.focus && !tUi.focus && !paperUi.focus
  const fromTok = lastBandToken, toTok = ++dirtySeq
  lastBandKey = bandKey; lastBandToken = toTok; lastLiveFullKey = fullKey
  return liveMemo(fullKey, () => stampDirty(build(liveTarget, canDirty ? HEAD_DIRTY : undefined), canDirty ? fromTok : -1, toTok))
}

export const deskPrinter: WidgetPreset = {
  id: ID, name: 'Printer', label: 'PRINTER', group: 'composite', chrome: 'dots', grid: TILE, animated: true, mainThread: true,
  style: tileStyle,
  defaults: { paper: 0, print: 0, tear: 0, words: 0 },
  controls: deskControls,
  typing: { key: 'words', label: 'Print a line', placeholder: 'Type to print', max: 16 },
  playing: deskPlaying,
  credit: [
    { by: ['LithiumFlash'], title: 'Continuous form paper, one sheet (Wikimedia Commons)', source: 'https://commons.wikimedia.org/wiki/File:Continuous_form_paper_%2814p875_x_11%29.jpg', note: 'mechanics: the tractor holes and the perforations' },
    { by: ['Rbrightxii'], title: 'A passbook dot-matrix printer (Wikimedia Commons)', source: 'https://commons.wikimedia.org/wiki/File:Tally_5040_Passbook_dot_matrix_printer.jpg', note: 'mechanics: the print head over the paper' },
  ],
  layers: deskLayers,
}
export const deskBoard: WidgetPreset[] = [deskPrinter, deskCalc, deskLabel, deskTypewriter]
/** The printer's state, for the checks. */
export const deskState = () => ({ k0: S.k0, t0: S.t0, own: S.own, queue: S.queue, wait: S.wait, cut: S.cut, typedOn: new Map(S.typedOn) })
export { HOME, NY2 }

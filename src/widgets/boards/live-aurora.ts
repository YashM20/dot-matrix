/**
 * LIVE · AURORA (#532): aurora curtains over a snowy range and a still lake, drawn from the live planetary K-index
 * (NOAA SWPC, `src/data/aurora.ts`). The scene is `./live-aurora-sky.ts`.
 *
 * The readout (top left) is the Kp of the slot on show, in thirds as NOAA writes it (5-, 5, 5+), with its storm level;
 * the label row says when that slot began (NOW for the latest). The strip along the bottom is the last three days,
 * one dot column per 3-hour slot, the slot on show in white; dotted guides mark midnight UTC.
 *
 * Input: drag across the card to scrub the three days and the curtain follows (it eases to each new Kp); a tap goes
 * back to now. Hovering the strip previews a slot's Kp and time. Keys: the arrows scrub a slot at a time (left is back
 * in time), End goes to now, Home to three days back. The slider's value is the slot counted from three days back
 * (23 = now), so the keys follow the strip. Reduced motion: a still curtain at the slot on show; scrubbing redraws it.
 * The tap and the easing are card state on the main thread (like the night city's switches), so the worker never
 * samples this card, and only the host's own frames move it (`step`).
 */
import type { Control } from '../../engine/context'
import type { Layer } from '../../engine/types'
import { clamp } from '../../engine/math'
import { KP_SLOTS, kpKeys, kpSource } from '../../data/aurora'
import { TILE, layer, layoutFor, pureDraw, tileStyle, type WidgetContext, type WidgetPreset } from '../types'
import { clock, marching, rr, ui } from '../dot-controls'
import { liveFooter } from './live-foot'
import { SR, Y0, K, paintSky, skyLayers } from './live-aurora-sky'

const T = layoutFor(TILE)
type Pt = [number, number]
export const auroraSource = kpSource()

/** The strip: one dot column per slot, `BAR_GAP` cells apart from `BAR_X0`; dots `BAR_PITCH` apart up from `BAR_BASE`. */
const BAR_X0 = 3.5, BAR_GAP = (140.5 - BAR_X0) / (KP_SLOTS - 1), BAR_BASE = 127.5, BAR_PITCH = 2.25, BAR_H = 11.25
/** The scrub surface: the scene and the strip. */
const BOX: [number, number, number, number] = [0, Y0, 144, BAR_BASE + 2 - Y0]
const STRIP_TOP = BAR_BASE - BAR_H - 2, READ_Y = 104.5
const LAST = KP_SLOTS - 1
/** Pointer column → slots back from now (0 = the latest), on the strip's columns. */
const backAt = (x: number) => Math.round(LAST - clamp((x - BAR_X0) / (BAR_GAP * LAST)) * LAST)

/** Kp in thirds, as NOAA writes it: 4.67 → 5-, 5 → 5, 5.33 → 5+. */
export function kpThirds(kp: number): [digit: string, sign: '' | '+' | '-'] {
  const n = Math.round(clamp(kp, 0, 9) * 3), d = Math.round(n / 3), r = n - 3 * d
  return [String(d), r > 0 ? '+' : r < 0 ? '-' : '']
}
/** NOAA's words for the level: G1 from Kp 5-, up to G5. */
export function levelOf(kp: number): string {
  const n = Math.round(clamp(kp, 0, 9) * 3) // whole thirds, so 5- is exactly 14
  return n >= 26 ? 'G5 EXTREME' : n >= 23 ? 'G4 SEVERE' : n >= 20 ? 'G3 STRONG' : n >= 17 ? 'G2 STORM' : n >= 14 ? 'G1 STORM' : n >= 12 ? 'ACTIVE' : n >= 9 ? 'UNSETTLED' : 'QUIET'
}
const DAYS = ['SUN', 'MON', 'TUE', 'WED', 'THU', 'FRI', 'SAT']
/** When slot `back` began, in UTC ("THU 21:00 UTC"); the latest reads NOW. */
export function slotTime(end: number, back: number): string {
  if (back <= 0) return 'NOW'
  const d = new Date((end - 3 * back) * 3_600_000)
  return `${DAYS[d.getUTCDay()]} ${String(d.getUTCHours()).padStart(2, '0')}:00 UTC`
}
const kpOf = (data: Record<string, number>, back: number) => clamp(data[kpKeys[LAST - clamp(Math.round(back), 0, LAST)]] ?? 0, 0, 9)

// ── card state: the tap back to now and the eased Kp ────────────────────────────────────────────────────────────────
const S = { lastT: -Infinity, kp: NaN, nowFor: null as number | null, press: null as null | { key: string; v: number; moved: boolean }, done: new Set<string>() }
export function resetAurora() { S.lastT = -Infinity; S.kp = NaN; S.nowFor = null; S.press = null; S.done.clear() }
/** The card state as it stands, for checks. */
export const auroraState = () => ({ lastT: S.lastT, kp: S.kp, nowFor: S.nowFor, pressing: S.press !== null })
const inBox = (x: number, y: number) => x >= BOX[0] && x <= BOX[0] + BOX[2] && y >= BOX[1] && y <= BOX[1] + BOX[3]
/** The slot on show: the slider's, unless a tap since its last change asked for now. */
const shownBack = (data: Record<string, number>) => {
  const v = Math.round(data.slot ?? LAST)
  return S.nowFor !== null && S.nowFor === v ? 0 : LAST - clamp(v, 0, LAST)
}
const IN_WORKER = typeof (globalThis as { WorkerGlobalScope?: unknown }).WorkerGlobalScope !== 'undefined'
function input(ctx: WidgetContext) {
  const v = Math.round(ctx.data.slot ?? LAST)
  if (S.nowFor !== null && S.nowFor !== v) S.nowFor = null
  for (const p of ctx.pointers ?? []) {
    const key = `${p.id}:${p.tDown}`
    if (p.down && !p.up) {
      if (S.press?.key !== key) S.press = { key, v, moved: false }
      else if (v !== S.press.v) S.press.moved = true
      continue
    }
    if (S.done.has(key) || !(p.tUp >= p.tDown)) continue
    const seen = S.press?.key === key
    // a press seen down that never moved the slider, or a quick one between frames, is a tap: back to now
    if ((seen && !S.press!.moved) || (!seen && p.tUp > p.tDown && p.tUp - p.tDown < .35 && inBox(p.x, p.y))) S.nowFor = v
    if (seen) S.press = null
    S.done.add(key)
  }
  if (S.done.size > 32) S.done.clear()
}

/**
 * The host's live frames (DotCanvas sends `grid` without `pure`; see `pureDraw`) move the card state: the tap, the press and
 * the eased Kp. Time going back starts over only for a fresh board clock (t under 1) or a real scrub (more than 1.5 s
 * back); any other frame behind the clock is a stale one (X-ray and the Inspector redraw at a t up to 1.5 s old) and
 * changes nothing, and so does a t = 0 probe while the clock runs. The clock only moves forward.
 */
function step(ctx: WidgetContext, still: boolean) {
  if (IN_WORKER) throw new Error('the aurora card keeps its scrub state on the main thread')
  const t = ctx.t
  if (!still) {
    if (t === 0 && S.lastT > .5) return
    if (t < S.lastT) { if (t < 1 || t < S.lastT - 1.5) resetAurora(); else return }
  }
  input(ctx)
  // the curtain eases to a new Kp over about half a second
  const target = kpOf(ctx.data, shownBack(ctx.data)), dt = Math.max(0, Math.min(.2, t - S.lastT))
  S.kp = still || !Number.isFinite(S.kp) ? target : S.kp + (target - S.kp) * (1 - Math.exp(-dt * 7))
  if (!still) S.lastT = Math.max(S.lastT, t)
}

function frame(ctx: WidgetContext): Layer[] {
  const still = !!ctx.reducedMotion, t = still ? 0 : ctx.t, data = ctx.data
  // describe(), an export, X-ray, the Inspector or a bench (a pure draw) shows the card as it stands and changes nothing
  if (!pureDraw(ctx)) step(ctx, still)
  const back = shownBack(data), kp = Number.isFinite(S.kp) ? S.kp : kpOf(data, back)
  // hovering the strip previews a slot
  const hp = (ctx.pointers ?? []).find(p => !p.up && !p.down && p.inside && p.y >= STRIP_TOP && p.y <= BAR_BASE + 3)
  const peek = hp ? backAt(hp.x) : -1, read = peek >= 0 ? peek : back, readKp = kpOf(data, read)
  const [digit, sign] = kpThirds(readKp)
  paintSky(t, { kp })
  const out: Layer[] = [...skyLayers()]
  // the readout under the lake: Kp and its level; the label row says when
  out.push(
    layer(T.big(`KP ${digit}${sign}`, 1, READ_Y, { lattice: 1.45 })),
    layer(T.big(levelOf(readKp), 143, READ_Y + 1.8, { lattice: 1.1, align: 'right' }), readKp >= 4.67 ? 'value' : 'idle'),
    layer(T.text(slotTime(data.kpEnd ?? 0, read), 143, 0, { align: 'right' }), read === 0 ? 'idle' : 'value'),
  )
  out.push(...strip(data, back, peek))
  const s = ui(ctx, 'slot')
  if (s.focus) out.push(marching(rr(1, STRIP_TOP - 1, 142, BAR_BASE - STRIP_TOP + 3, 3), clock(s, ctx.t), 0))
  out.push(...liveFooter(data.kpStatus, 'NOAA SWPC'))
  return out
}

/** The three days: a dot column per slot; the slot on show white, a previewed one light grey, midnight guides faint. */
function strip(data: Record<string, number>, back: number, peek: number): Layer[] {
  const rest: Pt[] = [], storm: Pt[] = [], on: Pt[] = [], hover: Pt[] = [], guides: Pt[] = []
  const end = data.kpEnd ?? 0
  for (let i = 0; i < KP_SLOTS; i++) {
    const b = LAST - i, kp = clamp(data[kpKeys[i]] ?? 0, 0, 9), n = Math.round((kp / 9) * BAR_H / BAR_PITCH), x = BAR_X0 + i * BAR_GAP
    const into = b === back ? on : b === peek ? hover : kp >= 4.67 ? storm : rest
    for (let j = 0; j <= n; j++) into.push([x, BAR_BASE - j * BAR_PITCH])
    // a slot that starts at midnight UTC gets a dotted guide on its left
    const h = (((end - 3 * b) % 24) + 24) % 24
    if (i > 0 && h === 0) for (let y = BAR_BASE; y >= STRIP_TOP + 2; y -= 3) guides.push([x - BAR_GAP / 2, y])
  }
  return [
    layer(T.dots(guides, .8), 'faint'),
    layer(T.dots(rest, 1.15), 'faint'),
    layer(T.dots(storm, 1.15), 'mid'),
    layer(T.dots(hover, 1.6), 'idle'),
    layer(T.dots(on, 1.8), 'value'),
  ]
}

const controls: Control[] = [{
  // the value is the slot from three days back (23 = now), so the right arrow and End move toward now, like the strip
  key: 'slot', kind: 'slider', min: 0, max: LAST, step: 1, box: BOX, map: x => LAST - backAt(x),
  label: 'Aurora, the last three days of Kp: drag or use the arrow keys to scrub, End for now',
  valueText: (v, data) => { const b = S.nowFor === Math.round(v) ? 0 : LAST - clamp(Math.round(v), 0, LAST), kp = kpOf(data, b), [d, s] = kpThirds(kp); return `${slotTime(data.kpEnd ?? 0, b).toLowerCase()}, Kp ${d}${s}, ${levelOf(kp).toLowerCase()}` },
}]

export const liveAurora: WidgetPreset = {
  id: 'live-aurora', name: 'Aurora', label: 'AURORA', group: 'photo', liveData: true, chrome: 'dots', grid: TILE,
  // tone carries the light and size its spread, in quantized steps; opacity stays constant
  style: { ...tileStyle, sizeMin: 0, sizeMax: 1.05, quantizeSteps: 5, opacityMode: 'constant' },
  inset: 'dark', animated: true,
  credit: [
    { by: ['NOAA SWPC'], title: 'Planetary K-index from the NOAA Space Weather Prediction Center', source: 'https://www.swpc.noaa.gov/products/planetary-k-index', note: 'data, no endorsement implied' },
    { by: ['US Air Force'], title: 'Aurora above Bear Lake, Alaska (public domain photo)', source: 'https://commons.wikimedia.org/wiki/File:Polarlicht_2.jpg', note: 'mood only' },
  ],
  defaults: { ...auroraSource.fixture, slot: LAST }, controls,
  layers: frame,
}
/** The scene's lattice rows, for checks. */
export const AURORA_SCENE = { Y0, K, SR }

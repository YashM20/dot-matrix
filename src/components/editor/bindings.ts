/**
 * E4 bindings with sources (#18, editor document v4), without React. A binding drives a data key or a layer parameter
 * (`@layer.param`, `../studio/params.ts`) from a source each frame, mapped onto its MIN..MAX:
 *
 * - **LFO**: a wave (sine, triangle, saw, square), RATE in cycles a second, DEPTH 0..1 about the middle. It reads the
 *   frame's t, so the timeline previews and exports it.
 * - **Clock**: the local time as seconds, minutes or hours of the day, 0..1 over the minute, hour or day.
 * - **Pointer**: x and y over the frame, and pressed (1 while a press holds the frame in prototype mode).
 * - **Fixtures**: the live board's weather temperature and GitHub day, from the same fixtures the boards use offline.
 *
 * They live in the card's `bindings` (with the sliders), so Studio JSON, links and the sample worker carry them, and
 * `bindingsAt` (playback.ts) evaluates them the same way on the canvas and in the worker. Document v3 kept an LFO
 * without its wave; `normBindings` gives it the v3 sine, and `validateDoc` runs it on every frame like `normMachine`.
 */
import { CARD_LIMITS, LFO_RATE, LFO_SHAPES } from '../studio/checks'
import type { Binding, Lfo, SourceId, StudioCard } from '../studio/doc'
import { DEFAULT_LFO, SOURCES } from '../studio/playback'
import { drives, isParamKey, paramKey, paramOf, paramsOf } from '../studio/params'

export const isTimeSource = (s?: SourceId) => s === 'lfo' || !!s?.startsWith('clock.')
export const isPointerSource = (s?: SourceId) => !!s?.startsWith('pointer.')
/** An LFO or a clock drives something: the card changes with time. */
export const boundToTime = (c: StudioCard) => c.bindings.some(b => drives(b) && isTimeSource(b.source))
/** A pointer source drives something: the card wants the pointer. */
export const boundToPointer = (c: StudioCard) => c.bindings.some(b => drives(b) && isPointerSource(b.source))
const SOURCE_LABEL = new Map(SOURCES.map(s => [s.id, s.label]))
/**
 * The source that drives data key `key` each frame (its label, as BINDINGS names it), or undefined when none does. A
 * driven key's DATA slider and state values would change nothing on the canvas, so the panels show it as driven instead.
 */
export function driverOf(c: Pick<StudioCard, 'bindings'>, key: string): string | undefined {
  const b = c.bindings.find(x => x.key === key && drives(x))
  return b ? SOURCE_LABEL.get(b.source!) ?? b.source : undefined
}

const clamp = (x: unknown, lo: number, hi: number, d: number) => (typeof x === 'number' && Number.isFinite(x) ? Math.max(lo, Math.min(hi, x)) : d)
/** A wave as v4 keeps it: a known shape (else sine), a rate in range and a depth 0..1 (else the v3 defaults). */
export function normLfo(o: unknown): Lfo {
  const x = (o && typeof o === 'object' ? o : {}) as Partial<Lfo>
  return { shape: (LFO_SHAPES as readonly unknown[]).includes(x.shape) ? x.shape! : DEFAULT_LFO.shape, rate: clamp(x.rate, LFO_RATE.min, LFO_RATE.max, DEFAULT_LFO.rate), depth: clamp(x.depth, 0, 1, DEFAULT_LFO.depth) }
}
const sameLfo = (a: Lfo, b?: Lfo) => !!b && a.shape === b.shape && a.rate === b.rate && a.depth === b.depth

/**
 * A card's bindings as document v4 keeps them: an LFO binding carries its wave (the v3 sine when it has none), no other
 * binding carries one, and a binding of a layer parameter the card no longer has goes. Returns `card` itself when
 * nothing changes (so a v4 document validates to itself).
 */
export function normBindings(card: StudioCard): StudioCard {
  if (!Array.isArray(card.bindings)) return card
  let changed = false
  const out: Binding[] = []
  for (const b of card.bindings) {
    if (b && typeof b.key === 'string' && isParamKey(b.key)) {
      const at = paramOf(b.key), l = at && card.layers.find(x => x.id === at.layer)
      if (!at || !l || !paramsOf(l).includes(at.param)) { changed = true; continue }
    }
    if (b?.kind === 'source' && b.source === 'lfo') {
      const lfo = normLfo(b.lfo)
      if (sameLfo(lfo, b.lfo)) out.push(b); else { out.push({ ...b, lfo }); changed = true }
    } else if (b && b.lfo !== undefined) {
      const { lfo: _, ...rest } = b
      out.push(rest); changed = true
    } else out.push(b)
  }
  return changed ? { ...card, bindings: out } : card
}

// ── what a binding can drive ────────────────────────────────────────────────
export interface Target { key: string; label: string }
/** A card's targets: its data keys (`dataKeys`, as the DATA panel lists them) and its layers' bindable parameters. */
export function targetsOf(card: StudioCard, dataKeys: readonly string[]): Target[] {
  const out: Target[] = dataKeys.filter(k => !isParamKey(k)).map(key => ({ key, label: `DATA.${key}`.toUpperCase() }))
  for (const l of card.layers) for (const p of paramsOf(l)) out.push({ key: paramKey(l.id, p), label: `${l.name} · ${p}`.toUpperCase() })
  return out
}
/** A new binding's MIN..MAX for a target: a data key keeps its slider's range; a position spans the grid, a radius up to its own, an angle a turn. */
export function rangeFor(card: StudioCard, key: string): Pick<Binding, 'min' | 'max' | 'step'> {
  const at = paramOf(key), l = at && card.layers.find(x => x.id === at.layer)
  if (!at || !l || (l.kind !== 'sites' && l.kind !== 'text')) {
    const b = card.bindings.find(x => x.key === key), v = card.data[key] ?? 0
    return b ? { min: b.min, max: b.max, step: b.step } : { min: Math.min(0, v), max: Math.max(1, v), step: .01 }
  }
  const { cols, rows } = card.grid
  if (at.param === 'cx' || at.param === 'col') return { min: 0, max: cols - 1, step: 1 }
  if (at.param === 'cy' || at.param === 'row') return { min: 0, max: rows - 1, step: 1 }
  if (at.param === 'r' && l.kind === 'sites') return { min: Math.max(1, Math.round(l.params.r / 4)), max: Math.max(2, Math.round(l.params.r)), step: .5 }
  return { min: 0, max: +(Math.PI * 2).toFixed(2), step: .01 }
}

// ── edits (pure, on a card) ─────────────────────────────────────────────────
/** + BINDING: the first target with no source yet, on an LFO; a slider binding of that key becomes the source binding. */
export function addBinding(card: StudioCard, dataKeys: readonly string[]): StudioCard {
  const free = targetsOf(card, dataKeys).find(t => !card.bindings.some(b => b.key === t.key && drives(b)))
  if (!free) return card
  const b: Binding = { key: free.key, kind: 'source', ...rangeFor(card, free.key), source: 'lfo', lfo: { ...DEFAULT_LFO } }
  const i = card.bindings.findIndex(x => x.key === free.key)
  if (i < 0 && card.bindings.length >= CARD_LIMITS.bindings) return card
  return { ...card, bindings: i < 0 ? [...card.bindings, b] : card.bindings.map((x, j) => (j === i ? b : x)) }
}
export const removeBinding = (card: StudioCard, i: number): StudioCard => ({ ...card, bindings: card.bindings.filter((_, j) => j !== i) })
/**
 * Change binding `i`. A new target takes that target's range (a target another binding has is refused); a source
 * changed to or from LFO brings or drops the wave; MIN and MAX stay apart by at least the step.
 */
export function setBinding(card: StudioCard, i: number, p: Partial<Pick<Binding, 'key' | 'source' | 'min' | 'max'>> & { lfo?: Partial<Lfo> }): StudioCard {
  const b = card.bindings[i]
  if (!b) return card
  let n: Binding = { ...b }
  if (p.key !== undefined && p.key !== b.key) {
    if (card.bindings.some((x, j) => j !== i && x.key === p.key)) return card
    n = { ...n, key: p.key, ...rangeFor({ ...card, bindings: card.bindings.filter((_, j) => j !== i) }, p.key) }
  }
  if (p.source !== undefined) {
    const { lfo: _, ...rest } = n
    n = p.source === 'lfo' ? { ...rest, source: p.source, lfo: n.lfo ?? { ...DEFAULT_LFO } } : { ...rest, source: p.source }
  }
  if (p.lfo && n.source === 'lfo') n = { ...n, lfo: normLfo({ ...(n.lfo ?? DEFAULT_LFO), ...p.lfo }) }
  if (p.min !== undefined && Number.isFinite(p.min)) n = { ...n, min: p.min, max: Math.max(n.max, p.min + n.step) }
  if (p.max !== undefined && Number.isFinite(p.max)) n = { ...n, max: p.max, min: Math.min(n.min, p.max - n.step) }
  return { ...card, bindings: card.bindings.map((x, j) => (j === i ? n : x)) }
}

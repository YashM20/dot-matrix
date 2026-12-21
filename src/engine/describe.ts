/**
 * describe(): a pure text description of a card, so agents can *read* any board (MCP
 * `describe_board`, screen readers, logs). It calls the card's own `layers(ctx)` once and reads
 * metadata only — control values from `data`, strings from text fields (`Field.text`) — so it never
 * samples, renders or touches the DOM, and the same context always gives the same description.
 */
import type { Control, FrameContext } from './context'
import type { GridConfig, Layer } from './types'
import { controlValueText } from './interaction/controls'

// a card's control in words; it lives with the control math, so the site's control overlay takes it without the rest of describe()
export { controlValueText }

/** What `describe` needs from a card (structurally a widget preset; the engine does not import widgets). */
export interface Describable {
  id: string
  name: string
  label?: string
  group?: string
  grid: GridConfig
  animated?: boolean
  /** Shows real data from a feed (not the red header dot, which is `live`). */
  liveData?: boolean
  clock?: boolean
  controls?: Control[]
  defaults?: Record<string, number>
  layers(ctx: FrameContext): Layer[]
}
export interface DescribableBoard { id: string; title: string; items: Describable[] }

export interface ControlDescription {
  key: string
  kind: Control['kind']
  label: string
  value: number
  /** `value` in words: the option name, on/off, a percentage of the range, …; empty for a button that is up */
  valueText: string
  min: number; max: number
}
export interface CardDescription {
  id: string
  name: string
  /** `ctx.state`, else the first segmented / toggle control's value, else `animated` / `static`. */
  state: string
  /** Data the card was described with (defaults merged under `ctx.data`), keys sorted. */
  data: Record<string, number>
  controls: ControlDescription[]
  /** Strings drawn on the card, in layer order (duplicates removed). */
  text: string[]
  /** One paragraph for an agent or a log: id, group, state, text and controls. */
  summary: string
  /** The accessible name of the card's picture: its name, then the words drawn on it (no ids, no controls). */
  label: string
}
export interface BoardDescription { id: string; title: string; cards: CardDescription[]; summary: string }

/** Describe one card under `ctx` (missing fields default to t = 0 and the card's `defaults`). */
export function describe(preset: Describable, ctx: Partial<FrameContext> = {}): CardDescription {
  const merged = { ...preset.defaults, ...ctx.data }
  const data: Record<string, number> = {}
  for (const k of Object.keys(merged).sort()) data[k] = merged[k]
  // a description only draws: a card with state of its own changes nothing for it (#565)
  const frame: FrameContext = { ...ctx, t: ctx.t ?? 0, data, pure: true }
  const controls: ControlDescription[] = (preset.controls ?? []).map(c => ({
    key: c.key, kind: c.kind, label: c.label,
    value: Number.isFinite(data[c.key]) ? data[c.key] : (c.min ?? 0),
    valueText: controlValueText(c, data),
    min: c.min ?? 0, max: c.max ?? (c.kind === 'segmented' ? Math.max(0, (c.options ?? 1) - 1) : 1),
  }))
  const text: string[] = []
  let layers: Layer[] = []
  try { layers = preset.layers(frame) } catch { /* a card that cannot draw this context still gets a description */ }
  for (const l of layers) { const s = l.field.text?.trim(); if (s && !text.includes(s)) text.push(s) }
  // one toggle can stand for the card's state; with several (chips, a step sequencer) the first says nothing about it
  const toggles = controls.filter(c => c.kind === 'toggle')
  const pick = controls.find(c => c.kind === 'segmented') ?? (toggles.length === 1 ? toggles[0] : undefined)
  const state = ctx.state ?? (pick ? pick.valueText : preset.animated ? 'animated' : 'static')
  const parts = [`${preset.name} (${preset.id}${preset.group ? `, ${preset.group}` : ''}${preset.liveData ? ', live' : ''}): ${state}.`]
  if (text.length) parts.push(`Shows ${text.map(s => `"${s}"`).join(', ')}.`)
  if (controls.length) parts.push(`Controls: ${controls.map(c => `${c.label}${c.valueText ? ` = ${c.valueText}` : ''} (${c.kind})`).join('; ')}.`)
  const ui = (['hover', 'pressed', 'focus'] as const).filter(k => ctx[k]).map(k => `${k} ${ctx[k]}`)
  if (ui.length) parts.push(`Input: ${ui.join(', ')}.`)
  return { id: preset.id, name: preset.name, state, data, controls, text, summary: parts.join(' '), label: spokenLabel(preset, text) }
}

/**
 * Symbols the dot font draws, as the words a reader should say (#413); an empty word drops the symbol (a status dot).
 * Cards draw icons as dots; this covers a card that keeps one in its text.
 */
const SAID: Record<string, string> = { '→': 'to', '▶': 'play', '■': 'stop', '✓': 'done', '●': '', '○': '' }
const SYMBOL = new RegExp(`[${Object.keys(SAID).join('')}]`, 'g')
const spoken = (s: string) => s.replace(SYMBOL, ch => ` ${SAID[ch]} `).replace(/\s+/g, ' ').trim()

/** Longest accessible name the site reads out; a card that prints a lot (a news list) stops at a whole string. */
const LABEL_MAX = 240
/** Name, then the drawn strings, minus the label row that only repeats the name and the card number drawn on its own (MOSAIC's red number). */
export function spokenLabel(preset: Describable, text: readonly (string | undefined)[]): string {
  const name = `${preset.name}${preset.liveData ? ' (live)' : ''}`, num = /^(\d{2})\s/.exec(preset.label ?? '')?.[1] ?? ''
  const own = new Set([preset.name, preset.label ?? '', num].map(s => s.replace(/\s+/g, ' ').trim().toUpperCase()))
  const seen = new Set<string>()
  let out = name, first = true
  for (const raw of text) {
    const trimmed = raw?.trim()
    if (!trimmed || seen.has(trimmed)) continue
    seen.add(trimmed)
    const s = spoken(trimmed)
    if (!s || own.has(s.toUpperCase())) continue
    const next = `${out}${first ? ': ' : ', '}${s}`
    if (next.length > LABEL_MAX) break
    out = next; first = false
  }
  return out
}

/** Accessible name for `DotWidget`: reuse live-frame `text` when present, else run `describe()` with `dataKey` JSON. */
export function cardLabel(preset: Describable, dataKey: string, text?: readonly (string | undefined)[]): string {
  return text ? spokenLabel(preset, text) : describe(preset, { data: JSON.parse(dataKey) as Record<string, number>, reducedMotion: true }).label
}

/** Describe every card on a board (cards listed once per id, board order). */
export function describeBoard(board: DescribableBoard, ctx: Partial<FrameContext> = {}): BoardDescription {
  const seen = new Set<string>(), cards: CardDescription[] = []
  for (const p of board.items) if (!seen.has(p.id)) { seen.add(p.id); cards.push(describe(p, ctx)) }
  return { id: board.id, title: board.title, cards, summary: `${board.title} (${board.id}): ${cards.length} cards — ${cards.map(c => `${c.name} ${c.state}`).join(', ')}.` }
}

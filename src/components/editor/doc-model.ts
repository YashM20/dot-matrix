/** The MAKE editor document's shape (doc.ts): its version, frames, groups and selections, the accessors every part reads, and the group tidy that keeps a frame's groups and locks in step with its stack. */
import { presets } from '../../engine/theme/tokens'
import type { ThemeTokens } from '../../engine/types'
import { normalizeZ, stackOrder, type StudioCard, type StudioLayer } from '../studio/doc'

/**
 * v2 (E2): frames may carry `locked`, `locks` and `groups`. A v1 document is a valid v2 one.
 * v3 (E4, #18): a card's machine edges trigger on press, release, after or manual (`machine.ts`). `migrateDoc` brings
 * v1 and v2 up; a v2 edge's free word becomes a trigger (an unknown one `manual`).
 * v4 (E4, #18): bindings drive data keys and layer parameters from sources (`bindings.ts`); an LFO carries its wave.
 * A v3 LFO has none and gets the v3 sine (`normBindings`).
 */
export const EDITOR_VERSION = 4
export type ThemeName = keyof typeof presets
export const THEMES = Object.keys(presets) as ThemeName[]
/** Layers grouped inside a frame (E2): a run of adjacent layers in the stack, listed top → bottom. */
export interface LayerGroup { id: string; name: string; layers: string[] }
export interface EditorFrame {
  id: string
  /** World position of the top-left corner, CSS px at 100 %. */
  x: number
  y: number
  theme: ThemeName
  hidden?: boolean
  /** Locked on the canvas: clicks, marquees and select-all pass through it; it is not dragged or resized. LAYERS still selects it. */
  locked?: boolean
  /** Ids of this frame's layers locked on the canvas (not hit, not dragged). */
  locks?: string[]
  /** Layer groups; a layer is in at most one (no nesting: a card is a flat stack of fields). */
  groups?: LayerGroup[]
  /** Where it came from: `preset:<id>`, `program:<hash>` (dedupes `?make=code&p=` reloads), `draw`, `blank`. */
  source?: string
  card: StudioCard
}
export interface EditorDoc { kind: 'dot480.editor'; v: number; name: string; frames: EditorFrame[] }
/**
 * A selection: frames, or layers inside one frame (never both, never layers of two frames).
 * `frame` / `layer` are the primary (what the inspector shows); `more` holds the other ids at the same
 * level: frame ids when `layer` is unset, else layer ids of `frame`.
 */
export interface Sel { frame?: string; layer?: string; more?: string[] }
/** One layer of one frame. */
export interface LayerRef { frame: string; layer: string }

export const pitchOf = (c: StudioCard) => c.grid.pitch ?? 4
/** Frame size in world px. */
export const frameSize = (f: EditorFrame) => ({ w: f.card.grid.cols * pitchOf(f.card), h: f.card.grid.rows * pitchOf(f.card) })
export const themeOf = (f: Pick<EditorFrame, 'theme'>): ThemeTokens => presets[f.theme] ?? presets.dot480
export const frameById = (d: EditorDoc, id?: string) => (id ? d.frames.find(f => f.id === id) : undefined)
export const layerOf = (d: EditorDoc, s: Sel): StudioLayer | undefined => frameById(d, s.frame)?.card.layers.find(l => l.id === s.layer)
/** Layers top → bottom (what the layers panel lists). */
export const topDown = (c: StudioCard) => [...stackOrder(c.layers)].reverse()
export const groupOf = (f: EditorFrame | undefined, layer?: string) => (layer ? f?.groups?.find(g => g.layers.includes(layer)) : undefined)
/**
 * Keep a frame's groups and locks in step with its stack: ids of removed layers go, empty groups go,
 * a layer sits in one group only, and each group's members are adjacent, at the place of its topmost
 * member (a layer moved into a group's run is pushed below it). Returns `f` itself when nothing changes.
 */
export function tidyGroups(f: EditorFrame): EditorFrame {
  if (!f.groups?.length && !f.locks?.length) {
    if (!f.groups && !f.locks) return f
    const { groups: _g, locks: _l, ...bare } = f
    return bare
  }
  const list = topDown(f.card).map(l => l.id), have = new Set(list), seen = new Set<string>()
  const groups = (f.groups ?? []).map(g => ({ ...g, layers: list.filter(id => g.layers.includes(id) && !seen.has(id) && (seen.add(id), true)) })).filter(g => g.layers.length)
  const of = new Map(groups.flatMap(g => g.layers.map(id => [id, g] as const)))
  const out: string[] = [], done = new Set<LayerGroup>()
  for (const id of list) {
    const g = of.get(id)
    if (!g) out.push(id)
    else if (!done.has(g)) { done.add(g); out.push(...g.layers) }
  }
  const locks = f.locks?.filter(id => have.has(id))
  const sameGroups = groups.length === (f.groups?.length ?? 0) && groups.every((g, i) => g.layers.join() === f.groups![i].layers.join())
  const sameLocks = (locks?.length ?? 0) === (f.locks?.length ?? 0)
  const sameOrder = out.join() === list.join()
  if (sameGroups && sameLocks && sameOrder) return f
  const { groups: _g, locks: _l, ...rest } = f
  const next: EditorFrame = { ...rest }
  const g2 = sameGroups ? f.groups : groups, l2 = sameLocks ? f.locks : locks
  if (g2?.length) next.groups = g2
  if (l2?.length) next.locks = l2
  if (!sameOrder) { const by = new Map(f.card.layers.map(l => [l.id, l] as const)); next.card = { ...f.card, layers: normalizeZ(out.map(id => by.get(id)!).reverse()) } }
  return next
}

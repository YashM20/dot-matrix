/** Making Dot Studio cards and layers (doc.ts): new layers and cards, paint cells, stack order, and cards imported from a preset or a DOTS program. */
import type { GridConfig } from '../../engine/types'
import { SHARE_GRIDS, type SharedProgram } from '../../lib/share'
import { latticeGrid } from '../../engine/sampler/gridSampler'
import { fromBase64, toBase64 } from '../../spec/codec'
import { tileStyle, TILE, widgetById, withChrome } from '../../widgets'
import { STUDIO_VERSION, type LayerBase, type IRLayer, type TextLayer, type SitesLayer, type PresetLayer, type PaintLayer, type StudioLayer, type StudioCard } from './doc-model'

// ── construction ───────────────────────────────────────────────────────────
let seq = 0
export const newId = (prefix = 'l') => `${prefix}${Date.now().toString(36).slice(-4)}${(seq++).toString(36)}`
const base = (name: string, z: number): LayerBase => ({ id: newId(), name, tone: 'auto', z, blend: 'normal', visible: true })
export const irLayer = (src: string, o: Partial<IRLayer> = {}): IRLayer => ({ ...base('field', 0), kind: 'ir', src, lattice: 1, ...o })
export const textLayer = (text: string, o: Partial<Omit<TextLayer, 'params'>> & { params?: Partial<TextLayer['params']> } = {}): TextLayer => {
  const { params, ...rest } = o
  return { ...base('text', 0), tone: 'value', kind: 'text', lattice: 1, ...rest, params: { text, col: 8, row: 8, align: 'left', scale: 1, smooth: false, ...params } }
}
/** An empty paint layer covering `grid` on `lattice` (the grid it will be sampled on). */
export const paintLayer = (grid: GridConfig, o: Partial<Omit<PaintLayer, 'cols' | 'rows' | 'cells'>> & { cells?: Uint8Array } = {}): PaintLayer => {
  const { cells, ...rest } = o, lattice = rest.lattice ?? 1, sub = latticeGrid(grid, lattice)
  const bytes = cells && cells.length === sub.cols * sub.rows ? cells : new Uint8Array(sub.cols * sub.rows)
  return { ...base('paint', 0), tone: 'value', kind: 'paint', ...rest, lattice, cols: sub.cols, rows: sub.rows, cells: toBase64(bytes) }
}
/**
 * Cells being painted right now, by layer id: a stroke edits a copy here (the compiled field reads it
 * first), and the finished stroke is committed as one document edit. React-free, module-level.
 */
export const PAINT_LIVE = new Map<string, Uint8Array>()
const paintMemo = new Map<string, Uint8Array>()
/** The decoded cells of a paint layer (memoised by the base64 string; a handful of layers at most). */
export function paintCells(l: PaintLayer): Uint8Array {
  let a = paintMemo.get(l.cells)
  if (!a) {
    a = fromBase64(l.cells)
    if (paintMemo.size > 48) paintMemo.delete(paintMemo.keys().next().value!)
    paintMemo.set(l.cells, a)
  }
  return a
}
export const sitesLayer = (o: Partial<Omit<SitesLayer, 'params'>> & { params?: Partial<SitesLayer['params']> } = {}): SitesLayer => {
  const { params, ...rest } = o
  return { ...base('sites', 0), tone: 'idle', kind: 'sites', src: '1', size: 2, ...rest, params: { shape: 'ring', cx: 72, cy: 76, r: 44, x1: 120, y1: 76, spacing: 4.5, start: 0, sweep: Math.PI * 2, ...params } }
}

export const DEFAULT_TRANSITIONS: StudioCard['transitions'] = {
  enter: { mask: 'bayer', ease: 'decelerate', ms: 420 },
  change: { mask: 'diagonal', ease: 'emphasized', ms: 360 },
  exit: { mask: 'bayer', ease: 'accelerate', ms: 220 },
}

export function newCard(name = 'untitled'): StudioCard {
  return {
    kind: 'dot480.studio', v: STUDIO_VERSION, id: newId('c'), name,
    grid: { ...TILE }, style: { ...tileStyle }, layers: [], data: {}, controls: [], bindings: [],
    states: [{ name: 'idle', data: {} }], machine: [], transitions: structuredClone(DEFAULT_TRANSITIONS),
    timeline: { length: 3, changeAt: 1.2 }, animated: true,
  }
}

/** Re-number `z` to the array order (index 0 = bottom). */
export const normalizeZ = (layers: StudioLayer[]): StudioLayer[] => layers.map((l, i) => (l.z === i ? l : { ...l, z: i }))
/** Layers bottom → top: by `z`, ties by array order. */
export const stackOrder = (layers: StudioLayer[]): StudioLayer[] => layers.map((l, i) => [l, i] as const).sort((a, b) => a[0].z - b[0].z || a[1] - b[1]).map(([l]) => l)

// ── imports ────────────────────────────────────────────────────────────────
export const pitchOf = (g: GridConfig) => g.pitch ?? 4
/** A preset as a read-only reference stack: one `preset-layer` per layer it draws at t = 0 with its defaults. */
export function importPreset(id: string): StudioCard {
  const p = widgetById(id)
  if (!p) throw new Error(`no preset "${id}"`)
  const layers = withChrome(p)({ t: 0, data: { ...p.defaults } })
  const card = newCard(p.name.toLowerCase())
  card.grid = { ...p.grid, pitch: pitchOf(p.grid) }
  card.style = { ...p.style }
  card.data = { ...p.defaults }
  card.states = [{ name: 'default', data: { ...p.defaults } }]
  card.controls = p.controls ? structuredClone(p.controls) : []
  card.reference = id
  card.animated = !!p.animated
  card.layers = layers.map((l, i): PresetLayer => ({
    id: newId(), name: `${id} #${i}${l.field.text ? ` "${l.field.text}"` : l.sites ? ' sites' : l.lattice ? ` ${l.lattice}×` : ''}`.slice(0, 64), // a long text layer's name
    kind: 'preset-layer', params: { preset: id, index: i }, tone: 'preset', z: i, blend: 'normal', visible: true,
  }))
  card.bindings = Object.entries(p.defaults ?? {}).slice(0, 8).map(([key, v]) => ({ key, kind: 'slider', min: Math.min(0, v), max: Math.max(1, v * 2 || 1), step: Number.isInteger(v) && Math.abs(v) > 1 ? 1 : .01 }))
  return card
}

/** A DOTS program (`src/lib/share.ts`) as a one-layer card on its grid, lattice and tone. */
export function importDots(p: SharedProgram): StudioCard {
  const card = newCard(programTitle(p.src))
  card.grid = { ...SHARE_GRIDS[p.grid] }
  card.layers = [irLayer(p.src, { name: 'dots program', tone: p.tone, lattice: p.lattice })]
  card.animated = /\bt\b/.test(p.src)
  return card
}
const programTitle = (src: string) => (/^\s*\/\/\s*([A-Za-z0-9][\w -]{0,23})/.exec(src)?.[1].split(/[:—-]/)[0].trim() || 'dots').toLowerCase()

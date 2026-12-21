/** Building and editing the MAKE editor document (doc.ts): new frames and cards, the seed document, pure edits of frames and layers, nudges and frame resize. */
import { latticeGrid } from '../../engine/sampler/gridSampler'
import type { GridConfig } from '../../engine/types'
import { programHash, type SharedProgram } from '../../lib/share'
import { toBase64 } from '../../spec/codec'
import type { LayerSpec } from '../../spec/types'
import { TILE, widgetById } from '../../widgets'
import { EXAMPLES } from '../dwitter/examples'
import { compileCard, importDots, importPreset, irLayer, newCard, newId, normalizeZ, paintCells, paintLayer, stackOrder, textLayer, type PaintLayer, type StudioCard, type StudioLayer } from '../studio/doc'
import { EDITOR_VERSION, type EditorFrame, type EditorDoc, type LayerRef, pitchOf, frameSize, frameById, layerOf, topDown, tidyGroups } from './doc-model'

// ── construction ───────────────────────────────────────────────────────────
export const GAP = 48
/** A free spot for a `w`×`h` frame: right of the last row of frames, or a new row under everything (never overlapping). */
export function placeFor(d: EditorDoc, w: number, h = w): { x: number; y: number } {
  const boxes = d.frames.filter(f => !f.hidden).map(f => ({ ...frameSize(f), x: f.x, y: f.y }))
  if (!boxes.length) return { x: 0, y: 0 }
  const left = Math.min(...boxes.map(b => b.x)), rowW = Math.max(1400, (boxes[0]?.w ?? 400) * 4)
  const lastTop = Math.max(...boxes.map(b => b.y)), row = boxes.filter(b => b.y >= lastTop - 1)
  const free = (x: number, y: number) => !boxes.some(b => x < b.x + b.w + GAP / 2 && b.x < x + w + GAP / 2 && y < b.y + b.h + GAP / 2 && b.y < y + h + GAP / 2)
  const x = snap(Math.max(...row.map(b => b.x + b.w)) + GAP)
  if (x + w - left <= rowW && free(x, lastTop)) return { x, y: lastTop }
  return { x: left, y: snap(Math.max(...boxes.map(b => b.y + b.h)) + GAP * 1.5) }
}
const snap = (n: number, k = 4) => Math.round(n / k) * k
export const frameOf = (card: StudioCard, at: { x: number; y: number }, o: Partial<EditorFrame> = {}): EditorFrame => ({ id: newId('f'), x: snap(at.x), y: snap(at.y), theme: 'dot480', card, ...o })
export function addFrame(d: EditorDoc, card: StudioCard, o: Partial<EditorFrame> & { at?: { x: number; y: number } } = {}): { doc: EditorDoc; frame: EditorFrame } {
  const { at, ...rest } = o, pitch = pitchOf(card)
  const frame = frameOf(card, at ?? placeFor(d, card.grid.cols * pitch, card.grid.rows * pitch), rest)
  return { doc: { ...d, frames: [...d.frames, frame] }, frame }
}
/** A preset as a frame: its layers as a live, read-only reference stack (the same pixels as on its board). */
export const presetCard = (id: string): StudioCard => importPreset(id)
/** A Field IR program (an example, a `?make=code&p=` link) as a one-layer frame on its grid; `data.*` it reads start at .5. */
export function programCard(p: SharedProgram): StudioCard {
  const c = importDots(p), prog = compileCard(c)
  c.data = Object.fromEntries(prog.keys.map(k => [k, .5]))
  c.bindings = prog.keys.map(key => ({ key, kind: 'slider', min: 0, max: 1, step: .01 }))
  return c
}
export const programSource = (p: SharedProgram) => `program:${programHash(p)}`
/** An empty frame on a share grid (tile / wide / tall) or any size. */
export function blankCard(grid: GridConfig = TILE, name = 'frame'): StudioCard {
  const c = newCard(name)
  c.grid = { ...grid, pitch: grid.pitch ?? 4 }
  c.animated = false
  return c
}
/** A drawing frame: one empty paint layer, like the old DRAW board (80×80 dots at 4 px). */
export function drawingCard(cols = 80, rows = 80, pitch = 4, lattice = 1): StudioCard {
  const c = blankCard({ cols, rows, pitch }, 'drawing')
  c.style = { shape: 'squircle', sizeMin: .3, sizeMax: 1.6, cornerRoundness: .72, opacityMode: 'fromValue', quantizeSteps: 5 }
  c.layers = [paintLayer(c.grid, { name: 'paint', lattice })]
  return c
}
export const newIRLayer = (n: number, src = '// field\n.5 + .5 * sin(u * 12 + v * 4 - t * 2)') => irLayer(src, { name: `code ${n}`, lattice: 2 })
export const newTextLayer = (n: number, col: number, row: number) => textLayer('TEXT', { name: `text ${n}`, lattice: 2, params: { col, row } })

/** The first document a visitor sees: two reference cards and a code frame in a row (plus the last Studio card, if any). */
export function seedDoc(extra?: StudioCard): EditorDoc {
  let d: EditorDoc = { kind: 'dot480.editor', v: EDITOR_VERSION, name: 'untitled', frames: [] }
  const add = (card: StudioCard, o: Partial<EditorFrame> = {}) => { d = addFrame(d, card, o).doc }
  for (const id of ['level-03', 'afterlight']) if (widgetById(id)) add(presetCard(id), { source: `preset:${id}` })
  const ripple = EXAMPLES[0]
  if (ripple) add(programCard(ripple), { source: programSource(ripple) })
  if (extra) add(extra, { source: 'studio' })
  return d
}

// ── edits (pure: each returns a new document; untouched frames and layers keep their identity) ──
export const editFrame = (d: EditorDoc, id: string, fn: (f: EditorFrame) => EditorFrame): EditorDoc => ({ ...d, frames: d.frames.map(f => (f.id === id ? fn(f) : f)) })
/** Edit a frame's card; its groups and locks follow the new stack (`tidyGroups`). */
export const editCard = (d: EditorDoc, id: string, fn: (c: StudioCard) => StudioCard): EditorDoc => editFrame(d, id, f => tidyGroups({ ...f, card: fn(f.card) }))
export const editLayer = (d: EditorDoc, s: LayerRef, fn: (l: StudioLayer) => StudioLayer): EditorDoc =>
  editCard(d, s.frame, c => ({ ...c, layers: c.layers.map(l => (l.id === s.layer ? fn(l) : l)) }))
export function addLayer(d: EditorDoc, frame: string, l: StudioLayer): EditorDoc {
  return editCard(d, frame, c => ({ ...c, layers: normalizeZ([...stackOrder(c.layers), l]), animated: c.animated || l.kind === 'ir' && /\bt\b/.test(l.src) }))
}
export const removeLayer = (d: EditorDoc, s: LayerRef): EditorDoc => editCard(d, s.frame, c => ({ ...c, layers: normalizeZ(stackOrder(c.layers).filter(l => l.id !== s.layer)) }))
export const removeFrame = (d: EditorDoc, id: string): EditorDoc => ({ ...d, frames: d.frames.filter(f => f.id !== id) })
export function duplicateLayer(d: EditorDoc, s: LayerRef): { doc: EditorDoc; id?: string } {
  const l = layerOf(d, s)
  if (!l) return { doc: d }
  const c = { ...structuredClone(l), id: newId(), name: `${l.name} copy` }
  return { doc: editCard(d, s.frame, card => { const list = stackOrder(card.layers), i = list.findIndex(x => x.id === l.id); list.splice(i + 1, 0, c); return { ...card, layers: normalizeZ(list) } }), id: c.id }
}
/** A deep copy of a frame with new frame, card, layer and group ids (groups and locks follow), moved by `dx`, `dy`. */
export function cloneFrame(f: EditorFrame, dx = 0, dy = 0): EditorFrame {
  const ids = new Map(f.card.layers.map(l => [l.id, newId()] as const)), re = (id: string) => ids.get(id) ?? id
  const card = { ...structuredClone(f.card), id: newId('c'), layers: f.card.layers.map(l => ({ ...structuredClone(l), id: re(l.id) })) }
  const copy: EditorFrame = { ...f, id: newId('f'), x: f.x + dx, y: f.y + dy, card, source: undefined }
  if (f.groups) copy.groups = f.groups.map(g => ({ ...g, id: newId('g'), layers: g.layers.map(re) }))
  if (f.locks) copy.locks = f.locks.map(re)
  return copy
}
export function duplicateFrame(d: EditorDoc, id: string): { doc: EditorDoc; id?: string } {
  const f = frameById(d, id)
  if (!f) return { doc: d }
  const copy = cloneFrame(f, frameSize(f).w + GAP, 0)
  return { doc: { ...d, frames: [...d.frames, copy] }, id: copy.id }
}
/** Move a layer to list position `to` (0 = top of the stack). */
export function moveLayer(d: EditorDoc, s: LayerRef, to: number): EditorDoc {
  return editCard(d, s.frame, c => {
    const list = topDown(c), from = list.findIndex(l => l.id === s.layer)
    if (from < 0 || to < 0 || to >= list.length || from === to) return c
    const [l] = list.splice(from, 1); list.splice(to, 0, l)
    return { ...c, layers: normalizeZ(list.reverse()) }
  })
}
/** Bring a frame to the top of the canvas (drawn last, hit first). */
export const raiseFrame = (d: EditorDoc, id: string): EditorDoc => { const f = frameById(d, id); return f && d.frames[d.frames.length - 1] !== f ? { ...d, frames: [...d.frames.filter(x => x !== f), f] } : d }

/**
 * A card spec v1 layer shifted by whole card cells (E3), or undefined when it has no place of its own:
 * sites move their points; text moves its anchor (card cells) or, on a lattice, its lattice origin;
 * a generator and an IR field placed into `bounds` move their origin. A full-card field, a raster: no.
 */
export function nudgeSpec(s: LayerSpec, dc: number, dr: number): LayerSpec | undefined {
  const origin = (o: [number, number] | undefined, lattice: number | undefined) => {
    const next: [number, number] = [(o?.[0] ?? 0) + dc, (o?.[1] ?? 0) + dr]
    return !next[0] && !next[1] && lattice === undefined ? undefined : next
  }
  const withOrigin = <T extends { origin?: [number, number]; lattice?: number }>(x: T): T => {
    const { origin: _, ...rest } = x, o = origin(x.origin, x.lattice)
    return (o ? { ...rest, origin: o } : rest) as T
  }
  if (s.kind === 'sites') return { ...s, points: s.points.map(p => (p.length === 3 ? [p[0] + dc, p[1] + dr, p[2]] : [p[0] + dc, p[1] + dr])) }
  if (s.kind === 'text') return (s.lattice ?? 1) === 1 && !s.origin ? { ...s, at: [s.at[0] + dc, s.at[1] + dr] } : withOrigin(s)
  if (s.kind === 'generator' || (s.kind === 'ir' && s.bounds)) return withOrigin(s)
  return undefined
}
/** Shift a layer that has a position (text, sites, placed spec layers) by whole cells. Others are fields over the whole card. */
export function nudgeLayer(l: StudioLayer, dc: number, dr: number): StudioLayer {
  if (l.kind === 'text') return { ...l, params: { ...l.params, col: l.params.col + dc, row: l.params.row + dr } }
  if (l.kind === 'sites') return { ...l, params: { ...l.params, cx: l.params.cx + dc, cy: l.params.cy + dr, x1: l.params.x1 + dc, y1: l.params.y1 + dr } }
  if (l.kind === 'spec' && (dc || dr)) { const spec = nudgeSpec(l.spec, dc, dr); return spec ? { ...l, spec } : l }
  return l
}
export const movable = (l?: StudioLayer) => l?.kind === 'text' || l?.kind === 'sites' || (l?.kind === 'spec' && !!nudgeSpec(l.spec, 1, 0))

/**
 * Resize a frame to `cols`×`rows` cells, `dc`/`dr` cells added on the left/top (negative = removed).
 * Text, sites and painted cells stay where they are on screen; fields over the whole card (IR, spec,
 * reference layers) re-sample at the new size.
 */
export function resizeFrame(f: EditorFrame, cols: number, rows: number, dc = 0, dr = 0): EditorFrame {
  cols = Math.max(8, Math.min(512, Math.round(cols))); rows = Math.max(8, Math.min(512, Math.round(rows)))
  const pitch = pitchOf(f.card), grid = { ...f.card.grid, cols, rows }
  const layers = f.card.layers.map((l): StudioLayer => {
    if (l.kind === 'paint') return repaint(l, grid, dc, dr)
    return (dc || dr) && (l.kind === 'text' || l.kind === 'sites') ? nudgeLayer(l, dc, dr) : l
  })
  return { ...f, x: f.x - dc * pitch, y: f.y - dr * pitch, card: { ...f.card, grid, layers } }
}
function repaint(l: PaintLayer, grid: GridConfig, dc: number, dr: number): PaintLayer {
  const sub = latticeGrid(grid, l.lattice), a = paintCells(l), out = new Uint8Array(sub.cols * sub.rows)
  const oc = Math.round(dc / l.lattice), or = Math.round(dr / l.lattice)
  for (let r = 0; r < sub.rows; r++) for (let c = 0; c < sub.cols; c++) {
    const sc = c - oc, sr = r - or
    if (sc >= 0 && sr >= 0 && sc < l.cols && sr < l.rows) out[r * sub.cols + c] = a[sr * l.cols + sc]
  }
  return { ...l, cols: sub.cols, rows: sub.rows, cells: toBase64(out) }
}

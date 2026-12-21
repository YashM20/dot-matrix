/** Edits of many in the MAKE editor document (doc.ts, E2 and E6): groups, locks, copies of frames and layers, and stack order. */
import { newId, normalizeZ, stackOrder, type StudioLayer } from '../studio/doc'
import { type LayerGroup, type EditorFrame, type EditorDoc, frameSize, frameById, topDown, groupOf, tidyGroups } from './doc-model'
import { GAP, editFrame, editCard, cloneFrame, nudgeLayer } from './doc-edit'

// ── groups, locks and edits of many (E2) ──────────────────────────────────────
/** The stack as units, top → bottom: a group is one unit, every other layer its own. */
export function unitsOf(f: EditorFrame): string[][] {
  const out: string[][] = [], done = new Set<LayerGroup>(), list = topDown(f.card)
  for (const l of list) {
    const g = groupOf(f, l.id)
    if (!g) out.push([l.id])
    else if (!done.has(g)) { done.add(g); out.push(list.filter(x => g.layers.includes(x.id)).map(x => x.id)) }
  }
  return out
}
/** Group layers of a frame (≥ 1). Layers leave the groups they were in; the group sits at its topmost member. */
export function groupLayers(d: EditorDoc, frame: string, ids: string[], name?: string): { doc: EditorDoc; id?: string } {
  const f = frameById(d, frame), take = f ? topDown(f.card).map(l => l.id).filter(id => ids.includes(id)) : []
  if (!f || !take.length) return { doc: d }
  const id = newId('g'), n = (f.groups?.length ?? 0) + 1
  const groups = [...(f.groups ?? []).map(g => ({ ...g, layers: g.layers.filter(x => !take.includes(x)) })), { id, name: name ?? `group ${n}`, layers: take }]
  return { doc: editFrame(d, frame, x => tidyGroups({ ...x, groups })), id }
}
/** Dissolve a group: its layers stay where they are in the stack. */
export const ungroup = (d: EditorDoc, frame: string, group: string): EditorDoc =>
  editFrame(d, frame, f => tidyGroups({ ...f, groups: f.groups?.filter(g => g.id !== group) }))
export const renameGroup = (d: EditorDoc, frame: string, group: string, name: string): EditorDoc =>
  editFrame(d, frame, f => ({ ...f, groups: f.groups?.map(g => (g.id === group ? { ...g, name: name.slice(0, 64) } : g)) }))
/** Lock or unlock frames (`on` undefined: flip each). */
export const lockFrames = (d: EditorDoc, ids: string[], on?: boolean): EditorDoc => ({
  ...d,
  frames: d.frames.map(f => {
    if (!ids.includes(f.id)) return f
    const { locked: _, ...rest } = f
    return on ?? !f.locked ? { ...rest, locked: true } : rest
  }),
})
/** Lock or unlock layers of a frame. */
export const lockLayers = (d: EditorDoc, frame: string, ids: string[], on: boolean): EditorDoc => editFrame(d, frame, f => {
  const set = new Set(f.locks ?? [])
  for (const id of ids) { if (on) set.add(id); else set.delete(id) }
  const { locks: _, ...rest } = f
  return set.size ? { ...rest, locks: [...set] } : rest
})
export const removeFrames = (d: EditorDoc, ids: string[]): EditorDoc => ({ ...d, frames: d.frames.filter(f => !ids.includes(f.id)) })
export const removeLayers = (d: EditorDoc, frame: string, ids: string[]): EditorDoc => editCard(d, frame, c => ({ ...c, layers: normalizeZ(stackOrder(c.layers).filter(l => !ids.includes(l.id))) }))
/** Copy frames as one block moved by `dx`, `dy`. Returns the copies' ids in document order. */
export function copyFrames(d: EditorDoc, ids: string[], dx: number, dy: number): { doc: EditorDoc; ids: string[] } {
  const copies = d.frames.filter(f => ids.includes(f.id)).map(f => cloneFrame(f, dx, dy))
  return { doc: { ...d, frames: [...d.frames, ...copies] }, ids: copies.map(f => f.id) }
}
/** Duplicate frames as a block, to the right of their bounds (one frame: right of itself). */
export function duplicateFrames(d: EditorDoc, ids: string[]): { doc: EditorDoc; ids: string[] } {
  const fs = d.frames.filter(f => ids.includes(f.id))
  if (!fs.length) return { doc: d, ids: [] }
  const x0 = Math.min(...fs.map(f => f.x)), x1 = Math.max(...fs.map(f => f.x + frameSize(f).w))
  return copyFrames(d, ids, x1 - x0 + GAP, 0)
}
/**
 * Copy layers of a frame in place, each right above its original, moved `dc`, `dr` cells (text, sites).
 * A copied whole group becomes a new group; a copy of part of a group joins that group.
 */
export function copyLayers(d: EditorDoc, frame: string, ids: string[], dc = 0, dr = 0): { doc: EditorDoc; ids: string[] } {
  const f = frameById(d, frame)
  if (!f) return { doc: d, ids: [] }
  const map = new Map<string, string>(), stack: StudioLayer[] = []
  for (const l of stackOrder(f.card.layers)) {
    stack.push(l)
    if (!ids.includes(l.id)) continue
    const c = { ...nudgeLayer(structuredClone(l), dc, dr), id: newId(), name: `${l.name} copy`.slice(0, 64) }
    map.set(l.id, c.id); stack.push(c)
  }
  if (!map.size) return { doc: d, ids: [] }
  const groups = (f.groups ?? []).flatMap((g): LayerGroup[] => {
    if (g.layers.every(id => map.has(id))) return [g, { id: newId('g'), name: `${g.name} copy`.slice(0, 64), layers: g.layers.map(id => map.get(id)!) }]
    return [{ ...g, layers: g.layers.flatMap(id => (map.has(id) ? [map.get(id)!, id] : [id])) }]
  })
  const { groups: _, ...rest } = f
  const next = tidyGroups({ ...rest, ...(groups.length && { groups }), card: { ...f.card, layers: normalizeZ(stack) } })
  return { doc: editFrame(d, frame, () => next), ids: ids.filter(id => map.has(id)).map(id => map.get(id)!) }
}
/** Move the units (groups or single layers) holding `ids` one step up (`-1`, toward the top) or down (`1`). */
export function shiftLayers(d: EditorDoc, frame: string, ids: string[], dir: -1 | 1): EditorDoc {
  const f = frameById(d, frame)
  if (!f) return d
  const units = unitsOf(f), on = units.map(u => u.some(id => ids.includes(id))), order = units.map((_, i) => i)
  for (const i of dir < 0 ? [...order] : [...order].reverse()) {
    const at = order.indexOf(i), j = at + dir
    if (on[i] && j >= 0 && j < order.length && !on[order[j]]) { order[at] = order[j]; order[j] = i }
  }
  if (order.every((v, i) => v === i)) return d
  const by = new Map(f.card.layers.map(l => [l.id, l] as const)), out = order.flatMap(i => units[i])
  return editCard(d, frame, c => ({ ...c, layers: normalizeZ(out.map(id => by.get(id)!).reverse()) }))
}

/** Stack order (E6): one step up or down, or all the way to the front or the back. */
export type Order = 'forward' | 'backward' | 'front' | 'back'
/** Layers (their groups as one unit) by `how`; the moved ones keep their order among themselves. */
export function orderLayers(d: EditorDoc, frame: string, ids: string[], how: Order): EditorDoc {
  const dir = how === 'forward' || how === 'front' ? -1 : 1
  if (how === 'forward' || how === 'backward') return shiftLayers(d, frame, ids, dir)
  let x = d
  for (let i = 0; i < 1024; i++) { const y = shiftLayers(x, frame, ids, dir); if (y === x) break; x = y }
  return x
}
/** Frames up or down the canvas stack (the last frame draws on top); the moved ones keep their order among themselves. */
export function orderFrames(d: EditorDoc, ids: string[], how: Order): EditorDoc {
  const on = new Set(ids.filter(id => d.frames.some(f => f.id === id)))
  if (!on.size) return d
  let out: EditorFrame[]
  if (how === 'front' || how === 'back') {
    const up = d.frames.filter(f => on.has(f.id)), rest = d.frames.filter(f => !on.has(f.id))
    out = how === 'front' ? [...rest, ...up] : [...up, ...rest]
  } else {
    // one step: each moved frame swaps with the unmoved neighbour on that side (the nearest one first)
    out = [...d.frames]
    const dir = how === 'forward' ? 1 : -1, at = out.map((_, i) => i)
    for (const i of dir > 0 ? at.reverse() : at) {
      const j = i + dir
      if (on.has(out[i].id) && j >= 0 && j < out.length && !on.has(out[j].id)) [out[i], out[j]] = [out[j], out[i]]
    }
  }
  return out.every((f, i) => f === d.frames[i]) ? d : { ...d, frames: out }
}

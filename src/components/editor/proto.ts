/**
 * Prototype mode (E4, #18): the editor's runs of each frame's state machine (`machine.ts`) on the live canvas.
 * On: every frame with edges starts in its first state, the tool becomes the hand (a drag on empty canvas pans, a
 * press on a frame fires), and one rAF steps the runs: finished transitions end, `after` edges fire, frames in a
 * transition redraw. Off (STOP, Esc): the runs go, each frame shows what it showed before, the tool comes back.
 * Nothing here edits the document: a prototype changes what frames show, never what they are.
 */
import { reducedMotion } from '../../site/motion'
import type { MachineEdge } from '../studio/doc'
import { clearRuns, firingOf, hasMachine, runIds, runOf, setRun, startRun, take, tick, trigger, type Run } from './machine'
import { frameById, hitFrame, type EditorDoc } from './doc'
import { markDirty, pressPointer } from './frameLoop'
import { getEditor, useEditor, type Tool } from './store'

let raf = 0, before: { tool: Tool; preview: Record<string, string> } | undefined
const pressed = new Map<number, string>()
const now = () => (typeof performance !== 'undefined' ? performance.now() : Date.now())
const showState = (id: string, r: Run) => { const s = getEditor(); if (s.preview[id] !== r.state) s.setPreview(id, r.state) }

/** One step of every run at `t` (ms). Exported for the Node checks; the rAF calls it while prototype mode is on. */
export function protoStep(t = now(), d: EditorDoc = getEditor().h.present) {
  const still = reducedMotion()
  for (const id of runIds()) {
    const f = frameById(d, id), r = runOf(id)!
    if (!f || !hasMachine(f.card)) { setRun(id, undefined); markDirty(id); continue }
    // an edit removed the state the run was in: start again
    const cur = f.card.states.some(s => s.name === r.state) ? r : startRun(f.card, t)
    const next = tick(f.card, cur, t, still)
    if (next !== r) { setRun(id, next); showState(id, next) }
    if (next.firing || r.firing) markDirty(id)
  }
  // frames given edges (or added) while it runs join in their first state
  for (const f of d.frames) if (!runOf(f.id) && hasMachine(f.card)) { const r = startRun(f.card, t); setRun(f.id, r); showState(f.id, r) }
}
const loop = () => { raf = requestAnimationFrame(loop); protoStep() }
const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') { e.stopPropagation(); stopProto() } }

export const protoOn = () => useEditor.getState().proto
export function startProto(t = now()) {
  const s = getEditor()
  if (s.proto) return
  before = { tool: s.tool, preview: s.preview }
  clearRuns(); pressed.clear()
  useEditor.setState({ proto: true })
  s.setTool('hand')
  protoStep(t)
  if (typeof requestAnimationFrame === 'function') raf = requestAnimationFrame(loop)
  if (typeof window !== 'undefined') window.addEventListener('keydown', onKey, true)
}
export function stopProto() {
  const s = getEditor()
  if (!s.proto) return
  if (raf && typeof cancelAnimationFrame === 'function') cancelAnimationFrame(raf)
  raf = 0
  for (const id of runIds()) markDirty(id)
  clearRuns(); pressed.clear()
  if (typeof window !== 'undefined') window.removeEventListener('keydown', onKey, true)
  useEditor.setState({ proto: false, preview: before?.preview ?? {} })
  if (before) s.setTool(before.tool)
  before = undefined
}

/** A press or release on a frame (by id). Returns the state it moved to, or undefined when no edge took it. */
export function protoFire(id: string, on: 'press' | 'release', t = now()): string | undefined {
  const f = frameById(getEditor().h.present, id), r = runOf(id)
  if (!protoOn() || !f || !r) return undefined
  const next = trigger(f.card, r, on, t, reducedMotion())
  if (!next) return undefined
  setRun(id, next); showState(id, next); markDirty(id)
  return next.state
}
/** FIRE in ANIMATE: take edge `e` now from the frame's state, whatever its trigger. False when the frame has no run. */
export function protoTake(id: string, e: MachineEdge, t = now()): boolean {
  const r = runOf(id)
  if (!protoOn() || !r) return false
  const next = take(r, e, t, reducedMotion())
  setRun(id, next); showState(id, next); markDirty(id)
  return true
}
/**
 * Pointer input in prototype mode (Canvas.tsx, capture phase): a press on a frame fires its `press` edge, and the
 * release of that pointer (wherever it ends) the same frame's `release` edge. The press also holds the frame's pointer
 * for bindings to `pointer.down` (`pressPointer`). Returns true when it took the event
 * (the gestures then never see it); a press on empty canvas is left to them (the hand pans).
 */
export function protoPointer(type: 'down' | 'up', pointer: number, world?: { x: number; y: number }): boolean {
  if (!protoOn()) return false
  if (type === 'down') {
    const f = world && hitFrame(getEditor().h.present, world.x, world.y)
    if (!f) return false
    pressed.set(pointer, f.id); pressPointer(f, true, world.x, world.y); protoFire(f.id, 'press')
    return true
  }
  const id = pressed.get(pointer)
  if (id === undefined) return false
  pressed.delete(pointer)
  const f = frameById(getEditor().h.present, id)
  if (f) pressPointer(f, false)
  protoFire(id, 'release')
  return true
}
export { firingOf }

/**
 * What each frame canvas last drew at (E4, #18), without React. The render loop (`frameLoop.ts`) notes the inputs of
 * every draw: the timeline t or the live t, the previewed state, the pointer and the wall clock. A layer whose
 * parameters a binding drives (`@layer.param`) moves with them, so its hit test and selection box read the values it
 * drew with (`drawnAt`), not the ones saved in the card. Every other layer keeps its saved values (`doc.ts`).
 */
import type { StudioCard } from '../studio/doc'
import { bindingsAt, changePair, stateData, timelinePhase } from '../studio/playback'
import { boundParams } from '../studio/params'
import type { DrawnAt, EditorFrame } from './doc'
import type { FrameDraw } from './render'

const last = new Map<string, FrameDraw>()
const listeners = new Set<() => void>()
const versions = new Map<string, number>()

/** The render loop drew frame `id` with `o` (canvas, cached bitmap or sample worker alike). */
export function noteDrawn(id: string, o: FrameDraw) {
  last.set(id, o)
  versions.set(id, (versions.get(id) ?? 0) + 1)
  for (const fn of listeners) fn()
}
/** A frame canvas went away: its inputs go with it. */
export const forgetDrawn = (id: string) => { last.delete(id); versions.delete(id) }
export const drawnOf = (id: string): FrameDraw | undefined => last.get(id)
/** For `useSyncExternalStore`: a frame drew. The overlay subscribes only while a bound layer is selected or hovered. */
export function subscribeDrawn(fn: () => void) { listeners.add(fn); return () => { listeners.delete(fn) } }
/** How many times frame `id` has drawn (0 before it does): the overlay's snapshot. */
export const drawnVersion = (id: string) => versions.get(id) ?? 0

/** The state a frame shows in draw `o`: on the timeline the change pair's first state until the change starts, then the second. */
export function drawnState(card: StudioCard, o: FrameDraw): string {
  if (o.timeline) { const [a, b] = changePair(card); return timelinePhase(card, o.t).afterChange ? b : a }
  return o.state ?? card.states[0]?.name ?? ''
}
/** The t and data a card's compile read in draw `o`: the state's data with the bound values over it, as `frameDots` merges them. */
export function drawnData(card: StudioCard, o: FrameDraw): DrawnAt {
  return { t: o.t, data: { ...stateData(card, drawnState(card, o)), ...bindingsAt(card, o.t, o.now ?? Date.now(), o.pointer) } }
}
/** A layer of `card` that a binding moves (a bound position, radius or angle). */
export const boundLayer = (card: StudioCard, layerId?: string) => {
  const l = layerId ? card.layers.find(x => x.id === layerId) : undefined
  return !!l && boundParams(card, l).length > 0
}
/** Where frame `f` drew, for its hit test and layer boxes; undefined when it has no bound layer or has not drawn yet. */
export function drawnAt(f: EditorFrame): DrawnAt | undefined {
  const o = last.get(f.id)
  if (!o || !f.card.layers.some(l => boundParams(f.card, l).length)) return undefined
  return drawnData(f.card, o)
}

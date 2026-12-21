/**
 * The card input layer's loader. A card with controls draws through `InteractiveCanvas` (./InteractiveCanvas.tsx: the
 * pointer, touch and keyboard layer, and the accessibility overlay), which is its own chunk: the first screen paints
 * without it, so it stays out of first load. Every board waits for it beside its own chunk (`boardGate`), and each page
 * that draws cards names it in its cold-load hints (scripts/site/preload.ts), so an interactive card never waits on it.
 * A card mounted any other way waits for it in the nearest Suspense boundary (./interactive.ts).
 */
import type { ComponentType } from 'react'
import type { ControlInput } from '../hooks/useControlInput'
import { boardGate } from '../widgets/manifest'
import type { DotCanvasProps } from './DotCanvas'

let loaded: ComponentType<DotCanvasProps> | undefined
let pending: Promise<unknown> | undefined
/** The input layer's card, once its chunk is in. */
export const inputCard = () => loaded
/** The input layer's chunk sets its card here as it loads (a module that imports it statically has it at once). */
export const provideInteractive = (c: ComponentType<DotCanvasProps>) => { loaded = c }
/** Fetch the input layer once; a failed fetch is dropped, so the next board load tries again. */
export const loadInteractive = (): Promise<unknown> => pending ??= import('./InteractiveCanvas').catch(e => { pending = undefined; throw e })
boardGate.wait = loadInteractive

const noop = () => {}
/** The input of a card without controls: nothing is ever hovered, pressed or dragged. */
export const NO_INPUT: ControlInput = {
  ix: undefined, ixRef: { current: undefined }, inputAt: { current: -Infinity }, dragKeys: { current: new Set() },
  bindLive: () => noop, handlers: { ref: noop, onPointerDown: noop, onPointerMove: noop, onPointerUp: noop, onPointerCancel: noop, onPointerLeave: noop, onLostPointerCapture: noop, onContextMenu: noop },
  engaged: false, disengage: noop, drawn: noop, value: () => 0, set: noop, press: noop, focus: noop,
}

import { createElement, use } from 'react'
import type { DotCanvasProps } from './DotCanvas'
import { inputCard, loadInteractive } from './inputLayer'

/** A card with controls: the input layer's card (./inputLayer.ts), waiting for its chunk if a board didn't load it first.
 *  That card is one module-level component, set once, so it is never a new type between renders. */
export function Interactive(props: DotCanvasProps) {
  if (!inputCard()) use(loadInteractive())
  return createElement(inputCard()!, props)
}

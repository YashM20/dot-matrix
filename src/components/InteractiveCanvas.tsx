/**
 * A card with controls (P2): the input layer around the card's surface. Pointer, touch and keyboard input on its regions
 * become data patches through `onInput` (../hooks/useControlInput.ts), and the accessibility overlay puts one real element
 * over each control (./ControlOverlay.tsx). Its own chunk, loaded beside every board (./inputLayer.ts): the first
 * screen paints without it.
 */
import { useCallback, useEffect, useRef, useState, type ComponentProps, type RefObject } from 'react'
import { useControlInput } from '../hooks/useControlInput'
import { ControlOverlay } from './ControlOverlay'
import { DotCanvasBody, type DotCanvasProps } from './DotCanvas'
import { provideInteractive } from './inputLayer'
import { overlayTurns } from './overlayQueue'

export function InteractiveCanvas(props: DotCanvasProps) {
  const { controls, grid, data, onInput, onEngage } = props
  const raw = data ?? {}
  // the hook tells `onEngage` when a hold grabs the card and when it lets go, from the events that do it
  const input = useControlInput(controls, grid, raw, onInput, onEngage)
  const root = useRef<HTMLDivElement | null>(null), bind = input.handlers.ref
  const ref = useCallback((el: HTMLDivElement | null) => { root.current = el; bind(el) }, [bind])
  // the root shows exactly the grid, so pointer coordinates map straight to cells (and it holds pointer capture)
  return (
    <div className="dot-a11y-root" {...input.handlers} ref={ref}>
      <DotCanvasBody {...props} input={input} />
      <LaterOverlay at={root} controls={controls!} grid={grid} data={raw} input={input} />
    </div>
  )
}

/**
 * The overlay, once it is this card's turn (./overlayQueue.ts, #794): near the screen one card per task, the rest in
 * idle time. Its own state, so the turn re-renders only the overlay, never the card.
 */
function LaterOverlay({ at, ...props }: { at: RefObject<HTMLElement | null> } & ComponentProps<typeof ControlOverlay>) {
  const [shown, setShown] = useState(false)
  // the card's root is mounted before this effect runs (it holds this overlay)
  useEffect(() => {
    const el = at.current
    return el ? overlayTurns().request(el, () => setShown(true)) : undefined
  }, [at])
  // its first frame is out: the next card's overlay may go, in a new task
  useEffect(() => {
    const el = at.current
    if (!shown || !el) return
    const id = requestAnimationFrame(() => overlayTurns().done(el))
    return () => cancelAnimationFrame(id)
  }, [shown, at])
  return shown ? <ControlOverlay {...props} /> : null
}
provideInteractive(InteractiveCanvas)

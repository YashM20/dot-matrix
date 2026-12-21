/**
 * A card with controls (P2): the input layer around the card's surface. Pointer, touch and keyboard input on its regions
 * become data patches through `onInput` (../hooks/useControlInput.ts), and the accessibility overlay puts one real element
 * over each control (./ControlOverlay.tsx). Its own chunk, loaded beside every board (./inputLayer.ts): the first
 * screen paints without it.
 */
import { useControlInput } from '../hooks/useControlInput'
import { ControlOverlay } from './ControlOverlay'
import { DotCanvasBody, type DotCanvasProps } from './DotCanvas'
import { provideInteractive } from './inputLayer'

export function InteractiveCanvas(props: DotCanvasProps) {
  const { controls, grid, data, onInput, onEngage } = props
  const raw = data ?? {}
  // the hook tells `onEngage` when a hold grabs the card and when it lets go, from the events that do it
  const input = useControlInput(controls, grid, raw, onInput, onEngage)
  // the root shows exactly the grid, so pointer coordinates map straight to cells (and it holds pointer capture)
  return (
    <div className="dot-a11y-root" {...input.handlers}>
      <DotCanvasBody {...props} input={input} />
      <ControlOverlay controls={controls!} grid={grid} data={raw} input={input} />
    </div>
  )
}
provideInteractive(InteractiveCanvas)

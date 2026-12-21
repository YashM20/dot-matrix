/**
 * The card input layer (src/components/inputLayer.ts): the modules only a card with controls runs. vite.config.ts puts
 * them in one chunk (`input-layer`), and size.ts fails if one of them shows up in first load.
 *
 * Left to itself the bundler split them into five chunks, one per set of importers: boards import `pick`, the X-ray's
 * describe imports `controlValueText`, the hand tracker imports `HAND_POINTER_ID`. Every board waits for this chunk
 * anyway, so those importers lose nothing by loading it whole.
 */
export const INPUT_LAYER_MODULES = [
  'src/components/InteractiveCanvas.tsx',
  'src/components/ControlOverlay.tsx',
  'src/hooks/useControlInput.ts',
  'src/hooks/latencyProbe.ts',
  'src/engine/interaction/controls.ts',
  'src/engine/controlText.ts',
  'src/vision/pointerId.ts',
] as const

/** Chunk group test: a module id (absolute, either slash) that is one of `INPUT_LAYER_MODULES`. */
export const isInputLayer = (id: string) => {
  const path = id.replace(/\\/g, '/')
  return INPUT_LAYER_MODULES.some(m => path.endsWith(`/${m}`))
}

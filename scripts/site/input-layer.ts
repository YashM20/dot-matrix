/**
 * The card input layer (src/components/inputLayer.ts): the modules only a card with controls runs. size.ts fails if one
 * of them shows up in first load, or if they ship in more than two chunks.
 *
 * The bundler splits modules by who imports them, and these have two sets of importers: the layer itself
 * (`InteractiveCanvas` and what only it imports), and the control math in `engine/interaction/controls.ts`, which boards,
 * the editor, describe() and the hand tracker import too. So `controls.ts` is the one door to `controlValueText` and
 * `HAND_POINTER_ID`, and those land in its chunk. A chunk group in vite.config.ts made one chunk, but it also stopped
 * rolldown merging the shared first-load chunks: first load went from 10 files to 20 and grew 3.4 kB.
 */
export const INPUT_LAYER_MODULES = [
  'src/components/InteractiveCanvas.tsx',
  'src/components/ControlOverlay.tsx',
  'src/hooks/useControlInput.ts',
  'src/hooks/latencyProbe.ts',
  'src/engine/interaction/controls.ts',
  'src/engine/controlText.ts',
] as const

/** At most this many chunks hold the layer: its own and the control math's. */
export const INPUT_LAYER_CHUNKS = 2

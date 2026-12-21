/**
 * Dot Studio document model (P6-D), React-free so `scripts/studio.ts` can test it in Node.
 *
 * A card = grid + style + layers + data defaults + controls + bindings + states/machine + transitions.
 * Every layer becomes an ordinary engine `Layer` (field + tone, on a lattice or sites) and the whole
 * card is sampled through Field → Grid Sampler → Renderer like any preset. The document is plain JSON:
 * it saves to localStorage / a file as is, and `adapter.ts` maps it to spec v0 now and spec v1 later.
 *
 * The parts: doc-model.ts (the card's shape), doc-make.ts (new layers and cards, imports from presets and programs),
 * doc-compile.ts (card → engine layers), doc-io.ts (checks, JSON, storage) and doc-history.ts (undo). Import from here.
 */
export * from './doc-model'
export { newId, irLayer, textLayer, paintLayer, PAINT_LIVE, paintCells, sitesLayer, DEFAULT_TRANSITIONS, newCard, normalizeZ, stackOrder, importPreset, importDots } from './doc-make'
export * from './doc-compile'
export * from './doc-io'
export * from './doc-history'

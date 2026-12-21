/**
 * MAKE editor document (docs/EDITOR-PLAN.md §3), React-free so `scripts/editor.ts` tests it in Node.
 *
 * A document is an infinite canvas of frames. Every frame is one Dot Studio card (`../studio/doc.ts`:
 * grid + style + layers + data + states + transitions) placed at world x/y (CSS px at 100 %), plus the
 * theme it is drawn in. Frames are drawn through Field → Grid Sampler → Renderer like any preset; the
 * editor adds no rendering path of its own. Plain JSON, saved to localStorage and files.
 *
 * The parts: doc-model.ts (the shape, accessors, group tidy), doc-edit.ts (construction and pure edits),
 * doc-many.ts (groups, locks, edits of many, stack order), doc-paint.ts, doc-hit.ts (hit tests, bounds) and
 * doc-io.ts (share links, validation, JSON, storage). Import from here.
 */
export * from './doc-model'
export * from './doc-edit'
export * from './doc-many'
export * from './doc-paint'
export * from './doc-hit'
export * from './doc-io'

/**
 * What the sampling worker's build sees instead of `./frames.ts` (vite.config.ts `mainThreadOnly`): the frames cards
 * run pristine frames in the worker while untouched and stay on the main thread once `localState()` flips (#781).
 */
export { framesBoard } from './frames'

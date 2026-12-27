/**
 * Board · WORKSHOP: five materials that grow, break, fold and flow, on the shared material shell (`materials-shared.ts`:
 * the card tile, `matLight`, lazy bakes). The frost window (`workshop-frost.ts`), the frost fern on ice
 * (`workshop-ice.ts`), the kintsugi plate (`workshop-kintsugi.ts`), the paper fold (`workshop-fold.ts`) and the
 * ferrofluid (`workshop-ferro.ts`, #916: its magnet is main-thread state, its loop drawn in the worker). The ice and
 * the kintsugi plate keep their tap worlds on the main thread: the sampling worker's build resolves them to stubs
 * (vite.config.ts `mainThreadOnly`).
 *
 * The owner kept the first four of fifteen on Nov 16 (#221); the other eleven are in `removedCards` (removed.ts). The
 * ferrofluid joined in 0.31. Rules (M §1): material from relief and one light, never hue; one red, on a live part
 * only (the freezing cells, the grains sticking now, the seam filling, the moving crease, the field meter while the
 * magnet is on).
 */
import { lightSource } from '../../site/light'
import { matFrost, frostHooks } from './workshop-frost'
import { matIce, iceHooks } from './workshop-ice'
import { matKintsugi, kintsugiHooks } from './workshop-kintsugi'
import { matFold, foldHooks } from './workshop-fold'
import { matFerro, ferroHooks } from './workshop-ferro'

/** Frost, ice, kintsugi, the paper fold and the ferrofluid. */
export const workshopBoard = [matFrost, matIce, matKintsugi, matFold, matFerro]
/** Live data for the board: the light / tilt hub (F0), subscribed while the board is open. */
export const workshopSources = [lightSource]
/** The board's internals, for the checks (`scripts/materials.ts`). */
export const workshopHooks = { ...frostHooks, ...iceHooks, ...kintsugiHooks, ...foldHooks, ...ferroHooks }

/**
 * The GPU tag on a field, and the one check first load needs (#539): does a card carry GPU passes? The passes
 * themselves (./passes.ts) load with the WebGL renderer (./dotgl.ts), which DotCanvas fetches only for such a card.
 */
import type { IREnv } from '../../ir'
import type { Field, Layer } from '../../types'

export interface GPUTag {
  /** Fine dots per lattice cell along each axis (1 = the CPU sampler's own lattice). */
  density: number
  /** IR: GLSL ES 3.0 source of `float field(vec2 uv, float t, vec3 pointer, float data_…)` and its data keys. */
  ir?: { glsl: string; data: string[]; env: IREnv }
  /**
   * The fine dots' largest radius (card px, like `DotStyle.sizeMax`) in place of the style's: a dense pass whose dots
   * may grow until they touch, so a full value reads as solid white (#932). The CPU's card-pitch dots keep the style's.
   */
  sizeMax?: number
}
export type GPUField = Field & { gpu?: GPUTag }
export const gpuTag = (f: Field): GPUTag | undefined => (f as GPUField).gpu
/** True when any layer is tagged for the GPU (the renderer picks WebGL2 for such cards when it can). */
export const hasGPULayers = (layers: Layer[]) => layers.some(l => !!gpuTag(l.field))

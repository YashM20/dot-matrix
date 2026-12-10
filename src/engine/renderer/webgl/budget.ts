/**
 * How long a GPU card may hold the main thread (#626). Copying the shared WebGL2 canvas into a card's 2D canvas waits for
 * the GPU, so a slow GPU (a software rasterizer such as SwiftShader, about 7 s a frame for gpu-plasma's 507k dots on a CI
 * runner) blocks the page for the whole frame. Before the first big frame the renderer times two small draws, predicts
 * the full frame from them, and when the prediction is over the budget the card draws on the CPU at its own pitch
 * instead (the same picture as without WebGL2). Frames under the budget that still run long are spaced out so they take
 * at most `GPU_SHARE` of the main thread.
 */

/** A GPU frame predicted to take longer than this (ms, main thread) is not drawn: the card falls back to the CPU sampler. */
export const GPU_FRAME_MS = 250
/** Pass instances the timing draw caps each pass at; frames with no more instances than this skip the timing. */
export const PROBE_INSTANCES = 16384
/** The share of the main thread a live GPU card may spend drawing. */
export const GPU_SHARE = 1 / 3

/** A context's measured frame cost: fixed ms per frame (value passes, sync) plus ms per pass instance. */
export interface GPUCost { base: number; per: number }

/**
 * The cost from two timed draws of the same frame: `base` ms with no pass instances, `probe` ms with `n` instances.
 * Null when a timing is unusable (a draw failed), so the caller measures again on a later frame.
 */
export function gpuCost(base: number, probe: number, n: number): GPUCost | null {
  if (!Number.isFinite(base) || !Number.isFinite(probe) || !(n > 0)) return null
  return { base: Math.max(0, base), per: Math.max(0, probe - base) / n }
}

/** Predicted main-thread ms of a frame drawing `instances` pass dots. */
export const predictMs = (cost: GPUCost, instances: number) => cost.base + cost.per * Math.max(0, instances)

/** True when a frame of `instances` pass dots would run past `budget` ms. */
export const overBudget = (cost: GPUCost, instances: number, budget = GPU_FRAME_MS) => predictMs(cost, instances) > budget

/**
 * A software rasterizer, from the context's renderer string (#643). It is never fast enough for a big frame (SwiftShader
 * runs about 14 µs a pass dot, so a frame past PROBE_INSTANCES is already near the budget), and timing it held the main
 * thread for about 330 ms on a CI runner. Such a page skips the timing draws and draws its big GPU frames on the CPU.
 */
export const softwareGL = (renderer: string) => /swiftshader|llvmpipe|softpipe|software|basic render driver/i.test(renderer)

/** When the next live GPU frame may start, after one that started at `start` and took `ms`. */
export const nextFrameAt = (start: number, ms: number) => start + Math.max(0, ms) / GPU_SHARE

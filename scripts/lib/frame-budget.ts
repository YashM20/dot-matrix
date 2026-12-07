/**
 * The live-card frame budget (docs/MASTER-PLAN.md §6, #522): what one animated CPU card may spend per frame on layers
 * plus sample, and how a frame is timed. `pnpm bench` reports against it; `scripts/frame-gate.ts` fails CI on it.
 *
 * A frame is timed the way the bench times it (#340): the card mounts at t = 0, runs `warmS` seconds of frames at its
 * own fps, then the median of `frameS` seconds of frames. Every third timed frame also times the reference loop
 * (`spin`, scripts/lib/load.ts), so the gate can tell a slow runner from a slow engine.
 */
import { sampleLayers, sampleLayersInto } from '../../src/engine/sampler/gridSampler'
import { forgetFrames } from '../../src/engine/sampler/repeat'
import { hasGPULayers, splitGPULayers } from '../../src/engine/renderer/webgl/passes'
import { withChrome, type WidgetPreset } from '../../src/widgets'
import { SPIN_MS, spinMs } from './load'
import { median, theme } from './stats'

/** Each animated CPU card, per frame (layers + sample), in ms on the budget machine. */
export const LIVE_MS = 4
/**
 * The written exceptions to the 4 ms live-card budget: showcase cards that may take up to 8 ms a frame. Speeding them up
 * needs pixel-changing work, left for a later per-card pass. No card is added without the owner.
 */
export const LIVE_EXCEPTIONS: Readonly<Record<string, number>> = { 'sq-ammann': 8, 'lv-corridor': 8, 'sc-posts': 8 }
export const liveBudget = (id: string) => LIVE_EXCEPTIONS[id] ?? LIVE_MS
/**
 * How far past its budget a card must read before the gate fails it. Under the budget is a pass, between the budget and
 * budget × GATE_MARGIN is a warning, past that is a failure. The margin covers the spread of one card's read between
 * runners: a card that sits near its budget warns for a while before it can fail a PR it didn't change.
 */
export const GATE_MARGIN = 1.25
/**
 * Cards over the budget on main when the gate landed (#522): over the budget they print as known instead of warning, and
 * fail only past their own `ceiling`, their highest read on the gate's runs × GATE_MARGIN, so a warn-only card can't
 * get slower unseen. Each names its issue. Delete a card here once the gate reads it under budget; the gate lists the
 * ones that pass now.
 */
export const WARN_ONLY: Readonly<Record<string, { issue: string; ceiling: number }>> = {
  // SCENES: highest reads 5.24 and 4.25 reference ms (main's bench: 4.96 and 3.94 ms)
  'sc-chain': { issue: 'over the 4 ms budget on main, #536', ceiling: 6.55 },
  'sc-twist': { issue: 'over the 4 ms budget on main, #536', ceiling: 5.31 },
  // SQUARES' hat: highest read 4.52 reference ms (main's bench: 4.01 ms)
  'sq-hat': { issue: 'over the 4 ms budget on main, #536', ceiling: 5.65 },
}
/** The read past which a card fails: its warn-only ceiling, or its budget × GATE_MARGIN. */
export const failLine = (id: string) => WARN_ONLY[id]?.ceiling ?? liveBudget(id) * GATE_MARGIN

/** A GPU card: every animated layer GPU-tagged (WebGL2 draws it) and its CPU rest static. It leaves the CPU budgets. */
export function isGpuCard(p: WidgetPreset): boolean {
  if (!p.animated) return false
  const lf = withChrome(p), data = { ...p.defaults }
  if (!hasGPULayers(lf({ t: 0, data }))) return false
  const cpuKey = (t: number) => { const { cpu } = splitGPULayers(lf({ t, data }), p.grid, p.style, p.grid.pitch ?? theme.gridPx); return JSON.stringify(sampleLayers(cpu, p.grid, p.style, theme)) }
  return cpuKey(1 / 12) === cpuKey(1.3)
}

export interface CardFrame { id: string; fps: number; frames: number; ms: number; speed: number }
/** One card's frame time: mount at 0, `warmS` of frames at its fps, then the median of `frameS` of frames (header). */
export function timeCardFrame(p: WidgetPreset, warmS = 6, frameS = 12): CardFrame {
  const lf = withChrome(p), data = { ...p.defaults }, fps = p.fps ?? 12
  // a live frame, as DotCanvas sends it (with the card's grid): a call without one only draws (#565)
  const frame = (t: number) => { sampleLayersInto(lf({ t, data, grid: p.grid }), p.grid, p.style, theme) }
  forgetFrames()
  frame(0)
  const warm = Math.round(warmS * fps), n = Math.max(1, Math.round(frameS * fps)), ms: number[] = [], ref: number[] = []
  for (let i = 1; i <= warm; i++) frame(i / fps)
  for (let i = 0; i < n; i++) {
    if (i % 3 === 0) ref.push(spinMs())
    const a = performance.now(); frame((warm + i + 1) / fps); ms.push(performance.now() - a)
  }
  return { id: p.id, fps, frames: n, ms: median(ms), speed: median(ref) / SPIN_MS }
}

/**
 * PHYSICS · what the board's cards share: the tile, tilt and touch wiring, this frame's input mapped into a world,
 * moving dots as site layers, the footer hint and the blend that heals a world back onto its loop. Only the physics
 * board's own modules import it (the worker build stubs the board, `./physics-worker-stub.ts`).
 */
import { framePointers, worldTime, type FrameInput, type World } from '../../engine/physics'
import type { Control } from '../../engine/context'
import type { Layer, Tone } from '../../engine/types'
import { TILE, layoutFor, tileStyle, type WidgetContext } from '../types'
import { caption } from '../captions'
import { warmSim, warmSlices, type WarmRunner } from '../warm'

export const T = layoutFor(TILE)
export const tile = { group: 'composite', chrome: 'dots', grid: TILE, style: tileStyle, animated: true } as const
export type Pt = [number, number]
export type Map2 = (x: number, y: number) => Pt
const ident: Map2 = (x, y) => [x, y]
export const clamp = (x: number, lo: number, hi: number) => (x < lo ? lo : x > hi ? hi : x)
/**
 * A world card's warm-up before its first draw (`WidgetPreset.prepare`, #794): the pristine run, in slices of about 4 ms,
 * to the time that draw will ask for: the shared clock's (`at`, chased while it moves) on a live card, the loop start for
 * a still. The first frame read up to 4 s of steps in one task: FLAG's cloth took 176 ms at 4x CPU in ALL's search,
 * where a key waited on it, and a card mounted with the clock at 5 s still stepped 150 more in its first live frame.
 * The steps are the ones `worldAt` would take, so the frame is the same. Back on a board it left, a live card goes on
 * from where it was (`worldTime`, #794), so there is nothing to chase.
 */
export const prepareWorld = (w: World) => (_data: Record<string, number>, reduced: boolean, at?: () => number): WarmRunner | undefined => {
  const sim = warmSim(w.sim, 1, at && !reduced ? () => worldTime(w, at()) : at)
  return sim && warmSlices(sim.step, 4)
}
/** Tilt from the light hub: gravity's direction on the screen, the fixture (0, 1) = the worlds' default gravity. */
export const TILT = { gx: 0, gy: 1 }

// The sampling worker would run its own (pristine) copy of a world and snap back when the pointer leaves.
const IN_WORKER = typeof (globalThis as { WorkerGlobalScope?: unknown }).WorkerGlobalScope !== 'undefined'
export const mainThread = () => { if (IN_WORKER) throw new Error('physics cards keep their live state on the main thread') }
/**
 * The whole card below the label is one press target: pointers reach the card, Enter / Space kick it. On touch
 * it is a drag surface (a horizontal drag or a hold grabs it; a vertical swipe scrolls the page).
 */
export const touch = (key: string, label: string): Control[] => [{ key, kind: 'button', gesture: 'surface', box: [0, 10, 144, 134], label }]
/** This frame's input: pointers mapped into world units, tilt from data, a keyboard press as a kick. */
export function frameOf(ctx: WidgetContext, key: string, map: Map2 = ident): FrameInput {
  const busy = ctx.pointers?.some(p => !p.up && (p.down || p.inside)) ?? false
  return { pointers: framePointers(ctx.pointers, map), gx: ctx.data.gx, gy: ctx.data.gy, kick: (ctx.data[key] ?? 0) >= .5 && !busy }
}

export interface Site { x: number; y: number; size: number; tone: Tone; value?: number }
/** Moving dots as site layers, grouped by tone, snapped size and value (a handful of layers per frame). */
export function siteLayers(sites: Site[], step = .2): Layer[] {
  const groups = new Map<string, { pts: Pt[]; size: number; value: number; tone: Tone }>()
  for (const s of sites) {
    const size = Math.max(step, Math.round(s.size / step) * step), value = s.value ?? 1, key = `${s.tone}|${size}|${value}`
    let g = groups.get(key)
    if (!g) groups.set(key, (g = { pts: [], size, value, tone: s.tone }))
    g.pts.push([s.x, s.y])
  }
  return [...groups.values()].map(g => ({ field: () => g.value, sites: g.pts, size: +g.size.toFixed(3), tone: g.tone }))
}
/** Footer hint (#235): one verb bottom right in `mid` (the components board's footer stat) until a hand is on the card. */
export const HINT_ROW = 136, BODY_BOTTOM = 132
export const hint = (w: World, s: Float32Array, word: string): Layer[] => (s === w.live ? [] : [caption(word, TILE.cols - 1, HINT_ROW)])
/** Floats [0, n) blend; the discrete tail (grab indices) is left alone. */
export const blendHead = (n: number) => (a: Float32Array, b: Float32Array, k: number) => { for (let i = 0; i < n; i++) a[i] += (b[i] - a[i]) * k }

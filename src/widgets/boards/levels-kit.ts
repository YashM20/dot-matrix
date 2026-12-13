/**
 * LEVELS · what the scene cards share: the value lift, the scene style, dot sites that carry their own value, and the
 * HUD's level name and score (top left and top right, in the scene). `levels.ts` and the play cards draw with these.
 */
import type { Field } from '../../engine/types'
import { TILE, layer, layoutFor, tileStyle, type LatticeField } from '../types'

const T = layoutFor(TILE)
const N = TILE.cols - 1
type V3 = [number, number, number]

/**
 * Scene value → dot value. A scene dot's size *and* opacity follow its value, so mid greys read far
 * darker than their number; lift the mids and keep the voids (seams, mortar) void.
 */
export const lift = (v: number) => (v < .1 ? v * .4 : v ** .6)
/** Procedural scenes: continuous dot size is the luminance (the level-03 precedent, MASTER-PLAN §11.2). */
export const sceneStyle = { ...tileStyle, sizeMin: 0, sizeMax: 1, quantizeSteps: 0 }
export const scene = { group: 'scatter', chrome: 'dots', bleed: true, label: '', grid: TILE, style: sceneStyle } as const

const keyOf = (x: number, y: number) => Math.round(x * 100) * 1e5 + Math.round(y * 100)
/** Dot sites that each carry their own value (stars, flames, motes): `[x, y, value]` in card cells. */
export const valued = (pts: V3[], size: number): LatticeField => {
  const m = new Map<number, number>()
  for (const [x, y, v] of pts) { const k = keyOf(x, y); if (!((m.get(k) ?? -1) >= v)) m.set(k, v) }
  const field: Field = (u, v) => {
    const x = u * N, y = v * N, hit = m.get(keyOf(x, y))
    if (hit !== undefined) return hit
    // off-site reads (thumbnails): the brightest site within a cell
    let best = 0
    for (const [sx, sy, sv] of pts) if (Math.abs(sx - x) <= 1 && Math.abs(sy - y) <= 1 && sv > best) best = sv
    return best
  }
  return { field, sites: pts.map(([x, y]) => [x, y] as [number, number]), size }
}

// ── shared chrome: level name top-left, the running score top-right (both 1-tier, in-scene) ────
const LABEL = .92
export const title = (s: string) => layer(T.big(s, 5, 5, { lattice: LABEL }), 'idle')
export const score = (s: string) => layer(T.big(s, 139, 5, { lattice: LABEL, align: 'right' }), 'idle')

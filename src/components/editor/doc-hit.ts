/** Hit tests and bounds in the MAKE editor document (doc.ts): one layer sampled alone through the engine, the layer and frame under a point. */
import { sampleLayers } from '../../engine/sampler/gridSampler'
import type { DotInstance, GridConfig } from '../../engine/types'
import { boundParams } from '../studio/params'
import { compileCard, type StudioCard, type StudioLayer } from '../studio/doc'
import { type EditorFrame, type EditorDoc, pitchOf, frameSize, themeOf, topDown } from './doc-model'

// ── hit testing + bounds (one layer sampled alone, memoised per layer + card geometry) ─────────
/** The time and data a frame drew at (`drawn.ts`): a layer whose parameters a binding drives is found where it drew. */
export interface DrawnAt { t: number; data: Record<string, number> }
const soloMemo = new WeakMap<StudioLayer, { grid: GridConfig; style: StudioCard['style']; theme: string; data: StudioCard['data']; key: string; dots: DotInstance[] }>()
/**
 * The dots one layer draws on its own, in frame px: at t = 0 with the card's data, or, for a layer with a bound
 * parameter (E4), at `at` (memoised by the values its bound parameters read there).
 */
export function layerDots(f: EditorFrame, l: StudioLayer, at?: DrawnAt): DotInstance[] {
  const c = f.card, bound = at ? boundParams(c, l) : []
  const live = bound.length > 0, key = live ? bound.map(([, k]) => at!.data[k]).join() : ''
  const m = soloMemo.get(l)
  if (m && m.grid === c.grid && m.style === c.style && m.theme === f.theme && m.data === c.data && m.key === key) return m.dots
  const solo = { ...c, layers: [{ ...l, visible: true, blend: 'normal' as const }] }
  let dots: DotInstance[] = []
  try { dots = sampleLayers(compileCard(solo).layers(live ? { t: at!.t, data: { ...at!.data } } : { t: 0, data: { ...c.data } }), { ...c.grid, pitch: pitchOf(c) }, c.style, themeOf(f)) } catch { /* a broken layer has no dots */ }
  soloMemo.set(l, { grid: c.grid, style: c.style, theme: f.theme, data: c.data, key, dots })
  return dots
}
export const lit = (d: DotInstance) => d.r > .2 && d.opacity > .06
/** Bounding box of a layer's lit dots in frame px (where it drew, given `at`), or undefined when it draws nothing. */
export function layerBounds(f: EditorFrame, l: StudioLayer, at?: DrawnAt): [number, number, number, number] | undefined {
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity
  for (const d of layerDots(f, l, at)) if (lit(d)) { x0 = Math.min(x0, d.x - d.r); y0 = Math.min(y0, d.y - d.r); x1 = Math.max(x1, d.x + d.r); y1 = Math.max(y1, d.y + d.r) }
  return x0 <= x1 ? [x0, y0, x1, y1] : undefined
}
/** The topmost visible, unlocked layer with a lit dot under frame px `x`, `y` (within half a lattice cell); `at`: where the frame drew. */
export function hitLayer(f: EditorFrame, x: number, y: number, at?: DrawnAt): StudioLayer | undefined {
  const pitch = pitchOf(f.card)
  for (const l of topDown(f.card)) {
    if (!l.visible || f.locks?.includes(l.id)) continue
    const reach = Math.max(pitch * ('lattice' in l ? l.lattice : 1) * .75, pitch)
    if (layerDots(f, l, at).some(d => lit(d) && Math.abs(d.x - x) <= Math.max(reach, d.r) && Math.abs(d.y - y) <= Math.max(reach, d.r))) return l
  }
  return undefined
}
/** The topmost visible frame containing world point `x`, `y` (`skipLocked`: locked frames let the point through). */
export function hitFrame(d: EditorDoc, x: number, y: number, skipLocked = false): EditorFrame | undefined {
  for (let i = d.frames.length - 1; i >= 0; i--) {
    const f = d.frames[i], { w, h } = frameSize(f)
    if (!f.hidden && !(skipLocked && f.locked) && x >= f.x && y >= f.y && x <= f.x + w && y <= f.y + h) return f
  }
  return undefined
}
/** World bounds of frames (all visible ones when `ids` is empty). */
export function boundsOf(d: EditorDoc, ids: string[] = []): [number, number, number, number] | undefined {
  const fs = d.frames.filter(f => !f.hidden && (!ids.length || ids.includes(f.id)))
  if (!fs.length) return undefined
  return [Math.min(...fs.map(f => f.x)), Math.min(...fs.map(f => f.y)), Math.max(...fs.map(f => f.x + frameSize(f).w)), Math.max(...fs.map(f => f.y + frameSize(f).h))]
}

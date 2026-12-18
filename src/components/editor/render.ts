/**
 * Drawing for the editor canvas. Each frame is its card sampled through the engine (compiled layers →
 * `sampleLayers` via the Studio playback → `renderCanvas`), on the Canvas renderer: frames are TILE-size
 * (> 2,000 dots) and many animate (DESIGN.md renderer rule). The pasteboard behind the frames is a dot
 * field too: a faint constant field on a screen-space grid, with the hover glow under the pointer
 * (`{interaction.hoverGlowRadius}` 6 cells, `value`/`mid`, never the accent). The one accent on it is the snap cue
 * (E6): for a moment after a drag snaps to a guide, the pasteboard's dots along that guide light up and fade.
 */
import { createDotBuffer } from '../../engine/buffer/dotBuffer'
import { renderCanvasBuffer } from '../../engine/renderer/canvasBuffer'
import { sampleLayers, sampleLayersInto } from '../../engine/sampler/gridSampler'
import { dot480 } from '../../engine/theme/tokens'
import type { DotInstance, DotStyle, Field, Layer } from '../../engine/types'
import { userPrograms, userRemote } from '../dwitter/program'
import { compileCard, type CompiledCard, type ProgramCache, type StudioCard } from '../studio/doc'
import { bindingsAt, firingFrame, sampleCard, stateData, timelineFrame, type FrameInput } from '../studio/playback'
import { firingOf } from './machine'
import { boundToTime } from './bindings'
import { pitchOf, themeOf, type EditorFrame } from './doc'
import { paintFrame } from '../../workers/editorFrames'

const good: ProgramCache = new Map()
const memo = new WeakMap<StudioCard, CompiledCard>(), liveMemo = new WeakMap<StudioCard, CompiledCard>()
/**
 * One compile per card version; IR programs memoised, last good program kept per layer, all under the user-program guard.
 * This one samples on the main thread, for the callers that need a frame at once (export, device preview, thumbnails).
 */
export function compiledOf(card: StudioCard): CompiledCard {
  let c = memo.get(card)
  if (!c) memo.set(card, (c = compileCard(card, good, { guard: userPrograms })))
  return c
}
/** The canvas's compile: its programs sample in the IR sandbox worker while it runs (`drawFrame`). */
function liveOf(card: StudioCard): CompiledCard {
  let c = liveMemo.get(card)
  if (!c) liveMemo.set(card, (c = compileCard(card, good, { guard: userPrograms, remote: userRemote })))
  return c
}
/** The frame changes with time: ANIMATED, a layer reads `t`, or an LFO or a clock drives a binding (E4, bindings.ts). */
export const isAnimated = (card: StudioCard) => card.animated || compiledOf(card).usesT || boundToTime(card)

export interface FrameDraw {
  /** Timeline preview at t (ANIMATE tab), else live at `t` in the previewed state. */
  timeline?: boolean
  t: number
  state?: string
  pointer?: { x: number; y: number; down: boolean }
  /** Wall clock, ms, for clock bindings (`Date.now()` when missing); the sample worker gets the same one. */
  now?: number
}
/** A frame's dots, sampled at once on the main thread; `live`: with the canvas's compile (between `userRemote.begin` / `flush`). */
export function frameDots(f: EditorFrame, o: FrameDraw, live = false): DotInstance[] {
  const card = f.card, inp: FrameInput = { card, compiled: live ? liveOf(card) : compiledOf(card), theme: themeOf(f), pointer: o.pointer, bound: bindingsAt(card, o.t, o.now ?? Date.now(), o.pointer) }
  if (o.timeline) return timelineFrame(inp, o.t)
  // prototype mode (E4): a frame between two states draws the edge's mask; only on the canvas, never in an export
  const firing = live ? firingOf(f.id) : undefined
  if (firing) return firingFrame(inp, o.t, firing, performance.now()).dots
  return sampleCard(inp, o.t, stateData(card, o.state ?? card.states[0]?.name ?? ''))
}
// ── the IR sandbox: a frame's programs sample in a worker, so their values land a moment after the frame asks ──
/** Per editor frame: the last draw whose program values came back from the worker (a frame drawn at it is complete). */
const landed = new Map<string, { card: StudioCard; o: FrameDraw }>()
const painted = new WeakSet<HTMLCanvasElement>()
let onLanded: (id: string) => void = () => {}
/** `fn(frame id)` runs when a frame waits on program values that just landed: the canvas should draw it again. */
export function whenLanded(fn: (id: string) => void) { onLanded = fn }

/** A frame's dots, with its programs' values from the worker; `pending`: some were missing (asked for, they read 0). */
function sampleFrame(f: EditorFrame, o: FrameDraw, wake?: { on: boolean }) {
  let dots: DotInstance[] = [], error: string | undefined
  userRemote.begin()
  try { dots = frameDots(f, o, true) } catch (e) { error = String((e as Error)?.message ?? e) } // a broken frame draws empty
  // a stand-in frame (no `wake`) only asks whether it is complete
  const card = f.card, pending = !userRemote.flush(() => { landed.set(f.id, { card, o }); if (wake?.on) onLanded(f.id) }, !!wake)
  return { dots, error, pending }
}

/**
 * Draw a frame into `canvas` at `k` canvas px per world px. Returns the frame time in ms, why it drew empty if it broke,
 * and `pending` while its program values are on their way from the worker: the canvas then keeps the last complete
 * frame (an animation shows the newest frame whose values landed, one tick behind) and `whenLanded` asks for a redraw
 * once they land. `soon`: the caller draws this frame again shortly anyway (a running animation), so no redraw is asked
 * for while an older complete frame stands in.
 */
export function drawFrame(canvas: HTMLCanvasElement, f: EditorFrame, k: number, o: FrameDraw, soon = false): { ms: number; error?: string; pending?: boolean; stale?: boolean } {
  const ctx = canvas.getContext('2d')
  if (!ctx) return { ms: 0 }
  const pitch = pitchOf(f.card), W = f.card.grid.cols * pitch, H = f.card.grid.rows * pitch
  const cw = Math.max(1, Math.round(W * k)), ch = Math.max(1, Math.round(H * k)), cleared = canvas.width !== cw || canvas.height !== ch
  if (canvas.width !== cw) canvas.width = cw
  if (canvas.height !== ch) canvas.height = ch
  const a = performance.now(), wake = { on: true }
  let { dots, error, pending } = sampleFrame(f, o, wake), stale = false
  const last = pending ? landed.get(f.id) : undefined
  if (last && last.card === f.card && last.o !== o) {
    const r = sampleFrame(f, last.o)
    // the newest complete frame stands in (`stale`: not this one); a still frame (a scrub or pointer that stopped) draws
    // again when this one lands
    if (!r.pending) { ({ dots, error } = r); pending = false; stale = true; wake.on = !soon }
  }
  userPrograms.settle() // the frame is done: its programs that kept to the budget count as drawn
  // nothing complete to show: keep the canvas, unless it is blank (first draw, resized), then draw what there is
  if (pending && painted.has(canvas) && !cleared) return { ms: performance.now() - a, pending }
  painted.add(canvas)
  paintFrame(ctx, f.card, dots, themeOf(f), cw, ch) // the sample worker draws its editor frames with the same call (#19)
  return { ms: performance.now() - a, ...(error !== undefined && { error }), ...(pending && { pending }), ...(stale && { stale }) }
}
/** Canvas resolution for a zoom: power-of-two steps of zoom × devicePixelRatio, capped by a 4096 px edge. */
export function resolutionFor(z: number, dpr: number, w: number, h: number): number {
  const k = Math.pow(2, Math.round(Math.log2(Math.max(.25, z * dpr))))
  return Math.min(k, 4, 4096 / Math.max(w, h))
}

// ── pasteboard ─────────────────────────────────────────────────────────────
const PASTE_STYLE: DotStyle = { shape: 'circle', sizeMin: 0, sizeMax: 1.2, cornerRoundness: 0, opacityMode: 'fromValue', quantizeSteps: 4 }
/** World pitch of the pasteboard dots for a zoom: 16 px, doubled or halved so screen spacing stays 11–32 px. */
export function pastePitch(z: number): number {
  let p = 16
  while (p * z < 11) p *= 2
  while (p * z > 32 && p > 2) p /= 2
  return p
}
/** The snap cue (E6): guides a drag just snapped to, in viewport px, and how lit they are (1 → 0 as it fades). */
export interface PasteCue { guides: { axis: 'x' | 'y'; at: number; from: number; to: number }[]; k: number }
/** Build pasteboard layers over a `(cols × rows)` cell grid whose cell `(0, 0)` sits at `(sx + .5s, sy + .5s)`. */
function pasteLayers(cols: number, rows: number, s: number, sx: number, sy: number, glow?: { x: number; y: number }, cue?: PasteCue, accent?: string) {
  const cxM = cols - 1, ryM = rows - 1
  const cued = cue && cue.k > 0 && cue.guides.length ? cue.guides : undefined
  const onCue = (x: number, y: number) => {
    if (!cued) return false
    for (let i = 0; i < cued.length; i++) {
      const g = cued[i], a = g.axis === 'x' ? x : y, b = g.axis === 'x' ? y : x
      if (Math.abs(a - g.at) <= s && b >= g.from - 2 * s && b <= g.to + 2 * s) return true
    }
    return false
  }
  // a cued dot is the cue's alone (the sampler keeps the strongest layer: a fading cue must not lose to the base)
  const base: Field = cued ? (u, v) => (onCue(sx + (u * cxM + .5) * s, sy + (v * ryM + .5) * s) ? 0 : .8) : () => .8
  const layers: Layer[] = [{ field: base, tone: 'faint' }]
  let pc0 = cols, pr0 = rows, pc1 = -1, pr1 = -1
  if (glow) {
    const R = 6 * s, R2 = R * R, gx = glow.x, gy = glow.y
    const c0 = Math.max(0, Math.floor((gx - R - sx) / s - .5)), c1 = Math.min(cxM, Math.ceil((gx + R - sx) / s - .5))
    const r0 = Math.max(0, Math.floor((gy - R - sy) / s - .5)), r1 = Math.min(ryM, Math.ceil((gy + R - sy) / s - .5))
    const f: Field = (u, v) => {
      const x = sx + (u * cxM + .5) * s, y = sy + (v * ryM + .5) * s, dx = x - gx, dy = y - gy, d2 = dx * dx + dy * dy
      if (d2 >= R2 || onCue(x, y)) return 0
      return .5 + .5 * (1 - Math.sqrt(d2) / R)
    }
    f.bounds = [c0, r0, c1, r1]
    layers.push({ field: f, tone: 'mid' })
    if (c0 <= c1 && r0 <= r1) { pc0 = c0; pr0 = r0; pc1 = c1; pr1 = r1 }
  }
  if (cued) {
    let cc0 = cols, cr0 = rows, cc1 = -1, cr1 = -1
    for (let i = 0; i < cued.length; i++) {
      const g = cued[i]
      const x0 = g.axis === 'x' ? g.at - s : g.from - 2 * s, x1 = g.axis === 'x' ? g.at + s : g.to + 2 * s
      const y0 = g.axis === 'y' ? g.at - s : g.from - 2 * s, y1 = g.axis === 'y' ? g.at + s : g.to + 2 * s
      const c0 = Math.max(0, Math.floor((x0 - sx) / s - .5)), c1 = Math.min(cxM, Math.ceil((x1 - sx) / s - .5))
      const r0 = Math.max(0, Math.floor((y0 - sy) / s - .5)), r1 = Math.min(ryM, Math.ceil((y1 - sy) / s - .5))
      if (c0 < cc0) cc0 = c0; if (c1 > cc1) cc1 = c1; if (r0 < cr0) cr0 = r0; if (r1 > cr1) cr1 = r1
    }
    const cf: Field = (u, v) => (onCue(sx + (u * cxM + .5) * s, sy + (v * ryM + .5) * s) ? cue!.k : 0)
    cf.bounds = [cc0, cr0, cc1, cr1]
    layers.push({ field: cf, tone: 'active' })
    if (cc0 <= cc1 && cr0 <= cr1) {
      if (cc0 < pc0) pc0 = cc0; if (cr0 < pr0) pr0 = cr0; if (cc1 > pc1) pc1 = cc1; if (cr1 > pr1) pr1 = cr1
    }
  }
  const theme = accent ? { ...dot480, dotActive: accent } : dot480
  const style: DotStyle = { ...PASTE_STYLE, sizeMax: Math.min(1.6, .9 + s / 40) }
  return { layers, theme, style, patch: pc0 <= pc1 && pr0 <= pr1 ? ([pc0, pr0, pc1, pr1] as const) : null }
}
/**
 * The pasteboard's dots for the camera `cam` over a `w`×`h` viewport (CSS px): one dot per world multiple of
 * the pitch, the glow under the pointer (`glow`, viewport px), and the snap cue: the dots along each guide
 * just snapped to, in the accent (`active`, the board's one accent; `accent` is the site theme's). Returns
 * the dots and where the sampled grid's origin sits on screen.
 */
export function pasteDots(cam: { x: number; y: number; z: number }, w: number, h: number, glow?: { x: number; y: number }, cue?: PasteCue, accent?: string) {
  const s = pastePitch(cam.z) * cam.z, cols = Math.ceil(w / s) + 2, rows = Math.ceil(h / s) + 2
  // grid cell c sits at screen ox + (c - 1) s: the sampler puts its centre at (c + .5) s, so shift by ox - 1.5 s
  const ox = ((cam.x % s) + s) % s, oy = ((cam.y % s) + s) % s, sx = ox - 1.5 * s, sy = oy - 1.5 * s
  const { layers, theme, style } = pasteLayers(cols, rows, s, sx, sy, glow, cue, accent)
  const dots = sampleLayers(layers, { cols, rows, pitch: s }, style, theme)
  return { dots, sx, sy, pitch: s }
}
const pasteBuf = createDotBuffer(256), pastePatchBuf = createDotBuffer(256)
/**
 * The pasteboard's plain dots, drawn once per zoom into one reused canvas (`paste`), so a pan or a hover blits them
 * and samples only the glow and cue patch. It is about viewport size, so MAKE frees it on close (`releasePaste`).
 */
let paste: { canvas: OffscreenCanvas | HTMLCanvasElement; s: number; dpr: number; cols: number; rows: number } | undefined
let lastPasteS = NaN, lastPasteDpr = NaN
function pasteCanvas(w: number, h: number): OffscreenCanvas | HTMLCanvasElement | null {
  const c = paste?.canvas ?? (typeof OffscreenCanvas !== 'undefined' ? new OffscreenCanvas(w, h) : typeof document !== 'undefined' ? document.createElement('canvas') : null)
  if (c) { c.width = w; c.height = h }
  return c
}
/** Frees the pasteboard's cached canvas (MAKE closed); the next draw starts over. */
export function releasePaste() {
  if (paste) { paste.canvas.width = 0; paste.canvas.height = 0 }
  paste = undefined; lastPasteS = lastPasteDpr = NaN
}
/** The pasteboard into a viewport-size canvas (CSS px × dpr): the cached plain dots blitted, then the glow and cue patch sampled on top. */
export function drawPaste(canvas: HTMLCanvasElement, cam: { x: number; y: number; z: number }, w: number, h: number, dpr: number, glow?: { x: number; y: number }, cue?: PasteCue, accent?: string) {
  const ctx = canvas.getContext('2d')
  if (!ctx) return
  const cw = Math.round(w * dpr), ch = Math.round(h * dpr)
  if (canvas.width !== cw) canvas.width = cw
  if (canvas.height !== ch) canvas.height = ch
  ctx.setTransform(1, 0, 0, 1, 0, 0)
  ctx.clearRect(0, 0, cw, ch)
  const s = pastePitch(cam.z) * cam.z, cols = Math.ceil(w / s) + 2, rows = Math.ceil(h / s) + 2
  const ox = ((cam.x % s) + s) % s, oy = ((cam.y % s) + s) % s, sx = ox - 1.5 * s, sy = oy - 1.5 * s
  // the grid's origin on a whole device pixel, so the cached dots blit 1:1 (no resampling) and every path lines up
  const bx = Math.round(sx * dpr), by = Math.round(sy * dpr), sd = s * dpr
  const { layers, theme, style, patch } = pasteLayers(cols, rows, s, sx, sy, glow, cue, accent)
  const canBlit = typeof ctx.drawImage === 'function'
  // the plain dots are cached once the zoom settles (a second frame at this pitch and dpr), not on every zoom step
  if (canBlit && !(paste && paste.s === s && paste.dpr === dpr && paste.cols >= cols && paste.rows >= rows) && lastPasteS === s && lastPasteDpr === dpr) {
    const bc = cols + 1, br = rows + 1, off = pasteCanvas(Math.ceil(bc * sd), Math.ceil(br * sd))
    const bctx = off?.getContext('2d') as CanvasRenderingContext2D | null | undefined
    if (off && bctx) {
      sampleLayersInto([{ field: () => .8, tone: 'faint' }], { cols: bc, rows: br, pitch: s }, style, dot480, pasteBuf)
      bctx.setTransform(dpr, 0, 0, dpr, 0, 0)
      renderCanvasBuffer(bctx, pasteBuf)
      paste = { canvas: off, s, dpr, cols: bc, rows: br }
    }
  }
  lastPasteS = s; lastPasteDpr = dpr
  const patchCells = patch ? (patch[2] - patch[0] + 1) * (patch[3] - patch[1] + 1) : 0
  if (canBlit && paste && paste.s === s && paste.dpr === dpr && paste.cols >= cols && paste.rows >= rows && patchCells * 2 < cols * rows) {
    ctx.imageSmoothingEnabled = false
    ctx.drawImage(paste.canvas, bx, by)
    if (patch) {
      const [pc0, pr0, pc1, pr1] = patch, pCols = pc1 - pc0 + 1, pRows = pr1 - pr0 + 1
      const px = bx + pc0 * sd, py = by + pr0 * sd, x0 = Math.round(px), y0 = Math.round(py)
      ctx.clearRect(x0, y0, Math.round(px + pCols * sd) - x0, Math.round(py + pRows * sd) - y0)
      const sub = pasteLayers(pCols, pRows, s, sx + pc0 * s, sy + pr0 * s, glow, cue, accent)
      sampleLayersInto(sub.layers, { cols: pCols, rows: pRows, pitch: s }, sub.style, sub.theme, pastePatchBuf)
      ctx.setTransform(dpr, 0, 0, dpr, px, py)
      renderCanvasBuffer(ctx, pastePatchBuf)
    }
    return
  }
  sampleLayersInto(layers, { cols, rows, pitch: s }, style, theme, pasteBuf)
  ctx.setTransform(dpr, 0, 0, dpr, bx, by)
  renderCanvasBuffer(ctx, pasteBuf)
}

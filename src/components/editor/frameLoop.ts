/**
 * The editor canvas's render loop (split from Canvas.tsx): the registry of mounted frame canvases, and `useFrameLoop`,
 * one rAF that draws every frame that changed, is animating or is being previewed, skips frames off screen, and
 * repaints the pasteboard (its glow and the snap cue).
 */
import { useEffect, useRef } from 'react'
import { frameById, frameSize, pitchOf, type EditorFrame } from './doc'
import { drawFrame, drawPaste, isAnimated, releasePaste, whenLanded, type PasteCue } from './render'
import { frameChannel, type FrameChannel } from './remote'
import { drawOnGPU, onGPU, whenGL } from './glFrames'
import { bitmapCache, blit, frameK, refreshMs, snapshot, zoomWatch } from './zoomCache'
import { selIds, type Guide } from './select'
import { firingOf } from './machine'
import { boundToPointer } from './bindings'
import { forgetDrawn, noteDrawn } from './drawn'
import { CUE_MS } from './phone'
import { setEditor, getCam, getEditor, drew, type Camera } from './store'
import { TEST_HOOKS } from '../../lib/testHooks'
import { reducedMotion } from '../../site/motion'

/** Probe hooks (scripts/editor-browser.ts): draw stats, the selected frame id and every selected id. */
/** Render stats for the browser probes. `tl`: the timeline t each frame last drew at while ANIMATE previews it, so a
 *  probe can wait for the scrubbed frame itself instead of sleeping. `asked` / `landed`: frames asked of the sample
 *  worker and frames it drew (#19). `cached`: still frames put back from a cached bitmap; `held`: frames on screen that
 *  showed another resolution than the zoom wants as this tick began (held while zooming; 0 once it settled and they redrew).
 *  `st`: in prototype mode, the state each running frame shows (E4). */
declare global { interface Window { __editor?: { frames: number; drawn: number; maxMs: number; lastMs: number; sel?: string; layer?: string; picks?: string[]; cues?: number; cueLit?: number; tl?: Record<string, number>; asked?: number; landed?: number; cached?: number; held?: number; st?: Record<string, string> } } }

// ── render registry: one entry per mounted frame canvas ──────────────────────────────────────────
/** What a frame canvas shows; `still`: it would look the same drawn again (no time, timeline, pointer or prototype transition), so cacheable. */
interface Drawn { card: EditorFrame['card']; theme: string; k: number; state?: string; tl: boolean; t: number; still: boolean }
interface Entry { canvas: HTMLCanvasElement; drawn?: Drawn; dirty: boolean; last: number; pointer?: { x: number; y: number; down: boolean }; broke?: boolean; remote: FrameChannel }
const entries = new Map<string, Entry>()
/** Still frames' finished drawings, by frame id and card version (zoomCache.ts, #19). */
const cache = bitmapCache()
/**
 * Frames (not hidden) a document needs before its frames go to the sample worker (#19). Below it the main thread draws
 * them as before: a few frames are cheap here, and the worker would start, load the studio and its boards and sample on
 * a thread of its own beside the IR sandbox's. On a 2-core machine that can push a cold program batch past its 50 ms
 * frame budget: the ir-worker probe saw plasma paused on #636 with the 4-frame seed document.
 */
export const WORKER_MIN_FRAMES = 8
/** The running loop's stats (the probes read them as `window.__editor`); worker frames count into them as they land. */
let liveStats: { asked?: number; landed?: number } = {}
export const markDirty = (id: string) => { const e = entries.get(id); if (e) e.dirty = true }
whenLanded(markDirty) // program values from the IR sandbox worker landed: draw the frame with them
whenGL(id => { cache.forget(id); markDirty(id) }) // the WebGL renderer loaded: GPU frames drawn on Canvas meanwhile draw again (glFrames.ts)
/** The pointer (in card cells) for the frame under it, if that card reads `pointer`; every other frame loses it. */
export function feedPointer(f: EditorFrame | undefined, wx: number, wy: number) {
  for (const [id, en] of entries) if (en.pointer && id !== f?.id) { en.pointer = undefined; en.dirty = true }
  const en = f && entries.get(f.id)
  // a press held in prototype mode stays held while the pointer moves (`pressPointer` lets go)
  if (f && en) { const p = pitchOf(f.card); en.pointer = { x: (wx - f.x) / p, y: (wy - f.y) / p, down: en.pointer?.down ?? false }; en.dirty = true }
}
/** In prototype mode a press holds the frame under it (pointer bindings read `pressed`, E4); its release lets go where it was. */
export function pressPointer(f: EditorFrame, down: boolean, wx?: number, wy?: number) {
  const en = entries.get(f.id)
  if (!en || !readsPointer(f)) return
  const p = pitchOf(f.card), at = wx !== undefined && wy !== undefined ? { x: (wx - f.x) / p, y: (wy - f.y) / p } : en.pointer
  if (at) { en.pointer = { x: at.x, y: at.y, down }; en.dirty = true }
}
export const readsPointer = (f: EditorFrame) => f.card.layers.some(l => (l.kind === 'ir' || l.kind === 'sites') && l.src.includes('pointer')) || boundToPointer(f.card)
/** A card that cannot compile counts as still: the draw below reports it once. */
const animates = (c: EditorFrame['card']) => { try { return isAnimated(c) } catch { return false } }

/** A frame's canvas joins the registry while it is mounted (Canvas.tsx `FrameView`); the cleanup takes it out. */
export function registerFrame(id: string, canvas: HTMLCanvasElement): () => void {
  // a worker frame on the canvas counts as drawn (autosave may write it); a refused one draws here next tick. The newest
  // one asked of a still frame is kept as its cached bitmap.
  const remote = frameChannel(canvas, bitmap => {
    liveStats.landed = (liveStats.landed ?? 0) + 1; drew(id)
    const p = entries.get(id)?.drawn
    if (!bitmap || !p?.still) return false
    cache.put(id, p, bitmap)
    return true
  }, () => markDirty(id))
  entries.set(id, { canvas, dirty: true, last: 0, remote })
  return () => { remote.dispose(); entries.delete(id); cache.forget(id); forgetDrawn(id) }
}

/** `fn()`, or `fallback` when it throws. Outside the component: the compiler can't yet lower the render loop's try/catch. */
function guarded<T>(fn: () => T, fallback: T): T {
  try { return fn() } catch { return fallback }
}
/** Draw one frame; a throw becomes its `error` (it draws empty and says so). */
function tryDraw(...args: Parameters<typeof drawFrame>): ReturnType<typeof drawFrame> {
  try { return drawFrame(...args) } catch (err) { return { ms: 0, error: String((err as Error)?.message ?? err) } }
}

/** The snap cue showing: the guides a drag just reached, since `t0`, in the site's accent. */
export type Cue = { guides: Guide[]; t0: number; accent?: string }

/**
 * The render loop: frames through the registry, then the pasteboard when it, the camera or the viewport changed. Returns
 * the pasteboard's canvas, its repaint flag, the pointer glow and the snap cue, which input writes.
 */
export function useFrameLoop(phone: boolean) {
  const paste = useRef<HTMLCanvasElement>(null), pasteDirty = useRef(true)
  const glow = useRef<{ x: number; y: number } | undefined>(undefined), cue = useRef<Cue | undefined>(undefined)
  useEffect(() => {
    let raf = 0, lastCam: Camera | undefined, lastVp = '', lastPublish = 0, lastTick = performance.now()
    const wall0 = performance.now(), still = reducedMotion(), zoomingAt = zoomWatch()
    const stats: NonNullable<Window["__editor"]> = { frames: 0, drawn: 0, maxMs: 0, lastMs: 0, tl: {}, asked: 0, landed: 0, cached: 0, held: 0 }
    liveStats = stats
    if (TEST_HOOKS) window.__editor = stats
    const step = (now: number) => {
      raf = requestAnimationFrame(step)
      const s = getEditor(), d = s.h.present, c = getCam(), dpr = Math.min(2, window.devicePixelRatio || 1), dt = Math.min(.1, (now - lastTick) / 1000)
      lastTick = now
      const selFrame = frameById(d, s.sel.frame), timeline = !!selFrame && !s.proto && s.right === 'animate' && (!phone || s.sheet === 'inspector')
      if (timeline && s.play.playing) {
        const t = (s.play.t + dt) % selFrame!.card.timeline.length
        s.play.t = t
        if (now - lastPublish > 66) { lastPublish = now; setEditor({ play: { t, playing: true } }) }
      }
      // while the zoom moves, frames keep their resolution and the browser scales them; they re-sample once it settles
      const zooming = zoomingAt(now, c.z)
      // each frame through `guarded` (a module function): the compiler can't yet lower this loop's try/catch in place
      let budget = 0, held = 0
      // the selected frames draw here, so an edit shows this tick; the others may go to the sample worker (#19)
      const picked = new Set([s.sel.frame, ...selIds(s.sel)]), many = d.frames.filter(f => !f.hidden).length >= WORKER_MIN_FRAMES
      for (const f of d.frames) budget += guarded(() => {
        const e = entries.get(f.id)
        if (f.hidden) drew(f.id) // a hidden frame never draws: nothing to wait for
        if (!e || f.hidden) return 0
        const { w, h } = frameSize(f), x0 = f.x * c.z + c.x, y0 = f.y * c.z + c.y
        if (x0 > s.vp.w || y0 > s.vp.h || x0 + w * c.z < 0 || y0 + h * c.z < 0) return 0
        const pitch = pitchOf(f.card), want = frameK(c.z, dpr, w, h, pitch), p = e.drawn, k = zooming && p ? p.k : want
        if (p && p.k !== want) held++ // showing another resolution than this zoom wants (held, or not redrawn yet)
        const tl = timeline && f.id === selFrame!.id, anim = !still && animates(f.card)
        const t = tl ? s.play.t : anim ? (now - wall0) / 1000 : 0, state = s.preview[f.id]
        // an animated frame refreshes at full rate zoomed in, slower zoomed out or while zooming (zoomCache.ts)
        const due = e.dirty || !p || p.card !== f.card || p.theme !== f.theme || p.k !== k || p.state !== state || p.tl !== tl || (tl && p.t !== t) || (!tl && anim && now - e.last > refreshMs(c.z, pitch, zooming))
        if (!due || budget > 24) return 0 // past ~24 ms this tick: the rest draw next frame
        const o = { timeline: tl, t, state, pointer: e.pointer, now: Date.now() }, shot: Drawn = { card: f.card, theme: f.theme, k, state, tl, t, still: !tl && !anim && !e.pointer && !firingOf(f.id) }
        // a still frame drawn before at this card, theme, state and resolution: put its bitmap back instead of sampling
        const bits = shot.still ? cache.get(f.id, shot) : undefined
        if (bits) {
          e.remote.local(); blit(e.canvas, bits); drew(f.id); stats.cached!++; delete stats.tl![f.id]
          e.drawn = shot; e.dirty = false; e.last = now; e.broke = false; noteDrawn(f.id, o)
          return 0
        }
        // in a large document, a frame drawn once, not selected, not previewed on the timeline: the worker samples and rasterizes it
        if (many && p && !tl && !picked.has(f.id) && !firingOf(f.id) && !onGPU(f, o) && e.remote.ask(f, k, o)) {
          stats.asked!++; delete stats.tl![f.id]
          e.drawn = shot; e.dirty = false; e.last = now; noteDrawn(f.id, o)
          return 0
        }
        e.remote.local()
        const { ms, error, pending, stale } = drawOnGPU(e.canvas, f, k, o) ?? tryDraw(e.canvas, f, k, o, tl ? s.play.playing : anim) // GPU frames on WebGL2 (#19)
        // a frame that breaks draws empty and says so once; one that drew may be autosaved (an import is held until then)
        if (error === undefined) { e.broke = false; if (!pending) drew(f.id) } else if (!e.broke) { e.broke = true; s.setNote(`frame "${f.card.name}" could not be drawn: ${error.slice(0, 120)}`) }
        stats.lastMs = ms; stats.maxMs = Math.max(stats.maxMs, ms); stats.drawn++
        e.drawn = shot; e.dirty = false; e.last = now; noteDrawn(f.id, o) // bound layers are hit and boxed where they drew (drawn.ts)
        // a complete still drawing is kept for when this frame is due again at the same key (a zoom step back, a state
        // toggled back); not one an edit just made, as the next edit would replace it (painting draws every tick)
        if (shot.still && (!p || p.card === f.card) && error === undefined && !pending && !stale) { const b = snapshot(e.canvas); if (b) cache.put(f.id, shot, b) }
        // the probes' "drawn at t": only once the canvas shows t, not while its program values are on the way (the
        // last frame kept, or an older complete one standing in); their landing draws it again (#28)
        if (!tl) delete stats.tl![f.id]; else if (!pending && !stale) stats.tl![f.id] = t
        return ms
      }, 0) // a frame too broken to place is skipped; the recovery screen says what broke
      stats.held = held; stats.st = s.proto ? s.preview : undefined; stats.frames = d.frames.length; stats.sel = s.sel.frame; stats.layer = s.sel.layer; stats.picks = selIds(s.sel)
      const vpKey = `${s.vp.w}x${s.vp.h}x${dpr}`
      // the snap cue: lit while it lasts, fading (reduced motion: held), then drawn away once
      let cueNow: PasteCue | undefined
      const cu = cue.current
      if (cu) {
        const age = now - cu.t0
        if (age > CUE_MS) cue.current = undefined
        else cueNow = { k: still ? 1 : Math.max(.25, 1 - age / CUE_MS), guides: cu.guides.map(g => g.axis === 'x' ? { axis: g.axis, at: g.at * c.z + c.x, from: g.from * c.z + c.y, to: g.to * c.z + c.y } : { axis: g.axis, at: g.at * c.z + c.y, from: g.from * c.z + c.x, to: g.to * c.z + c.x }) }
        pasteDirty.current = true
      }
      if (paste.current && (pasteDirty.current || c !== lastCam || vpKey !== lastVp)) {
        drawPaste(paste.current, c, s.vp.w, s.vp.h, dpr, glow.current, cueNow, cu?.accent)
        stats.cueLit = cueNow ? cueNow.k : 0
        lastCam = c; lastVp = vpKey; pasteDirty.current = false
      }
    }
    raf = requestAnimationFrame(step)
    return () => { cancelAnimationFrame(raf); releasePaste() }
  }, [phone])
  return { pasteRef: paste, pasteDirtyRef: pasteDirty, glowRef: glow, cueRef: cue }
}

/**
 * The in-page half of scripts/site/perf-compare.ts: a script that runs before any page script (so it sees the whole
 * load), and the expressions the probe evaluates. It only watches; it changes nothing the page does.
 *
 * - Performance timeline: long tasks, Event Timing (INP-style durations), FCP, LCP candidates and layout shifts.
 * - Draw hooks: the first draw call on each canvas (2D fill/drawImage/putImageData, WebGL draws, bitmaprenderer) stamps
 *   the canvas with `__pcAt`, so "the card drew its first frame" is a fact, not a guess from the DOM. SVG cards count as
 *   drawn once their `<svg>` holds a shape. A canvas handed to a worker (`transferControlToOffscreen`) is marked
 *   `__pcWorker`: its draws are out of reach here, and the probe reports it instead of a time.
 * - Frames: `requestAnimationFrame` is wrapped so the frame-time scenario can sum the page's own rAF callback time per
 *   frame (`P.work`); the probe's own loops use the unwrapped one (`P.raf`) and add nothing to it.
 * - `P.arm(cond, timeoutMs, then?)`: after the next pointerdown, the first time `cond()` holds, then the end of the
 *   frame that shows it; with `then`, the same again for `then()` (a panel that fills in after its first frame, as the
 *   palette's full list and its glass do). After the last of them, the page's frame times for 1 s (`S.ts`).
 */

export const INIT = String.raw`(() => {
  if (window.__pc) return
  const raf = window.requestAnimationFrame.bind(window)
  const P = window.__pc = { lt: [], ev: [], ls: [], lcp: [], fcp: null, raf, inRaf: 0, work: null, slowRaf: [], pokes: new Set(), titles: {} }
  const obs = (type, fn, extra) => { try { new PerformanceObserver(l => { for (const e of l.getEntries()) fn(e) }).observe(Object.assign({ type, buffered: true }, extra || {})) } catch (e) {} }
  obs('longtask', e => P.lt.push([e.startTime, e.duration]))
  obs('event', e => P.ev.push([e.name, e.startTime, e.duration, e.interactionId || 0]), { durationThreshold: 16 })
  obs('paint', e => { if (e.name === 'first-contentful-paint') P.fcp = e.startTime })
  obs('largest-contentful-paint', e => P.lcp.push(e.startTime))
  obs('layout-shift', e => { if (!e.hadRecentInput) P.ls.push([e.startTime, e.value]) })
  const poke = () => { for (const f of P.pokes) f() }
  const mark = c => { if (c && c.__pcAt === undefined) { try { c.__pcAt = performance.now() } catch (e) {} poke() } }
  const hook = (proto, names) => { if (!proto) return; for (const n of names) { const f = proto[n]; if (typeof f !== 'function') continue; proto[n] = function () { mark(this.canvas); return f.apply(this, arguments) } } }
  hook(window.CanvasRenderingContext2D && CanvasRenderingContext2D.prototype, ['fill', 'fillRect', 'stroke', 'drawImage', 'putImageData'])
  hook(window.WebGLRenderingContext && WebGLRenderingContext.prototype, ['drawArrays', 'drawElements'])
  hook(window.WebGL2RenderingContext && WebGL2RenderingContext.prototype, ['drawArrays', 'drawElements', 'drawArraysInstanced', 'drawElementsInstanced'])
  hook(window.ImageBitmapRenderingContext && ImageBitmapRenderingContext.prototype, ['transferFromImageBitmap'])
  const toWorker = HTMLCanvasElement.prototype.transferControlToOffscreen
  if (toWorker) HTMLCanvasElement.prototype.transferControlToOffscreen = function () { this.__pcWorker = true; return toWorker.apply(this, arguments) }
  window.requestAnimationFrame = cb => raf(ts => {
    P.inRaf++
    const t = performance.now()
    try { return cb(ts) } finally {
      P.inRaf--
      const d = performance.now() - t
      if (P.work) P.work.push([ts, d])
      // a slow callback by its source (the wrapper hides it from the long-animation-frame entries)
      if (d >= 8 && P.slowRaf.length < 500) P.slowRaf.push([t, d, String(cb).replace(/\s+/g, ' ').slice(0, 180)])
    }
  })
  // drawn: a canvas with a draw call, or an SVG surface holding a shape
  P.drawn = root => {
    if (!root) return false
    for (const c of root.querySelectorAll('canvas')) if (c.__pcAt !== undefined) return true
    return !!root.querySelector('.dot-svg svg > :not(defs)')
  }
  P.worker = root => !!root && [...root.querySelectorAll('canvas')].some(c => c.__pcWorker)
  // after the frame that shows what is in the DOM now: inside a rAF callback the current frame paints it; else the next
  P.afterPaint = fn => {
    const post = () => { const ch = new MessageChannel(); ch.port1.onmessage = () => fn(performance.now()); ch.port2.postMessage(0) }
    if (P.inRaf) post(); else raf(post)
  }
  P.arm = (cond, timeoutMs, then) => {
    const S = P.S = { t0: null, ready: null, frame: null, full: null, done: false, timedOut: false, ts: [], recDone: false }
    let wait = false
    const holds = f => { try { return !!f() } catch (e) { return false } }
    const check = () => {
      if (S.done || wait || S.t0 === null) return
      if (S.ready === null) {
        if (!holds(cond)) return
        S.ready = performance.now(); wait = true
        // already full on its first frame (a warm open): one frame for both
        const both = !!then && holds(then)
        P.afterPaint(t => { S.frame = t; wait = false; if (both) S.full = t; if (!then || both) stop(); else check() })
      } else if (then && S.frame !== null && holds(then)) {
        wait = true
        P.afterPaint(t => { S.full = t; stop() })
      }
    }
    // the frames after it shows: each frame's start for 1 s, on the unwrapped rAF
    const rec = () => { const f = t => { S.ts.push(t); if (t - S.ts[0] < 1000) raf(f); else S.recDone = true }; raf(f) }
    const mo = new MutationObserver(check)
    const iv = setInterval(check, 50)
    const stop = () => { const was = S.done; S.done = true; mo.disconnect(); clearInterval(iv); P.pokes.delete(check); if (!was && !S.timedOut) rec(); else S.recDone = true }
    mo.observe(document, { childList: true, subtree: true, attributes: true })
    P.pokes.add(check)
    addEventListener('pointerdown', e => { S.t0 = e.timeStamp || performance.now(); check(); setTimeout(() => { if (!S.done) { S.timedOut = true; stop() } }, timeoutMs) }, { capture: true, once: true })
    return 1
  }
  // blog pages: the first frame showing the post title (h1) and the first section title (h2) drawn
  if (location.pathname.indexOf('/blog/') === 0) {
    const t0 = performance.now()
    const loop = () => {
      for (const [k, sel] of [['h1', '.dot-title--1'], ['h2', '.dot-title--2']]) {
        if (P.titles[k] === undefined && P.drawn(document.querySelector(sel))) { P.titles[k] = -1; P.afterPaint(t => { P.titles[k] = t }) }
      }
      if ((P.titles.h1 === undefined || P.titles.h2 === undefined) && performance.now() - t0 < 30000) raf(loop)
    }
    raf(loop)
  }
  // quiet: the page is loaded and no long task ended in the last ms
  P.quietFor = ms => document.readyState === 'complete' && P.lt.every(([s, d]) => performance.now() - (s + d) >= ms)
})()`

/** The card page's stage has drawn its first frame. */
export const CARD_DRAWN = `() => __pc.drawn(document.querySelector('.wp-stage'))`
/** A list view is on screen again after leaving a card page: ALL (BROWSE) or a board. */
export const LIST_SHOWN = `() => !document.querySelector('.wp-stage') && !!(document.querySelector('.browse-count') || document.querySelector('.board-grid .dot-card'))`
export const PALETTE_OPEN = `() => !!document.querySelector('dialog.pal-backdrop[open] .pal-item')`
export const HELP_OPEN = `() => !!document.querySelector('dialog.help-sheet[open]')`
export const PALETTE_BTN = '.pal-dock:not(.dock-ghost) button[aria-keyshortcuts^="Meta+K"]'
export const HELP_BTN = '.pal-dock:not(.dock-ghost) .dock-help'
export const BACK_BTN = '.wp-top a.pill-btn'
/** The palette with its full list and its glass (the blur), which come the frame after its first (#683). */
export const PALETTE_FULL = `() => !!document.querySelector('dialog.pal-backdrop[open] .pal.pal--glass .pal-item')`
/** The top bar's THEME and DISPLAY (on ALL and the boards; a card's page has no top bar on desktop). */
export const THEME_BTN = '.topbar .theme-switch > .theme-menu-btn'
export const THEME_OPEN = `() => !!document.querySelector('.topbar dialog.theme-pop[open] button')`
export const DISPLAY_BTN = '.topbar .skin-switch > .skin-menu-btn'
/** A card's MORE: on a card row (ALL, a board) and on the card's own page. */
export const ROW_MORE_BTN = '.dot-card-row-more'
export const CARD_MORE_BTN = '.wp-more-btn'
/** A menu button's menu, shown: its items are in and it is no longer held see-through for its placement (#598). */
export const menuShown = (sel: string) => `() => { const m = document.querySelector(${JSON.stringify(sel)}); return !!m && !!m.querySelector('[role^="menuitem"]') && getComputedStyle(m).opacity !== '0' }`
export const DISPLAY_OPEN = menuShown('.topbar .skin-menu')
export const ROW_MORE_OPEN = menuShown('.dot-card-menu')
export const CARD_MORE_OPEN = menuShown('.wp-more')
/** A card's open link on a board or on ALL. */
export const openLink = (id: string) => `a.dot-card-row-open[href*="/${id}/"]`

/** Long tasks as [start, duration] overlapping [from, to]. */
export const tasksIn = (lt: [number, number][], from: number, to: number) => lt.filter(([s, d]) => s + d > from && s < to)
/** Total Blocking Time over these tasks: the part of each past 50 ms. */
export const blocking = (lt: [number, number][]) => lt.reduce((a, [, d]) => a + Math.max(0, d - 50), 0)

/** CLS: the largest session window (shifts under 1 s apart, a window at most 5 s long). */
export function cls(shifts: [number, number][]): number {
  let best = 0, sum = 0, start = -Infinity, last = -Infinity
  for (const [t, v] of shifts) {
    if (t - last > 1000 || t - start > 5000) { sum = 0; start = t }
    sum += v; last = t; best = Math.max(best, sum)
  }
  return best
}

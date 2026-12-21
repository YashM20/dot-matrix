/** Grid cell count at or below which a static surface (e.g. DotName, LiveBand) samples synchronously in render. */
export const SYNC_CELLS = 2000
/** Static main-thread first draws estimated past this many dots sample in row bands so no task blocks taps (#794). */
export const BAND_STATIC_DOTS = 1500

/** True when a static sample should defer out of React render into an effect (never for cache hits or tiny surfaces). */
export function deferStaticSample(o: { enabled: boolean; cached: boolean; cells: number }): boolean {
  return o.enabled && !o.cached && o.cells > SYNC_CELLS
}

/**
 * True when a static card takes its entrance frames from the sample worker (#794): both light and heavy registered
 * cards, so the main thread stops redrawing dots at 30 fps for 420 ms and only blits each frame's `ImageBitmap`.
 */
export function usesWorkerEnter(o: { ready: boolean; live: boolean; transient: string | null; webgl: boolean; svg: boolean; workerPreset: boolean; workerOk: boolean; failed: boolean }): boolean {
  return o.ready && !o.live && o.transient === 'enter' && !o.webgl && !o.svg && o.workerPreset && o.workerOk && !o.failed
}

/** True when the canvas should hold its last drawn static frame while `prepare()` re-warms under reduced motion (#781). */
export function keepStaticCanvas<T>(prev: { src: unknown; dots: T[] }, src: unknown, ready: boolean, live: boolean): boolean {
  return !ready && !live && prev.src === src && prev.dots.length > 0
}

/** Keep the last ready static frame while `prepare()` re-warms under reduced motion (#781). */
export function staticFrameView<T>(prev: { src: unknown; dots: T[] }, src: unknown, dots: T[], ready: boolean, live: boolean): T[] {
  return keepStaticCanvas(prev, src, ready, live) ? prev.dots : dots
}

/**
 * True when a card should skip its board entrance (#781): an animated card that is off screen (past `useOnScreen`'s
 * margin) when its entrance would start isn't live, so the entrance would redraw the whole card on the main thread at
 * 30 fps where nobody sees it. It shows its settled frame instead, and comes into view live.
 */
export function skipsEntrance(transient: string | null, motion: boolean, onScreen: boolean): boolean {
  return transient === 'enter' && motion && !onScreen
}

/**
 * The deps of DotCanvas's `prepare()` effect (#778, #781). `prep` comes from render, and a card whose warm-up hangs on
 * the clock or the date (kintsugi's slot, frost's day) can find new work on a render where nothing else changed: `!!prep`
 * turning true then starts that runner, where it would otherwise sit unrun and the card stay not ready. A runner that
 * follows a runner keeps the one already running (its `done` bumps and re-checks), and undefined cancels it.
 */
export function prepareDeps(prepare: unknown, turn: boolean, rev: number, dataKey: string, reducedMotion: boolean, prep: unknown): unknown[] {
  return [prepare, turn, rev, dataKey, reducedMotion, !!prep]
}

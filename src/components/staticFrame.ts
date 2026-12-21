import { quantizeTime, sharedClock } from '../engine/clock'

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

/**
 * `prepare()`'s `at` (#794): on a card in motion, the board time its first live frame would draw at now. `useLiveFrames`
 * draws that frame at the shared clock's time, quantized to the card's rate (12 fps unless it says), and the clock runs
 * on while the card warms. A still draws at its own t, so it gets none.
 */
export function warmAt(motion: boolean, fps = 12): (() => number) | undefined {
  return motion ? () => quantizeTime(sharedClock().time(), fps).t : undefined
}

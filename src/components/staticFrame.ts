import { quantizeTime, sharedClock } from '../engine/clock'
import { BAND_DRAW_DOTS } from './bandsLoader'

/** Grid cell count at or below which a static surface (e.g. DotName, LiveBand) samples synchronously in render. */
export const SYNC_CELLS = 2000
/** Static main-thread first draws estimated past this many dots sample in row bands so no task blocks taps (#794). */
export const BAND_STATIC_DOTS = 1500
/**
 * A static card estimated past this many dots starts the sample worker for its entrance (#794). Every static card on
 * /components/ (245 to 1,564 estimated dots) stays under it so light UI pages never fetch the 26 kB worker chunk;
 * dense grid cards (like /dashboards/, 2,019 to 14,139 estimated dots) exceed it, and once the worker is already
 * running on a page any registered static card reuses it at zero extra JS cost.
 */
export const WORKER_ENTER_DOTS = 1600
/**
 * While a cold worker is booting for the first dense card, the main thread may draw early low-p reveal frames up
 * to this many visible dots so 1x paints right away without creating long tasks at 4x (#794).
 */
export const PREVIEW_MAX_DOTS = 2500
/** If a main-thread boot-race preview draw takes longer than this (ms), stop previewing and wait for the worker. */
export const PREVIEW_MAX_MS = 10

/** True when a static sample should defer out of React render into an effect (never for cache hits or tiny surfaces). */
export function deferStaticSample(o: { enabled: boolean; cached: boolean; cells: number }): boolean {
  return o.enabled && !o.cached && o.cells > SYNC_CELLS
}

/**
 * True when a static card takes its entrance frames from the sample worker (#794): when the worker is already
 * running on this page (`workerActive`) or this card's dot estimate passed `WORKER_ENTER_DOTS` (`dense`).
 */
export function usesWorkerEnter(o: { ready: boolean; live: boolean; transient: string | null; webgl: boolean; svg: boolean; workerPreset: boolean; workerOk: boolean; workerActive: boolean; dense: boolean; failed: boolean }): boolean {
  return o.ready && !o.live && o.transient === 'enter' && !o.webgl && !o.svg && o.workerPreset && o.workerOk && !o.failed && (o.workerActive || o.dense)
}

/** True when `useDotField` should sample on the main thread: non-worker cards, or the first dense card racing a cold worker boot. */
export function needMainSample(o: { ready: boolean; live: boolean; workerEnter: boolean; bootRace: boolean }): boolean {
  return o.ready && !o.live && (!o.workerEnter || o.bootRace)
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

/**
 * The generation a card's still is kept under (#892). A card with state of its own (`playing`, `localState`) draws that
 * state, which its data doesn't hold: a held key goes down (the card makes a call) and back up, and the data is as it
 * was, so a frame kept by its key (the first still, or the last sample) would show the card as it was before the press.
 * Its every new input (data, interaction, back from live frames) is a new generation; any other card keeps 0, and so
 * its keys as they were.
 */
export interface StillGen { key: string; n: number }
/** What a new generation follows: the sample on or off (live frames), the card's data and its interaction. */
export const stillGenKey = (enabled: boolean, dataKey: string, ixKey: string) => `${enabled}|${dataKey}|${ixKey}`
export const nextStillGen = (g: StillGen, key: string, stateful: boolean): StillGen => (!stateful || g.key === key ? g : { key, n: g.n + 1 })

/** True when a static Canvas still should rasterize in horizontal strips across tasks instead of one synchronous fill (#794). */
export function bandStaticDraw(o: { webgl: boolean; direct: boolean; slow: boolean; dots: number }): boolean {
  return !o.webgl && !o.direct && o.slow && o.dots > BAND_DRAW_DOTS
}

/**
 * `prepare()`'s `at` (#794): on a card in motion, the board time its first live frame would draw at now. `useLiveFrames`
 * draws that frame at the shared clock's time, quantized to the card's rate (12 fps unless it says), and the clock runs
 * on while the card warms. A still draws at its own t, so it gets none.
 */
export function warmAt(motion: boolean, fps = 12): (() => number) | undefined {
  return motion ? () => quantizeTime(sharedClock().time(), fps).t : undefined
}

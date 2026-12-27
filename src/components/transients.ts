/**
 * DotCanvas's transients: short-lived animations drawn over the sampled frame (enter, change, exit, burst, spring and
 * migrate). `useTransients` starts them; `stepTransient` draws one frame of the running one and ends it when complete.
 */
import { sampleLayers } from '../engine/sampler/gridSampler'
import { sharedClock } from '../engine/clock'
import { duration as motionDuration, ease, maskByName, revealDots, transitionDots, type DataSprings, type MaskName } from '../engine/motion'
import type { Migration } from '../engine/migrate'
import type { DotInstance, DotStyle, GridConfig, Layer, ThemeTokens } from '../engine'
import type { WidgetContext } from '../widgets/types'
import type { ControlInput } from '../hooks/useControlInput'

const CHANGE_MS = 360
/** A frame that lands this soon (ms) after input is a direct response: it cuts, never dissolves. */
export const INPUT_CUT_MS = 250

/**
 * Under reduced motion, does the still that just landed start (or resume) the card's game? Only a press the card hasn't
 * answered yet starts one: `press` is the visitor's last press (`pressTime`), `seen` the last press a still or a run
 * already answered. How long the still took doesn't matter, so a slow device that draws it late still starts the game
 * (a 250 ms window lost it, #892). The caller marks the press seen whatever this says, so a later still (the card back
 * on screen, the page shown again, the run's end) never restarts a game the visitor left, and a hidden page starts none.
 */
export function playFromPress(o: { press: number; seen: number; playable: boolean; running: boolean; onScreen: boolean; hidden: boolean; playing: () => boolean }): boolean {
  return o.press > o.seen && o.playable && !o.running && o.onScreen && !o.hidden && o.playing()
}

/** Short-lived animation drawn over the sampled frame: the entrance, a change dissolve from the previous frame, or the exit (held blank at the end). */
export type Transient =
  | { kind: 'enter'; t0: number | null }
  | { kind: 'change'; t0: number | null; prev: DotInstance[] }
  | { kind: 'exit'; t0: number | null; delay: number; mask?: MaskName; duration: number }
  | { kind: 'burst'; t0: number | null; seconds: number }
  | { kind: 'spring'; t0: number | null; data: Record<string, number> }
  | { kind: 'migrate'; t0: number | null; m: Migration; delay: number; duration: number; back: boolean; out: DotInstance[] }

/** Same dots, same look? (A re-sample that changed nothing must not trigger a change transition.) */
export function sameFrame(a: DotInstance[], b: DotInstance[]): boolean {
  if (a === b) return true
  if (a.length !== b.length) return false
  for (let i = 0; i < a.length; i++) {
    const p = a[i], q = b[i]
    if (p.x !== q.x || p.y !== q.y || p.r !== q.r || p.opacity !== q.opacity || p.color !== q.color) return false
  }
  return true
}

/** What a transient frame reads from the card's latest render. */
export interface TransientCtx {
  ref: { current: Transient | null }
  /** The `transient` state (it keeps the canvas mounted while one runs): set to null as one ends. */
  setTransient: (kind: Transient['kind'] | null) => void
  layers?: (ctx: WidgetContext) => Layer[]
  data: Record<string, number>
  grid: GridConfig
  pitch: number
  style: DotStyle
  theme: ThemeTokens
  ix: ControlInput['ixRef']
  enter?: { mask?: MaskName; duration?: number }
  springs: { readonly current: DataSprings | null }
  gpuFade: { current: number }
  /** The `t` a static card's still samples at: 0 for an animated card, else its `tick`. */
  stillT: number
  change: MaskName | false
}

/** Apply the running transient (if any) to a frame at clock time `t`; ends it when complete. */
export function stepTransient(frame: DotInstance[], t: number, c: TransientCtx): DotInstance[] {
  const tr = c.ref.current
  if (!tr) return frame
  if (tr.t0 === null) tr.t0 = t
  const { layers, grid, style, theme } = c
  const end = () => { c.ref.current = null; c.setTransient(null); return frame }
  const elapsed = t - tr.t0, geometry = { cols: grid.cols, rows: grid.rows, pitch: c.pitch }
  if (tr.kind === 'burst') {
    if (elapsed >= tr.seconds || !layers) return end()
    return sampleLayers(layers({ t: elapsed, since: elapsed, data: c.data, grid, ...c.ix.current }), grid, style, theme)
  }
  if (tr.kind === 'exit') {
    // never ends on its own: the blank frame holds until the card unmounts or the exit is cleared
    const p = ease.accelerate(Math.min(1, Math.max(0, (elapsed - tr.delay / 1000) / (tr.duration / 1000))))
    c.gpuFade.current = 1 - p
    return revealDots(frame, { ...geometry, p, mask: maskByName(tr.mask), edge: .06, exit: true })
  }
  if (tr.kind === 'enter') {
    const p = ease.decelerate(elapsed / ((c.enter?.duration ?? motionDuration.enter) / 1000))
    c.gpuFade.current = Math.min(1, Math.max(0, p))
    if (p >= 1) return end()
    return revealDots(frame, { ...geometry, p, mask: maskByName(c.enter?.mask), edge: .06 })
  }
  if (tr.kind === 'migrate') {
    // forward holds on the target (until cleared); the way back ends on the live frame
    const p = tr.duration > 0 ? Math.min(1, Math.max(0, (elapsed - tr.delay / 1000) / (tr.duration / 1000))) : 1
    if (tr.back && p >= 1) return end()
    return tr.m.dots(p, tr.out)
  }
  if (tr.kind === 'spring') {
    const springs = c.springs.current, now = sharedClock().time()
    if (!springs || springs.settled(now) || !layers) return end()
    const d = { ...tr.data, ...springs.at(now) }
    try { return sampleLayers(layers({ t: c.stillT, frame: 0, data: d, grid, ...c.ix.current }), grid, style, theme) }
    catch { return end() }
  }
  const p = ease.standard(elapsed / (CHANGE_MS / 1000))
  if (p >= 1) return end()
  return transitionDots(tr.prev, frame, { ...geometry, p, mask: maskByName(c.change || undefined), edge: .05 })
}

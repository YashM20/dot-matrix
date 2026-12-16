/**
 * LEVELS · CREST (#311): a playable hill-driving card. Nobody playing: an attract loop, the autopilot driving seed
 * `ATTRACT_SEED` for `LOOP` seconds, a pure function of `t` (goldens, thumbnails). Under reduced motion it holds one
 * still frame (`STILL_T`) until the first press; the press starts a run and the card declares `playing`, so the host
 * runs its clock until the run ends (#495). Those frames carry `ctx.playing`; blinks stay still. A press starts a run on fresh hills: the left half of the card
 * brakes (and reverses), the right half is the gas, Enter on either half presses it, and the card page adds held
 * keys (`keys`: Up / W / D / Space gas, Down / S / A brake). The run steps the fixed 60 Hz sim from the card clock, so the frame rate only
 * sets how often it is drawn. FLIPPED or NO FUEL ends it; the best distance stays on the device. 20 s without
 * input hands the card back to the attract loop.
 * The live run lives on the main thread with the input (`mainThread`, like the physics cards).
 */
import type { Control } from '../../engine/context'
import type { Layer } from '../../engine/types'
import { TILE, pureDraw, tileStyle, type WidgetContext, type WidgetPreset } from '../types'
import { reducedMotion } from '../../site/motion'
import { driver } from '../../game/crest/bot'
import { loadBest, saveBest } from '../../game/crest/best'
import { crestLayers } from '../../game/crest/draw'
import { BRAKE, GAS, advance, newRun, step, type Clock, type Run } from '../../game/crest/sim'

export const ATTRACT_SEED = 2
/** Attract loop length and the reduced-motion still (s). */
export const LOOP = 24, STILL_T = 6.5
/** Seconds after the end before a press restarts; seconds without input before the attract loop returns. */
const RETRY_S = .8, IDLE_S = 20

const IN_WORKER = typeof (globalThis as { WorkerGlobalScope?: unknown }).WorkerGlobalScope !== 'undefined'

// ── attract: the autopilot run at loop time t, stepped forward from a cached run (rewound only when t goes back) ──
let demo: Run | undefined
const getDemo = (): Run => (demo ??= newRun(ATTRACT_SEED))
export function attractAt(t: number): Run {
  const target = Math.floor((((t % LOOP) + LOOP) % LOOP) * 60 + 1e-6)
  let r = getDemo()
  if (r.frame > target) r = demo = newRun(ATTRACT_SEED)
  while (r.frame < target) step(r, driver(r))
  r.events.length = 0
  return r
}

// ── the live game ───────────────────────────────────────────────────────────────────────────────────────────
type Mode = 'attract' | 'play' | 'over'
/** `wait`: a press in a reduced-motion still started or resumed the run, and its next clocked frame sets the time. */
interface Live { mode: Mode; run: Run | null; clock: Clock; lastT: number; endT: number; inputT: number; held: number; best: number; runs: number; wait: boolean }
const S: Live = { mode: 'attract', run: null, clock: { acc: 0 }, lastT: 0, endT: 0, inputT: 0, held: 0, best: -1, runs: 0, wait: false }
/** Back to the attract loop (tests, a restarted clock). */
export function resetCrest() { Object.assign(S, { mode: 'attract', clock: { acc: 0 }, lastT: 0, endT: 0, inputT: 0, held: 0, runs: 0, wait: false }) }
export const crestMode = (): Mode => S.mode
/** A run is under way: the host keeps the clock for it under reduced motion (`WidgetPreset.playing`, #495). */
export const crestPlaying = () => S.mode === 'play'
export const crestRun = (): Run => (S.run ??= getDemo())

const on = (d: Record<string, number>, k: string) => (d[k] ?? 0) >= .5
const buttonsOf = (d: Record<string, number>) => (on(d, 'gas') || on(d, 'kgas') ? GAS : 0) | (on(d, 'brake') || on(d, 'kbrake') ? BRAKE : 0)
const seedOf = (n: number) => (Math.imul(n + 1, 0x9e3779b1) ^ Math.floor(Math.random() * 2 ** 31)) >>> 0

function frame(ctx: WidgetContext): Layer[] {
  if (IN_WORKER) throw new Error('the CREST card keeps its live run on the main thread')
  // `still`: nothing blinks (reduced motion, clocked for a run or not)
  const t = ctx.t, still = !!ctx.reducedMotion || reducedMotion()
  if (S.best < 0) S.best = loadBest()
  const attract = (): Layer[] => crestLayers(attractAt(still ? STILL_T : t), { screen: 'attract', blink: still || t % 1 < .6, best: S.best, lowBlink: false })
  // a pure draw (#565: describe(), an export, X-ray) shows the run as it stands: a held key starts nothing there
  if (pureDraw(ctx)) return S.mode === 'attract' ? attract() : draw(t, still)
  if (ctx.reducedMotion && !ctx.playing) {
    // a reduced-motion still: no clock, so nothing moves. A press starts a run (or the next one,
    // or resumes a held one), which waits for the host's clock
    const b = buttonsOf(ctx.data), press = b !== 0 && S.held === 0
    S.held = b
    if (press) { if (S.mode !== 'play') start(t); S.wait = true }
    return S.mode === 'attract' ? attract() : draw(t, still)
  }
  // the first clocked frame after a still: time starts here, so the gap since the run was last drawn never counts
  if (S.wait) { S.wait = false; S.lastT = S.inputT = t }
  // t = 0 while the clock runs is a probe (a form switch): draw, change nothing
  if (t === 0 && S.lastT > .5) return S.mode === 'attract' ? attract() : draw(t, still)
  if (t < S.lastT - .5) resetCrest()
  const dt = t - S.lastT, b = buttonsOf(ctx.data), press = b !== 0 && S.held === 0
  S.lastT = t; S.held = b
  if (b) S.inputT = t
  if (S.mode === 'attract') {
    if (!press) return attract()
    start(t)
  } else if (S.mode === 'over' && press && t - S.endT > RETRY_S) start(t)
  else if (t - S.inputT > IDLE_S) { S.mode = 'attract'; return attract() }
  else {
    const r = crestRun()
    advance(r, S.clock, dt, S.mode === 'play' ? b : 0)
    if (S.mode === 'play' && r.over) { S.mode = 'over'; S.endT = t; S.best = saveBest(r.dist) }
  }
  // the sim's sound events (`crest:fuel`, `crest:crash`, …) are dropped: the shared hook (src/game/sound.ts) is silent,
  // and it needs Vite's import.meta.glob, which the boards can't import (the MCP package type-checks them without Vite)
  if (S.run) S.run.events.length = 0
  return draw(t, still)
}
function start(t: number) {
  S.run = newRun(seedOf(S.runs++)); S.clock = { acc: 0 }; S.mode = 'play'; S.inputT = t
}
const draw = (t: number, still: boolean) => crestLayers(crestRun(), {
  screen: S.mode === 'over' ? 'over' : 'play', best: S.best, lowBlink: !still && t % .5 < .25,
  blink: S.mode === 'over' && t - S.endT > RETRY_S && (still || t % 1 < .6),
})

/** Left half brakes, right half accelerates; the label row stays out of both. */
const controls: Control[] = [
  { key: 'brake', kind: 'button', box: [0, 10, 72, 134], label: 'Brake' },
  { key: 'gas', kind: 'button', box: [72, 10, 72, 134], label: 'Gas' },
]
/** The card page's held keys (Left / Right stay the page's: they walk the board). */
const GAS_KEYS = ['ArrowUp', 'KeyW', 'KeyD', 'Space'], BRAKE_KEYS = ['ArrowDown', 'KeyS', 'KeyA']

export const lvCrest: WidgetPreset = {
  id: 'lv-crest', name: 'Crest', group: 'composite', chrome: 'dots', label: '', bleed: true, animated: true, mainThread: true, fps: 60,
  grid: TILE, style: tileStyle, concept: false, controls, defaults: { gas: 0, brake: 0 },
  keys: Object.fromEntries([...GAS_KEYS.map(k => [k, 'kgas']), ...BRAKE_KEYS.map(k => [k, 'kbrake'])]),
  layers: frame,
  playing: crestPlaying,
}

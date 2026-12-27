/**
 * ARCADE · PINBALL (#463): a playable table on a card. Nobody playing: the autopilot plays seed `ATTRACT_SEED` for
 * `LOOP` seconds, a pure function of `t` (goldens, thumbnails). Under reduced motion it holds one still (`STILL_T`)
 * until the first press; the press starts a game and the card declares `playing`, so the host runs its clock until the
 * game ends (#495).
 *
 * Input: a press on the left half of the card flips the left flipper, on the right half the right one, and every
 * finger counts on its own, so both flippers work at once. Holding the bottom right corner (the plunger) pulls the
 * plunger; letting go fires. A tap shorter than a frame still flips for `TAP_S`. Enter or Space on a focused half
 * presses it. The card page adds held keys: Z / Left Shift the left flipper, M / Right Shift / slash the right,
 * Space / Down the plunger (Left and Right stay the page's: they walk the board).
 * The score display across the top is the card's own header (its label is '', so it draws its number itself).
 * The sim steps at a fixed 60 Hz from the card clock, so the frame rate only sets how often it is drawn. Three balls;
 * the best score stays on the device. 20 s without input hands the card back to the attract loop.
 * Threads: the live game lives on the main thread with the input. The attract loop is a pure function of `t`, so the
 * sampling worker draws it while nobody plays and no best is stored (the worker can't read the best, it draws 0):
 * `localState` keeps every other frame here (#707, as the arcade kit's games do). The worker build resolves
 * `./arcade.ts` to its stub, which holds this card too.
 */
import { sharedClock } from '../../engine/clock'
import type { Control } from '../../engine/context'
import type { Layer } from '../../engine/types'
import { pinBot } from '../../game/pinball/bot'
import { DT, LEFT, PLUNGE, RIGHT, newPin, say, step, type Pin } from '../../game/pinball/sim'
import { TILE, pureDraw, tileStyle, type WidgetContext, type WidgetPreset } from '../types'
import { WARM_SLACK, warmSlices, type WarmRunner } from '../slices'
import { bestOf } from './arcade-kit'
import { pinLayers } from './arcade-pinball-draw'
import { PIN_ID, dimmed, pinDmd, pinFocus, saveBestPin, type PinMode } from './arcade-pinball-hud'

export const ATTRACT_SEED = 5
/** Attract loop length and the reduced-motion still (s). */
export const LOOP = 15, STILL_T = 7.84
/** Shortest flip a tap gives (s); seconds after game over before a press restarts; seconds idle before the attract loop. */
const TAP_S = .12, RETRY_S = .8, IDLE_S = 20, MAX_GAP = .4, MAX_STEPS = 24
const IN_WORKER = typeof (globalThis as { WorkerGlobalScope?: unknown }).WorkerGlobalScope !== 'undefined'
/** How far (s) this thread's demo stays behind the board clock while the worker draws: a card taking turns draws up to
 *  a frame late, and a demo ahead of its frame would rewind to a keyframe. */
const DEMO_LAG = .1

// ── attract: the autopilot at loop time t, stepped on from a cached game (rewound only when t goes back) ─────
let demo: Pin = newPin(ATTRACT_SEED)
/** The demo game every second, kept as it passes, so a rewind (the loop wrapping) restarts from the nearest one. */
const KEY_EVERY = 60, keyframes: Pin[] = []
/** The demo's frame at loop time t. */
const frameAt = (t: number) => Math.floor((((t % LOOP) + LOOP) % LOOP) / DT + 1e-6)
/** One autopilot step, keeping a keyframe each second. */
function stepDemo() {
  step(demo, pinBot(demo))
  if (demo.frame % KEY_EVERY === 0 && !keyframes[demo.frame / KEY_EVERY]) keyframes[demo.frame / KEY_EVERY] = structuredClone(demo)
}
export function attractAt(t: number): Pin {
  const target = frameAt(t)
  if (demo.frame > target) {
    let k = Math.floor(target / KEY_EVERY)
    while (k > 0 && !keyframes[k]) k--
    demo = keyframes[k] ? structuredClone(keyframes[k]) : newPin(ATTRACT_SEED)
  }
  while (demo.frame < target) stepDemo()
  return demo
}
/**
 * The warm-up before the first draw (`prepare`, #794): the demo stepped to the frame that draw shows (the clock's,
 * chased while it moves; the still's under reduced motion) a few steps a slice. They are the steps `attractAt` takes,
 * so the frame is the same. Warm already: a game on, or a demo at that frame, a step or two short of it, or past it
 * (the loop wrapped, which `attractAt` rewinds to a keyframe).
 */
export function preparePin(_data: Record<string, number>, reduced: boolean, at?: () => number): WarmRunner | undefined {
  const goal = () => frameAt(reduced ? STILL_T : at?.() ?? 0)
  const g = goal()
  if (S.mode !== 'attract' || demo.frame > g || demo.frame >= g - (at ? WARM_SLACK : 0)) return undefined
  return warmSlices(() => {
    const n = goal()
    if (demo.frame >= n) return false
    stepDemo()
    return demo.frame < goal()
  })
}

// ── the live game ──────────────────────────────────────────────────────────────────────────────────────
export type { PinMode }
interface Live { mode: PinMode; s: Pin; lastT: number; acc: number; endT: number; inputT: number; held: number; games: number; wait: boolean; tapL: number; tapR: number; lastDown: number; record: boolean; beat: boolean }
const S: Live = { mode: 'attract', s: demo, lastT: 0, acc: 0, endT: 0, inputT: 0, held: 0, games: 0, wait: false, tapL: -1, tapR: -1, lastDown: 0, record: false, beat: false }
export function resetPinball() { Object.assign(S, { mode: 'attract', lastT: 0, acc: 0, endT: 0, inputT: 0, held: 0, games: 0, wait: false, tapL: -1, tapR: -1, lastDown: 0, record: false, beat: false }); demo = newPin(ATTRACT_SEED) }
export const pinMode = (): PinMode => S.mode
export const pinGame = (): Pin => S.s
export const pinPlaying = () => S.mode === 'play'
/**
 * This card's frames stay here (`localState`): a game under way or over, or a stored best the worker can't read. While
 * the worker draws, this thread's demo keeps up with the board clock (a step a frame, no drawing), so the first frame
 * drawn here again (a hover) doesn't step up to a whole loop at once.
 */
export function pinLocal(): boolean {
  if (S.mode !== 'attract' || bestOf(PIN_ID) > 0) return true
  const now = sharedClock().time() - DEMO_LAG
  if (now > 0) attractAt(now)
  return false
}

/** The plunger's hit box (bottom right, over the lane); later controls sit on top. */
export const PLUNGER_BOX: Control['box'] = [116, 96, 28, 48]
const inBox = ([x0, y0, w, h]: Control['box'], x: number, y: number) => x >= x0 && x <= x0 + w && y >= y0 && y <= y0 + h
const on = (d: Record<string, number>, k: string) => (d[k] ?? 0) >= .5

/** Buttons this frame from fingers, the focused halves and the page's held keys. */
function buttonsOf(ctx: WidgetContext): number {
  const d = ctx.data, t = ctx.t
  let b = (on(d, 'fl') || on(d, 'kl') ? LEFT : 0) | (on(d, 'fr') || on(d, 'kr') ? RIGHT : 0) | (on(d, 'plunge') || on(d, 'kp') ? PLUNGE : 0)
  let newest = S.lastDown
  for (const p of ctx.pointers ?? []) {
    if (p.up) continue
    const plunger = inBox(PLUNGER_BOX, p.x, p.y), side = p.x < 72 ? LEFT : RIGHT
    if (p.down && p.inside) b |= plunger ? PLUNGE : side
    // a tap that came and went between two frames still flips
    if (p.tDown > S.lastDown && !plunger) { if (side === LEFT) S.tapL = p.tDown + TAP_S; else S.tapR = p.tDown + TAP_S }
    if (p.tDown > newest) newest = p.tDown
  }
  S.lastDown = newest
  if (t < S.tapL) b |= LEFT
  if (t < S.tapR) b |= RIGHT
  return b
}
const seedOf = (n: number) => (Math.imul(n + 1, 0x9e3779b1) ^ Math.floor(Math.random() * 2 ** 31)) >>> 0

function start(t: number) {
  S.s = newPin(seedOf(S.games++)); S.mode = 'play'; S.inputT = t; S.acc = 0; S.record = false; S.beat = false
}

function frame(ctx: WidgetContext): Layer[] {
  const t = ctx.t, still = !!ctx.reducedMotion
  const attract = () => draw(ctx, attractAt(still ? STILL_T : t), 'attract', still ? 0 : Math.floor(t * 6))
  // the sampling worker only gets the frames `pinLocal` lets go: the attract loop, best 0. It reads no input
  if (IN_WORKER) return attract()
  // a pure draw (#565: describe(), an export, X-ray) shows the table as it stands: a held flipper starts nothing there
  if (pureDraw(ctx)) return S.mode === 'attract' ? attract() : draw(ctx, S.s, S.mode, still ? 0 : Math.floor(t * 6))
  if (still && !ctx.playing) {
    // a reduced-motion still: nothing moves. A press starts a game, which waits for the clock
    const b = buttonsOf(ctx), press = b !== 0 && S.held === 0
    S.held = b
    if (press && S.mode !== 'play') start(t)
    if (press) S.wait = true
    return S.mode === 'attract' ? attract() : draw(ctx, S.s, S.mode, 0)
  }
  if (S.wait) { S.wait = false; S.lastT = S.inputT = t }
  const b = buttonsOf(ctx), press = b !== 0 && S.held === 0, gap = t - S.lastT
  S.lastT = t; S.held = b
  if (b) S.inputT = t
  if (S.mode === 'attract') {
    if (!press) return attract()
    start(t)
    return draw(ctx, S.s, 'play', 0)
  }
  if (S.mode === 'over') {
    if (press && t - S.endT > RETRY_S) start(t)
    else if (t - S.endT > IDLE_S) { S.mode = 'attract'; return attract() }
    return draw(ctx, S.s, S.mode, Math.floor(t * 6))
  }
  if (t - S.inputT > IDLE_S) { S.mode = 'attract'; return attract() }
  // a jump in the clock (the card left the screen, a hidden page) moves nothing
  if (gap > 0 && gap <= MAX_GAP) {
    S.acc += gap
    const n = Math.min(MAX_STEPS, Math.floor(S.acc / DT + 1e-6))
    S.acc = n === MAX_STEPS ? 0 : S.acc - n * DT
    for (let k = 0; k < n && !S.s.over; k++) step(S.s, b)
  }
  // passing the best score says so, once a game
  const best = bestOf(PIN_ID)
  if (!S.beat && best > 0 && S.s.score > best) { S.beat = true; say(S.s, 'NEW BEST', 4) }
  if (S.s.over) { S.mode = 'over'; S.endT = t; S.record = saveBestPin(S.s.score) }
  return draw(ctx, S.s, S.mode, still ? 0 : Math.floor(t * 6))
}

function draw(ctx: WidgetContext, s: Pin, mode: PinMode, lamp: number): Layer[] {
  const table = pinLayers(s, { lampPhase: lamp, still: !!ctx.reducedMotion })
  return [
    ...(mode === 'over' ? dimmed(table) : table),
    ...pinDmd(s, mode, bestOf(PIN_ID), S.record, lamp, pinballCard.number ?? 0),
    ...pinFocus(ctx, controls),
  ]
}

const controls: Control[] = [
  { key: 'fl', kind: 'button', box: [0, 12, 72, 132], label: 'Left flipper' },
  { key: 'fr', kind: 'button', box: [72, 12, 72, 132], label: 'Right flipper' },
  { key: 'plunge', kind: 'button', box: PLUNGER_BOX, label: 'Plunger: hold to pull, let go to launch' },
]
const KEYS: Record<string, string> = { KeyZ: 'kl', ShiftLeft: 'kl', KeyM: 'kr', ShiftRight: 'kr', Slash: 'kr', Space: 'kp', ArrowDown: 'kp' }

export const pinballCard: WidgetPreset = {
  id: 'arc-pinball', name: 'Pinball', label: '', group: 'composite', chrome: 'dots', numbered: true, grid: TILE, style: tileStyle,
  animated: true, fps: 60, controls, keys: KEYS, defaults: { fl: 0, fr: 0, plunge: 0 },
  layers: frame,
  prepare: preparePin,
  playing: pinPlaying,
  localState: pinLocal,
}

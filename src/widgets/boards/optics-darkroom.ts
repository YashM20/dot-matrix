/**
 * Board · OPTICS · DARKROOM (#917): what happens after the viewfinder's shutter. A print develops in a tray under a
 * safelight: a sheet of paper on the ribbed floor of a black tray, under rippling developer.
 *
 * The picture is the viewfinder's own scenes (`./optics-scenes.ts`) in fine halftone, one card cell a dot: dot size is
 * the paper's reflectance, so blacks are empty, paper is near solid and the mid-tones stay open. It comes up as a real
 * print does (`./optics-darkroom-print.ts`): nothing through the induction time, then the deepest shadows, the
 * mid-tones, the highlights, a little unevenly across the sheet, with the black deepening at the end; left in too long
 * it fogs and goes dark. The tray (`./optics-darkroom-tray.ts`): ripples bend the picture a little, and the one red is
 * the safelight's image on the developer, crisp when it is still and broken into streaks when it moves.
 *
 * Nobody playing: one print a loop (`SEG` s, `./optics-darkroom-loop.ts`), a pure function of t, so the wrap is
 * seamless and goldens hold. A frame the visitor shot in the viewfinder (`./optics-roll.ts`) is printed on the next
 * sheet, as sharp or as soft as it was focused. Input: drag over the tray (or the arrow keys) to rock it: the ripples
 * follow the hand and the print develops faster and more evenly. A tap (or Enter / Space) lifts the print out, holds it
 * up for a moment, and the tongs slide in the next sheet. From the first touch the visitor's sheet is card state: it
 * develops on the clock until it is lifted, and fogs if it never is. Reduced motion: a still of a nearly finished print;
 * the arrows (or a drag) step through the stages, a tap lifts the print, and the next tap brings a fresh sheet.
 *
 * The visitor's sheet lives on the main thread. While nobody has touched the tray and the roll is empty, the frames are
 * the attract loop, which the sampling worker draws (`localState`, #794); the worker's copy never reads input.
 */
import type { Control } from '../../engine/context'
import type { Field, Layer, Tone } from '../../engine/types'
import { TILE, layer, layoutFor, pureDraw, tileStyle, type WidgetContext, type WidgetPreset } from '../types'
import { marching, rr, ui } from '../dot-controls'
import { runWarm, type WarmRunner } from '../slices'
import { datan2, dexp } from '../../engine/noise/dmath'
import { toneIndex } from '../../engine/buffer/dotBuffer'
import { lastBefore, rewind, roll } from './optics-roll'
import { FOG_START, SH, SW, bakeStep, develop, isBaked, keyOf, warmTables, type Dev, type PrintKey } from './optics-darkroom-print'
import { DONE, DEV0, IN, LEAD, LIFT, NEXT, R0, REST, SEG, WET, attractDev, poseAt, rateOf, rockAt, sheetRings, timeFor, tongsAt, unevenOf } from './optics-darkroom-loop'
import { K, L, paintTray, warmTray, type Pose, type Ring, type View } from './optics-darkroom-tray'

const T = layoutFor(TILE)
/** Loop time of board time t (its sheet's own seconds), on a 1/120 s grid so t and t + SEG give the same value. */
export const loopTime = (t: number) => Math.round(((((t + LEAD) % SEG) + SEG) % SEG) * 120) / 120 % SEG
/** Which attract sheet board time t shows, and the board time sheet n goes in. */
const sheetNo = (t: number) => Math.round((t + LEAD - loopTime(t)) / SEG), startOf = (n: number) => n * SEG - LEAD
/** The moment reduced motion holds: the print nearly done, the tray just rocked. */
export const STILL = 13.6
/** Reduced motion's stages: the developer's work at each (blank, shadows, mid-tones, highlights, nearly done, done, fogged). */
export const STAGES = [0, .22, .45, .7, .9, 1.12, 2.6], STILL_STAGE = 4
/** A frame shot this far from focus prints softly: the disc blur in paper cells (the viewfinder's own scale). */
export const blurOf = (d: number) => (Math.abs(d) < .03 ? 0 : Math.round(Math.min(7, (Math.abs(d) / .55) * 7) * 2) / 2)

interface Sheet { t0: number; lift: number | null; print: PrintKey; frame: number; dev: Dev }
/** The print and frame counter of the attract loop's sheet n: the newest frame on the roll by then, else the next scene. */
function printFor(n: number): { print: PrintKey; frame: number; shot: number } {
  const shot = lastBefore(startOf(n))
  if (shot) return { print: { scene: shot.scene, blur: blurOf(shot.d) }, frame: shot.frame, shot: shot.t }
  const k = ((n % 2) + 2) % 2
  return { print: { scene: k, blur: 0 }, frame: 7 + k, shot: -Infinity }
}

// ── state ─────────────────────────────────────────────────────────────────────
interface Touch { t0: number; moved: number; lx: number; ly: number; key: string }
/**
 * `own`: the visitor has the tray. `sheet`, `prev`: the sheet in play and the one before (its rings still spread).
 * `base`: the loop's start when the visitor took over, so the slosh carries on without a jump. `A`, `dir`: agitation
 * and the slosh's heading. `rings`: the ones the visitor's hand made. `seq`: the scenes printed. `printed`: the board
 * time of the newest shot printed. `rock`, `held`: the controls' last values (a key press is a change); both start at
 * the defaults, since the worker may draw every frame before the first touch. Reduced motion: `stage`, `up`, `drag`.
 */
const fresh = () => ({
  own: false, lastT: -Infinity, base: 0, sheet: null as Sheet | null, prev: null as Sheet | null, A: 0, dir: 0, rings: [] as Ring[], lastRing: -Infinity,
  seq: 0, printed: -Infinity, rock: 0, held: false, armed: false, dragged: false, stage: STILL_STAGE, up: false, drag: 0,
  touches: new Map<number | string, Touch>(), taps: new Set<string>(),
})
let S = fresh()
/** Forget the visitor and the roll (a fresh board clock, and the checks). */
export function resetDarkroom() { S = fresh(); rewind() }
/** Whether the frames are the visitor's (the host keeps them on the main thread) rather than the attract loop's. */
const touched = () => S.own || roll().length > 0

/** The visitor takes the tray where the attract loop has it at board time t (no jump). */
function own(t: number, rm: boolean) {
  if (S.own) return
  S.own = true
  const lt = rm ? STILL : loopTime(t), n = rm ? 0 : sheetNo(t), p = printFor(n), t0 = rm ? 0 : startOf(n)
  S.base = t0; S.seq = n; S.printed = p.shot; S.A = rockAt(lt); S.dir = 0
  S.sheet = { t0, lift: !rm && lt >= LIFT ? t0 + LIFT : null, print: p.print, frame: p.frame, dev: attractDev(lt) }
  S.prev = { t0: t0 - SEG, lift: t0 - SEG + LIFT, print: p.print, frame: p.frame, dev: attractDev(LIFT) }
  S.lastT = t
}
/** The next sheet, starting in at board time t0: the newest frame on the roll if it isn't printed yet, else the next scene. */
function nextSheet(t0: number): Sheet {
  const shot = lastBefore(t0)
  if (shot && shot.t > S.printed) { S.printed = shot.t; return { t0, lift: null, print: { scene: shot.scene, blur: blurOf(shot.d) }, frame: shot.frame, dev: { u: 0, spread: 0, rate: R0 } } }
  S.seq++
  const k = S.seq % 2
  return { t0, lift: null, print: { scene: k, blur: 0 }, frame: 7 + k, dev: { u: 0, spread: 0, rate: R0 } }
}
/** The arrows or a drag rocked the tray (`dir`: the slosh's heading), by `amount` (a key press is .45). */
function rock(t: number, rm: boolean, amount: number, dir: number, ring: Ring | null) {
  own(t, rm)
  if (rm) { S.stage = Math.max(0, Math.min(STAGES.length - 1, S.stage + (Math.abs(dir) <= Math.PI / 2 ? 1 : -1))); return }
  S.A = Math.min(1, S.A + amount); S.dir = dir
  if (ring) S.rings.push(ring)
}
/** A tap or Enter: lift the print (once it lies in the tray); under reduced motion the next tap brings a fresh sheet. */
function lift(t: number, rm: boolean) {
  own(t, rm)
  const sh = S.sheet!
  if (rm) { if (!S.up) S.up = true; else { S.up = false; S.stage = 0; S.prev = sh; S.sheet = nextSheet(t) } return }
  if (sh.lift === null && t - sh.t0 >= IN) sh.lift = t
}

const TRAY_BOX: [number, number, number, number] = [2, 10, 140, 122]
const inTray = (x: number, y: number) => x >= TRAY_BOX[0] && x <= TRAY_BOX[0] + TRAY_BOX[2] && y >= TRAY_BOX[1] && y <= TRAY_BOX[1] + TRAY_BOX[3]
const IN_WORKER = typeof (globalThis as { WorkerGlobalScope?: unknown }).WorkerGlobalScope !== 'undefined'
function input(ctx: WidgetContext, rm: boolean) {
  const t = ctx.t, d = ctx.data
  if (!rm) {
    // a t = 0 call while the clock runs is a probe (a new form's first frame): it leaves the visitor's state alone
    if (t === 0 && S.lastT > .5) return
    // time going back: a fresh board clock or a real scrub starts over; a frame a little behind (X-ray) changes nothing
    if (t < S.lastT - .5) { if (t < 1 || t < S.lastT - 1.5) { const { rock: r, held: h } = S; resetDarkroom(); Object.assign(S, { rock: r, held: h }) } else return }
  }
  // the arrows on the tray: each press turns the crank a step either way
  const rv = d.rock ?? 0, dv = ((rv - S.rock + 1.5) % 1) - .5
  if (Math.abs(dv) > 1e-6) rock(t, rm, .45, dv > 0 ? 0 : Math.PI, rm ? null : { x: dv > 0 ? 12 : 131, y: 71, t0: t, a: .9 })
  S.rock = rv
  const seen = new Set<number | string>(), quick = (s: Touch) => !rm && s.moved <= 2 && t - s.t0 < .5
  for (const p of ctx.pointers ?? []) {
    seen.add(p.id)
    if (p.down && !p.up) {
      let s = S.touches.get(p.id)
      if (!s) S.touches.set(p.id, (s = { t0: t, moved: 0, lx: p.x, ly: p.y, key: `${p.id}:${p.tDown}` }))
      const dx = p.x - s.lx, dy = p.y - s.ly, step = Math.sqrt(dx * dx + dy * dy)
      s.moved += step
      if (s.moved > 2 && step > 0) {
        if (rm) { S.dragged = true; S.drag += step; while (S.drag >= 18) { S.drag -= 18; rock(t, rm, 0, 0, null) } }
        else {
          const ring = t - S.lastRing > .09 ? { x: p.x, y: p.y, t0: t, a: Math.min(1.1, .35 + step * .08) } : null
          if (ring) S.lastRing = t
          rock(t, rm, Math.min(.5, step * .03), datan2(dy, dx), ring)
        }
      }
      s.lx = p.x; s.ly = p.y
      continue
    }
    const s = S.touches.get(p.id), key = `${p.id}:${p.tDown}`
    if (s) { if (quick(s)) lift(t, rm); S.touches.delete(p.id); S.taps.add(key) }
    // a tap that went down and up between two frames
    else if (!rm && p.up && p.tUp - p.tDown < .5 && !S.taps.has(key) && inTray(p.x, p.y)) { lift(t, rm); S.taps.add(key) }
  }
  for (const [id, s] of S.touches) if (!seen.has(id)) { if (quick(s)) lift(t, rm); S.touches.delete(id); S.taps.add(s.key) }
  if (S.taps.size > 32) S.taps.clear()
  // Enter / Space on the tray. On the clock, a key press only (a pointer press already tapped); in a still the press
  // counts as it ends, unless it dragged (a drag steps the stages there)
  const on = (d.lift ?? 0) >= .5, mine = ctx.focus === 'lift' || ctx.pressed === 'lift'
  if (!rm && on && !S.held && mine && !(ctx.pointers ?? []).some(p => p.down || t - p.tDown < .35)) lift(t, rm)
  if (rm) {
    if (on && !S.held) { S.armed = mine; S.dragged = false }
    if (!on && S.held && S.armed && !S.dragged) lift(t, rm)
  }
  S.held = on
  if (!rm && S.own) step(t)
}
/** The clock moved on to t: agitation fades, the developer works, a lifted sheet makes way for the next. */
function step(t: number) {
  const dt = Math.max(0, Math.min(.1, t - S.lastT)), sh = S.sheet!
  S.A *= dexp(-dt / 1.2)
  if (sh.lift === null && t - sh.t0 > DEV0) {
    const r = R0 * rateOf(S.A)
    sh.dev = { u: sh.dev.u + r * dt, spread: sh.dev.spread + r * unevenOf(S.A) * dt, rate: r }
  }
  if (sh.lift !== null && t >= sh.lift + NEXT) { S.prev = sh; S.sheet = nextSheet(sh.lift + NEXT) }
  S.rings = S.rings.filter(r => t - r.t0 < 4.5)
  S.lastT = t
}

// ── a frame ───────────────────────────────────────────────────────────────────
/** What a frame shows: the tray view, the sheet's developer and print, the timer (s in the developer) and the stage. */
export interface Shot { view: View; dev: Dev; print: PrintKey | null; frame: number; timer: number; stage: string }
const sheetBuf = new Float32Array(SW * SH)
const stageOf = (pose: Pose | null, u: number, since: number) =>
  !pose ? 'NEXT SHEET' : pose.lift > 0 ? 'LIFTED' : since < WET ? 'NEW SHEET' : u < .03 ? 'WAITING' : u < .3 ? 'SHADOWS' : u < .6 ? 'MID-TONES' : u < .93 ? 'HIGHLIGHTS' : u < FOG_START ? 'DONE' : 'FOGGING'
/** The frame at board time t (a pure function of t and the state; it changes nothing). */
export function shotAt(ctx: WidgetContext): Shot {
  const rm = !!ctx.reducedMotion
  let t: number, sh: Sheet, prev: Sheet | null, slosh: number, dir: number, rings: Ring[], dev: Dev, toNext = Infinity, base: number
  if (rm) {
    const lt = STILL, own = S.own ? S.sheet! : null
    t = lt; base = 0; prev = null; slosh = .45 * rockAt(lt); dir = 0; rings = []
    const p = own ? { print: own.print, frame: own.frame } : printFor(0)
    const u = STAGES[own ? S.stage : STILL_STAGE]
    dev = own ? { u, spread: .06, rate: R0 } : attractDev(lt)
    sh = { t0: 0, lift: own && S.up ? lt - 1.6 : null, print: p.print, frame: p.frame, dev }
    const since = own ? timeFor(u) : lt
    return frameOf(t, sh, { t: lt, slosh, dir, rings }, dev, since - WET, toNext)
  }
  if (S.own) {
    t = ctx.t; base = S.base; sh = S.sheet!; prev = S.prev; slosh = .45 * S.A; dir = S.dir; rings = S.rings; dev = sh.dev
    if (sh.lift !== null) toNext = sh.lift + NEXT - t
  } else {
    const lt = loopTime(ctx.t), n = sheetNo(ctx.t), p = printFor(n), q = printFor(n - 1)
    t = lt; base = 0; dev = attractDev(lt); slosh = .45 * rockAt(lt); dir = 0; rings = []; toNext = SEG - lt
    sh = { t0: 0, lift: LIFT, print: p.print, frame: p.frame, dev }
    prev = { t0: -SEG, lift: LIFT - SEG, print: q.print, frame: q.frame, dev: attractDev(LIFT) }
  }
  const all = [...sheetRings(sh.t0, sh.lift), ...(prev ? sheetRings(prev.t0, prev.lift) : []), ...rings].filter(r => t >= r.t0).map(r => ({ ...r, t0: r.t0 - base }))
  const timer = (sh.lift !== null && t >= sh.lift ? sh.lift : t) - sh.t0 - WET
  return frameOf(t, sh, { t: t - base, slosh, dir, rings: all }, dev, timer, toNext)
}
function frameOf(t: number, sh: Sheet, waves: View['waves'], dev: Dev, timer: number, toNext: number): Shot {
  const since = t - sh.t0, up = sh.lift === null ? null : t - sh.lift, pose = poseAt(since, up)
  if (pose) develop(sh.print, dev, sheetBuf)
  const view: View = { sheet: pose ? sheetBuf : null, pose: pose ?? REST, waves, tongs: tongsAt(since, up, toNext) }
  return { view, dev, print: pose ? sh.print : null, frame: sh.frame, timer: Math.max(0, timer), stage: stageOf(pose, dev.u, since) }
}

const val = new Float32Array(L * L), ton = new Int8Array(L * L), tix = new Int8Array(L * L).fill(-1)
const TONES: readonly (Tone | undefined)[] = [undefined, 'faint', 'mid', 'idle', 'value', 'activeDim', 'active']
/** Each tone's index in the frame's palette (the sampler reads `tix` instead of calling `toneOf` per cell). */
const TONE_IDX = new Int8Array(TONES.map(t => (t ? toneIndex(t, 0) : -1)))
const at = (u: number, v: number) => Math.round(v * (L - 1)) * L + Math.round(u * (L - 1))
const trayField: Field = (u, v) => val[at(u, v)]
trayField.cells = { cols: L, rows: L, data: val, tones: tix }
const trayTone = (_: number, u: number, v: number) => TONES[ton[at(u, v)]]
const clockText = (s: number) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`
/** The footer's row. */
const FOOT = 135

export function darkroomLayers(ctx: WidgetContext): Layer[] {
  const rm = !!ctx.reducedMotion
  if (!pureDraw(ctx) && !IN_WORKER) input(ctx, rm)
  const shot = shotAt(ctx)
  // the next sheet's print bakes a slice a frame, so its first frame finds it ready
  if (!rm) bakeStep(printFor(sheetNo(ctx.t) + 1).print)
  paintTray(shot.view, val, ton)
  for (let i = 0; i < tix.length; i++) tix[i] = TONE_IDX[ton[i]]
  const clock = rm ? 0 : ctx.t
  return [
    layer(T.text(shot.stage, 143, 0, { align: 'right' }), 'mid'),
    { field: trayField, lattice: K, toneOf: trayTone },
    layer(T.text('DEV', 3, FOOT), 'idle'),
    layer(T.text(clockText(shot.timer), 24, FOOT), 'value'),
    layer(T.text(`FRAME ${String(shot.frame).padStart(2, '0')}`, 141, FOOT, { align: 'right' }), 'idle'),
    ...(ui(ctx, 'rock').focus || ui(ctx, 'lift').focus ? [marching(rr(TRAY_BOX[0] - 1, TRAY_BOX[1] - 1, TRAY_BOX[2] + 2, TRAY_BOX[3] + 2, 8), clock, 0)] : []),
  ]
}

export const darkroomControls: Control[] = [
  { key: 'rock', kind: 'crank', min: 0, max: 1, step: .125, wrap: true, perTurn: 1, box: TRAY_BOX, label: 'Tray: the arrow keys rock it', valueText: () => 'rocking' },
  { key: 'lift', kind: 'button', gesture: 'surface', box: TRAY_BOX, label: 'Darkroom tray: drag to rock it, tap or press Enter to lift the print out' },
]
/** How far the warm-up has run the frame's own code: 0 not yet, 1 tables, 2 the tray's table, 3 a frame painted. */
let warmed = 0
/**
 * The prints the first frame shows, baked in slices before it (`prepare`, #794), then the frame's code run once a slice
 * at a time (the tables, the tray's table, a frame painted into the buffers the next draw overwrites), so the first
 * live frame on the main thread runs warm: cold, it was the page's longest task. Skipping it draws the same frame.
 */
export function prepareDarkroom(_data: Record<string, number>, rm: boolean, at?: () => number): WarmRunner | undefined {
  const want = () => {
    if (S.own && S.sheet) return [S.sheet.print]
    const n = rm ? 0 : sheetNo(at?.() ?? 0)
    return [printFor(n).print, printFor(n + 1).print]
  }
  if (want().every(isBaked) && warmed === 3) return undefined
  const next = () => want().find(p => !isBaked(p))
  return runWarm(() => {
    // bake slices for up to 4 ms a task; the frame's code runs cold, so each of its steps gets a task to itself
    const end = performance.now() + 4
    let baked = false
    for (let p = next(); p; p = next()) { bakeStep(p); baked = true; if (performance.now() >= end) return true }
    if (baked) return warmed < 3
    if (warmed === 0) warmTables()
    else if (warmed === 1) warmTray()
    else if (warmed === 2) paintTray(shotAt({ t: at?.() ?? 0, data: {}, reducedMotion: rm }).view, val, ton)
    else return false
    return ++warmed < 3
  })
}
export const opticsDarkroom: WidgetPreset = {
  id: 'optics-darkroom', name: 'Darkroom', label: 'DARKROOM', group: 'photo', chrome: 'dots', grid: TILE, inset: 'dark', animated: true,
  style: { ...tileStyle, sizeMin: 0, sizeMax: 1.05, quantizeSteps: 0, opacityMode: 'constant' },
  defaults: { rock: 0, lift: 0 },
  controls: darkroomControls,
  prepare: prepareDarkroom,
  localState: touched,
  layers: darkroomLayers,
}
/** The board's darkroom cards (the worker build's stub holds the same card). */
export const darkroomCards: WidgetPreset[] = [opticsDarkroom]
/** The visitor's state, for the checks. */
export const darkroomState = () => ({ own: S.own, sheet: S.sheet && { ...S.sheet, dev: { ...S.sheet.dev } }, A: S.A, stage: S.stage, up: S.up, rings: S.rings.length })
export { DONE, keyOf }

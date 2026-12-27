/**
 * WORLD · PLANISPHERE (#914): tonight's sky as a star wheel. A disc of real stars turns under a metal cover whose oval
 * window is cut for one latitude; the hour ring is printed on the cover and the date ring on the disc's rim, and the
 * disc turns with the clock (one turn a sidereal day), so the window always shows the sky above the visitor now. The
 * sky is `./world-stars-sky.ts`, the raster `./world-stars-paint.ts`, the marks and type `./world-stars-marks.ts`.
 *
 * The one red is the now mark on the hour ring. On open the disc spins from noon to now (not under reduced motion).
 *
 * Input. Drag anywhere on the planisphere to turn the disc through time; the time and date follow. Let go and after
 * 5 s it eases back to now. Tap a star for its name. Keys: on the time control the arrows step an hour, Shift with
 * the arrows a day; on the sky control the arrows move a cursor that names the star nearest it.
 *
 * The visitor's time offset and picked star are card state on the main thread. While nobody has touched them the
 * frames are a pure function of t and the clock, which the sampling worker draws (`localState`, #794); its copy never
 * reads input. A pure draw (X-ray, exports, `describe()`, goldens) draws the state as it stands and changes nothing.
 */
import type { Control } from '../../engine/context'
import { HOUR, MINUTE } from '../../engine/astro/calendar'
import { frameMemo } from '../../engine/sampler/repeat'
import type { Layer } from '../../engine/types'
import { asLabel, layer, pureDraw, type WidgetContext, type WidgetPreset } from '../types'
import { circle, marching } from '../dot-controls'
import { warmSlices } from '../slices'
import { T, frameLayers, type Drawn, type Model } from './world-stars-marks'
import { paintBuilt, paintStep } from './world-stars-paint'
import { CX, CY, RD, offsetAt, place, stars } from './world-stars-sky'
import { tile, utcNow } from './world-kit'

const TAU = 2 * Math.PI
/** A sidereal day in hours: a full turn of the disc. */
export const SIDEREAL = 23.9344696
/** Seconds after the last input before the disc eases back to now; the open spin's length; how long a name stays. */
export const HOLD = 5, SPIN = 2.4, NAME_HOLD = 8
/** The sky pad's box: the whole planisphere (card cells). Its default point sits in the window. */
export const PAD: [number, number, number, number] = [CX - RD, CY - RD, 2 * RD, 2 * RD]
const HOME = { sx: .5, sy: .37 }
/** A tap: the pointer moved less than this (cells) from where it went down. Taps find a star within `TAP_R`, keys within `KEY_R`. */
const TAP_MOVE = 2.5, TAP_R = 6, KEY_R = 14
const padPoint = (sx: number, sy: number): [number, number] => [PAD[0] + sx * PAD[2], PAD[1] + PAD[3] - sy * PAD[3]]

// ── state ─────────────────────────────────────────────────────────────────────
/**
 * `off`: hours the visitor has turned the disc from now. `seenHr`, `seenSky`: the controls' last values (from the
 * defaults, so the first input after worker-drawn frames counts). `lastIn` / `lastWall`: board time and wall time of
 * the last input (a still has no clock). `press`: the sky pad's press in progress. `pick` / `pickAt` / `pickWall`: the
 * star named and when. `cursor`: the keyboard cursor is showing. `lastT`: the last clocked frame.
 */
const fresh = () => ({ off: 0, seenHr: 0, seenSky: `${HOME.sx},${HOME.sy}`, lastIn: -Infinity, lastWall: -Infinity, press: null as null | { x0: number; y0: number; ang: number; moved: number }, pick: -1, pickAt: -Infinity, pickWall: -Infinity, cursor: false, lastT: -Infinity })
const S = fresh()
/** Forget the visitor (a fresh board clock, and the checks). */
export function resetStars() { Object.assign(S, fresh()); drawn = []; drawnFor = NaN }
/** Whether the frames differ from the clock's own (`localState`): the worker draws them until then. */
const touched = () => S.off !== 0 || S.pick >= 0 || S.cursor || S.press !== null
const IN_WORKER = typeof (globalThis as { WorkerGlobalScope?: unknown }).WorkerGlobalScope !== 'undefined'
/** Stars drawn on the last frame this thread drew, and the instant it showed (taps look them up). */
let drawn: Drawn[] = [], drawnFor = NaN

/** The star nearest a card point within `within` cells, among the stars at instant `shown`. */
function nearest(x: number, y: number, within: number, shown: number): number {
  // the worker drew every frame so far, or this thread's last frame is old: the stars where they stand now
  if (!(Math.abs(shown - drawnFor) < 30_000)) { drawn = frameAt(shown, -1, null).drawn; drawnFor = shown }
  let best = -1, bd = within * within
  for (const d of drawn) { const q = (d.x - x) ** 2 + (d.y - y) ** 2; if (q < bd) { bd = q; best = d.i } }
  return best
}
function pickAt(x: number, y: number, within: number, t: number, clear: boolean, still: boolean) {
  const i = nearest(x, y, within, shownAt(t, still))
  if (i >= 0 || clear) { S.pick = i; S.pickAt = t; S.pickWall = Date.now() }
}
const angleOf = (x: number, y: number) => Math.atan2(y - CY, x - CX)

function input(ctx: WidgetContext, still: boolean) {
  const t = still ? 0 : ctx.t, d = ctx.data
  if (!still) {
    // a t = 0 call while the clock runs is a probe (a new form's first frame): it leaves the visitor's state alone
    if (t === 0 && S.lastT > .5) return
    // time going back: a fresh board clock or a real scrub starts over; a frame a little behind (X-ray) changes nothing
    // (the controls keep their values: what they hold now is where the visitor starts from, not a move)
    if (t < S.lastT - .5) {
      if (t < 1 || t < S.lastT - 1.5) { resetStars(); S.seenHr = d.hr ?? 0; S.seenSky = `${d.sx ?? HOME.sx},${d.sy ?? HOME.sy}` }
      else return
    }
  }
  const now = Date.now(), touch = () => { S.lastIn = t; S.lastWall = now }
  // the time control: arrows step an hour, Shift with the arrows a day
  const hr = d.hr ?? 0
  if (hr !== S.seenHr) { S.off += hr - S.seenHr; S.seenHr = hr; touch() }
  // the sky pad: a drag turns the disc by the angle the pointer sweeps round the pole; a tap names a star
  const sx = d.sx ?? HOME.sx, sy = d.sy ?? HOME.sy, key = `${sx},${sy}`, [px, py] = padPoint(sx, sy), held = ctx.pressed === 'sx'
  const south = place().south
  if (held) {
    if (!S.press) S.press = { x0: px, y0: py, ang: angleOf(px, py), moved: 0 }
    else {
      S.press.moved = Math.max(S.press.moved, Math.hypot(px - S.press.x0, py - S.press.y0))
      // the sky turns counterclockwise as time goes on in the north, clockwise in the south; near the pole the angle means
      // nothing. Until the press has moved like a drag it may be a tap: the angle it swept so far counts once it does.
      if (S.press.moved >= TAP_MOVE && Math.hypot(px - CX, py - CY) > 4) {
        const a = angleOf(px, py)
        let da = a - S.press.ang
        if (da > Math.PI) da -= TAU; else if (da < -Math.PI) da += TAU
        S.press.ang = a
        S.off += ((south ? 1 : -1) * da * SIDEREAL) / TAU
      }
    }
    S.cursor = false
    touch()
  } else if (S.press) {
    if (S.press.moved < TAP_MOVE) pickAt(S.press.x0, S.press.y0, TAP_R, t, true, still)
    S.press = null
    touch()
  } else if (key !== S.seenSky) {
    // the pad moved with no press seen: a tap quicker than a frame, or the arrow keys on the focused pad (a cursor)
    const keys = ctx.focus === 'sx'
    pickAt(px, py, keys ? KEY_R : TAP_R, t, !keys, still)
    S.cursor = keys
    touch()
  }
  S.seenSky = key
  if (ctx.focus !== 'sx') S.cursor = false
  // let go: after HOLD s the disc eases back to now; whole sidereal days drop at once (the sky is the same), the rest turns
  const idle = still ? (now - S.lastWall) / 1000 : t - S.lastIn
  if (!held && S.off !== 0 && idle > HOLD) {
    S.off -= Math.round(S.off / SIDEREAL) * SIDEREAL
    if (still) S.off = 0
    else { S.off *= Math.exp(-3 * Math.min(.1, Math.max(0, t - S.lastT))); if (Math.abs(S.off) < 1 / 120) S.off = 0 }
  }
  // a name stays NAME_HOLD s, and while the keyboard cursor shows
  if (S.pick >= 0 && !S.cursor && (still ? now - S.pickWall > NAME_HOLD * 1000 : t - S.pickAt > NAME_HOLD)) S.pick = -1
  if (!still) S.lastT = t
}

/** Hours from today's local noon to now (−12..12): the open spin starts there. */
function fromNoon(now: number): number {
  const local = now + offsetAt(now) * MINUTE, h = (((local % 86_400_000) + 86_400_000) % 86_400_000) / HOUR
  return h - 12
}
/** The open spin's offset at board time t: from noon to now, easing out. */
export function spinAt(t: number, now: number): number {
  if (!(t < SPIN)) return 0
  const k = 1 - Math.max(0, t) / SPIN
  return -fromNoon(now) * k * k * k
}
/** The instant the card shows at board time t: now, the visitor's offset and the open spin, on a 5 s step. */
export function shownAt(t: number, still: boolean, now = utcNow()): number {
  const h = S.off + (still ? 0 : spinAt(t, now))
  return Math.round((now + h * HOUR) / 5000) * 5000
}

const memo = frameMemo(), drawnOf = new WeakMap<Layer[], Drawn[]>()
/** The frame at instant `shown` (memoised while nothing it shows changes), and the stars it drew. */
function frameAt(shown: number, pick: number, cursor: [number, number] | null): { layers: Layer[]; drawn: Drawn[] } {
  const p = place(), now = utcNow()
  const m: Model = { p, shown, now: Math.floor(now / MINUTE) * MINUTE, offset: offsetAt(shown), dst: (offsetAt(now) - p.std) / 60, pick, cursor }
  const key = `${shown}|${m.now}|${pick}|${cursor}|${p.south}`
  const layers = memo(key, () => { const f = frameLayers(m); drawnOf.set(f.layers, f.drawn); return f.layers })
  return { layers, drawn: drawnOf.get(layers) ?? [] }
}
export function starsLayers(ctx: WidgetContext): Layer[] {
  const still = !!ctx.reducedMotion
  if (!pureDraw(ctx) && !IN_WORKER) input(ctx, still)
  const p = place(), shown = shownAt(ctx.t, still)
  const cursor = S.cursor ? padPoint(ctx.data.sx ?? HOME.sx, ctx.data.sy ?? HOME.sy) : null
  const f = frameAt(shown, S.pick, cursor), base = f.layers
  const focus = ctx.focus === 'hr', clock = still ? 0 : ctx.t
  // a pure draw leaves the stars a tap looks up alone
  if (!pureDraw(ctx)) { drawn = f.drawn; drawnFor = shown }
  const lat = `${Math.abs(p.lat)}°${p.south ? 'S' : 'N'}`
  return [
    ...base,
    // the latitude the window is cut for: a caption on the label row
    asLabel(layer(T.text(lat, 143, 0, { align: 'right' }), 'mid')),
    ...(focus ? [marching(circle(CX, CY, RD), clock, .8)] : []),
  ]
}

export const starsControls: Control[] = [
  {
    key: 'hr', kind: 'crank', box: PAD, perTurn: 24, keyStep: 1, shiftStep: 24, label: 'Time: the arrow keys step an hour, Shift with the arrows a day',
    valueText: () => timeText(),
  },
  {
    key: 'sx', keyY: 'sy', kind: 'xy', box: PAD, keyStep: .03, label: 'Sky: drag to turn the disc through time, tap a star for its name, or move the cursor with the arrow keys',
    valueText: (_v, _d, k) => (k === 'sx' && S.pick >= 0 ? stars()[S.pick].name : ''),
  },
]
/** The time the card shows, in words (the time control's value). */
function timeText(): string {
  const shown = shownAt(Infinity, true), d = new Date(shown)
  return d.toLocaleString('en-GB', { weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })
}

/** The warm-up before the first draw (`prepare`): the raster's tables and the Milky Way, in slices. */
export const prepareStars = () => (paintBuilt() ? undefined : warmSlices(paintStep))
export const worldStars: WidgetPreset = {
  id: 'world-stars', name: 'Planisphere', label: 'PLANISPHERE', group: 'composite', ...tile, inset: 'dark', clock: true, animated: true, fps: 24,
  defaults: { hr: 0, ...HOME },
  controls: starsControls,
  prepare: prepareStars,
  localState: touched,
  credit: [
    { by: ['David Nash'], title: 'HYG star database v4.0 (CC BY-SA 4.0)', source: 'https://github.com/astronexus/HYG-Database', note: 'positions, magnitudes and names of the brightest 221 stars; the table baked from it is shared under the same licence' },
    { by: ['Jean Meeus'], title: 'Astronomical Algorithms', source: 'https://en.wikipedia.org/wiki/Astronomical_Algorithms', note: 'sidereal time, altitude and galactic coordinates' },
  ],
  layers: starsLayers,
}
/** For the checks: the visitor's state. */
export const starsState = () => ({ off: S.off, pick: S.pick, cursor: S.cursor, pressing: S.press !== null })
export const drawnStars = () => drawn

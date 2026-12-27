/**
 * OPTICS · the darkroom's timeline (#917): where a sheet is, where the tongs are and what the developer is doing, as
 * a function of time since the sheet went in (and since it was lifted).
 *
 * One sheet (`SEG` s, one print a loop with nobody there): the tongs slide it in from the right (`IN`), the developer
 * reaches it (`WET`), nothing shows through the induction time (`IND`), then the shadows, the mid-tones and the
 * highlights come up while the tray is rocked three times (`STROKES`); the print is done by `DONE` and lifted at `LIFT`:
 * up out of the tray (`UP`), held over it while it drips (`HOLD`), and carried off to the right (`OFF`). The tray stands
 * empty till the next sheet. The developer's work `u` comes from its rate, which agitation raises: `R0` is set so the
 * attract loop's print reaches u = 1 at `DONE`.
 *
 * Pure: no engine-specific Math (`scripts/lib/detLint.ts`).
 */
import { smoothstep } from '../../engine/math'
import { SH, SW, type Dev } from './optics-darkroom-print'
import { sheetPoint, type Pose, type Ring, type Tongs } from './optics-darkroom-tray'

export const SEG = 24, IN = 1.2, WET = .35, IND = 2.4, DONE = 15.8, LIFT = 18.6, UP = 1.1, HOLD = 2.3, OFF = 1.1
/** Developer starts work this long after the sheet starts in; the next sheet starts this long after a lift. */
export const DEV0 = WET + IND, NEXT = SEG - LIFT
/** The board clock's 0 is this far into a sheet: the first thing drawn is a picture coming up, never an empty tray. */
export const LEAD = 9
/** The sheet lying in the tray. */
export const REST: Pose = { x: 72, y: 71, rot: -.035, scale: 1, lift: 0 }
/** The tongs at rest: lying across the near right corner of the rim, tips in the developer. */
export const TONGS_REST = { x: 111, y: 115 }

/** The attract loop's rocking: three strokes, agitation 0 to 1. */
export const STROKES = [4.4, 8.8, 13.2]
export const rockAt = (s: number) => STROKES.reduce((a, c) => Math.max(a, 1 - smoothstep(0, 1.6, Math.abs(s - c))), 0)
/** The developer's rate (in units of R0) and how uneven it works (the mottle's weight) at agitation A. */
export const rateOf = (A: number) => .7 + .9 * A
export const unevenOf = (A: number) => .5 - .36 * A
const DT = .02, NT = Math.round(SEG / DT)
const UT = new Float32Array(NT + 1), ST = new Float32Array(NT + 1)
/** R0: the attract loop's print reaches u = 1 at DONE. */
export const R0 = (() => {
  let a = 0
  for (let s = DEV0; s < DONE; s += DT) a += rateOf(rockAt(s + DT / 2)) * DT
  return 1 / a
})()
{
  let u = 0, sp = 0
  for (let k = 1; k <= NT; k++) {
    const s = k * DT, A = rockAt(s - DT / 2)
    if (s > DEV0 && s <= LIFT) { const r = R0 * rateOf(A) * DT; u += r; sp += r * unevenOf(A) }
    UT[k] = u; ST[k] = sp
  }
}
/** The attract sheet's developer s seconds after it started in (held from the lift on). */
export function attractDev(s: number): Dev {
  const k = Math.max(0, Math.min(NT, Math.round(s / DT)))
  return { u: UT[k], spread: ST[k], rate: R0 * rateOf(rockAt(Math.min(s, LIFT))) }
}
/** The attract loop time at which its developer has done u (the reduced-motion stages' timer). */
export function timeFor(u: number): number {
  for (let k = 0; k <= NT; k++) if (UT[k] >= u) return k * DT
  return LIFT
}

const easeOut = (k: number) => 1 - (1 - k) * (1 - k) * (1 - k)
const easeIn = (k: number) => k * k * k
/** The sheet's pose `since` s after it started in, `up` s after its lift (null before): null once it is off the card. */
export function poseAt(since: number, up: number | null): Pose | null {
  if (since < 0) return null
  if (since < IN) { const k = 1 - easeOut(since / IN); return { x: REST.x + 138 * k, y: REST.y + 5 * k, rot: REST.rot + .09 * k, scale: 1, lift: 0 } }
  if (up === null || up < 0) return REST
  if (up < UP + HOLD) {
    const k = smoothstep(0, UP, up), sway = .4 * smoothstep(UP, UP + .6, up) * (1 - smoothstep(UP + HOLD - .5, UP + HOLD, up))
    return { x: REST.x - 3 * k, y: REST.y - 4 * k + sway, rot: REST.rot - .025 * k, scale: 1 + .07 * k, lift: k }
  }
  const k = (up - UP - HOLD) / OFF
  if (k >= 1) return null
  const e = easeIn(k)
  return { x: REST.x - 3 + 150 * e, y: REST.y - 4 + 8 * e, rot: REST.rot - .025 + .06 * e, scale: 1.07, lift: 1 }
}
/** The corner of the sheet the tongs grip (near right), under pose p. */
const corner = (p: Pose) => sheetPoint(p, SW / 2 - 4, SH / 2 - 4)
const lerp = (a: { x: number; y: number }, b: [number, number], k: number) => ({ x: a.x + (b[0] - a.x) * k, y: a.y + (b[1] - a.y) * k })
/**
 * The tongs `since` s after the sheet started in, `up` after its lift, `toNext` s before the next sheet starts in
 * (Infinity when unknown): gripping the corner while they carry the sheet, back on the rim while it develops.
 */
export function tongsAt(since: number, up: number | null, toNext: number): Tongs {
  const p = poseAt(since, up)
  if (toNext < .7) { const k = smoothstep(0, 1, 1 - toNext / .7); return { ...lerp(TONGS_REST, corner(poseAt(0, null)!), k), grip: false } }
  if (p && since < IN) { const [x, y] = corner(p); return { x, y, grip: true } }
  if (p && since < IN + .6 && (up === null || up < -.7)) return { ...lerp(TONGS_REST, corner(REST), 1 - smoothstep(0, 1, (since - IN) / .6)), grip: false }
  if (up === null || up < -.7) return { ...TONGS_REST, grip: false }
  if (up < 0) return { ...lerp(TONGS_REST, corner(REST), smoothstep(0, 1, (up + .7) / .7)), grip: false }
  if (p) { const [x, y] = corner(p); return { x, y, grip: true } }
  const k = smoothstep(0, 1, (up - UP - HOLD - OFF) / .8)
  return { ...lerp({ x: REST.x - 3 + 150 + SW / 2, y: REST.y + SH / 2 }, [TONGS_REST.x, TONGS_REST.y], k), grip: false }
}
/** The rings a sheet sends over the developer: going in, settling, lifted out, and its drips, at board time. */
export function sheetRings(t0: number, lift: number | null): Ring[] {
  const r: Ring[] = [{ x: 126, y: 76, t0: t0 + .25, a: 1 }, { x: 40, y: 72, t0: t0 + 1.05, a: .55 }]
  if (lift !== null) {
    r.push({ x: REST.x, y: REST.y, t0: lift + .15, a: 1.1 })
    const drips: [number, number][] = [[.9, 58], [1.4, 97], [2, 75], [2.5, 110], [3, 64]]
    for (const [dt, x] of drips) r.push({ x, y: 114, t0: lift + dt, a: .45 })
  }
  return r
}

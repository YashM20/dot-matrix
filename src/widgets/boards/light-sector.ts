/**
 * LIGHT · SECTOR LIGHT (#533): a lighthouse on a headland at night, its beams turning through sea mist, with a red
 * sector over a shoal and a small boat in the bay. The scene is `./light-sector-scene.ts`, the bitmaps
 * `./light-sector-props.ts`.
 *
 * The light turns and flashes a real character: the lens has two panels back to back, each sending a group of beams
 * a few degrees apart, and turns once every two periods, so an observer sees a group's flashes once a period
 * (FL(2) 10S: two flashes every 10 s). Most of the turn one group or the other lies across the sky as a long cone of
 * lit mist; the flash is the short moment a beam swings toward the viewer: the cone turns short, wide and bright and
 * the lamp blooms. The one red is the sector:
 * the swell crests whose bearing from the light falls in the red arc. When the boat is inside it, the lamp glows red
 * too, since that is what the boat would see.
 *
 * Nobody playing: an attract loop (`LOOP` s, a pure function of t, so goldens hold): the light turns FL(2) 10S and the
 * boat cruises a slow ellipse across the bay, in and out of the red arc, riding the swell. Input: drag the boat round
 * the bay (or the arrow keys on the bay), tap the lantern (or Space / Enter on it) for the next flash pattern. The
 * boat glides to where it is sent. Reduced motion: the beam holds still at the picked heading; input still moves the
 * boat and the pattern, frame by frame.
 *
 * The boat and the pattern are card state on the main thread. While nobody has touched them the card's frames are the
 * attract loop, which the sampling worker draws (#794, as the desk tools and the arcade games do): `localState` says
 * when the visitor's boat or pattern differs from it, and the host keeps the frames here from then on. The worker's copy
 * never reads input, so it never moves that state. Only the host's own frames do (`pureDraw` is false for them). A pure
 * draw on its own clock, a video export or the wallpaper maker counting from t = 0, X-ray, draws the visitor's boat and
 * flash pattern as they stand and changes nothing, so it can't wipe them.
 */
import type { Control } from '../../engine/context'
import type { Layer } from '../../engine/types'
import { TILE, layer, layoutFor, pureDraw, tileStyle, type WidgetContext, type WidgetPreset } from '../types'
import { marching, rr, ui } from '../dot-controls'
import { warmSlices, type WarmRunner } from '../slices'
import { TO_VIEWER, angDiff, paint, sceneBuilt, sceneLayers, sceneStep } from './light-sector-scene'
import { TX } from './light-sector-props'

const T = layoutFor(TILE), DEG = Math.PI / 180, TAU = 2 * Math.PI
/** Flash characters: the chart text, beams in a group, the angle between them, the period (s): a group passes once. */
export const PATTERNS = [
  { text: 'FL(2) 10S', n: 2, gap: 24 * DEG, turn: 10 },
  { text: 'FL 5S', n: 1, gap: 0, turn: 5 },
  { text: 'FL(3) 15S', n: 3, gap: 18 * DEG, turn: 15 },
] as const
/** Lens panels, back to back: the lens turns once every PANELS periods. */
export const PANELS = 2
/**
 * The attract loop (s): one turn of FL(2) 10S and one lap of the boat. The heading at t = 0, and the still's: both
 * side-on, so the cone lies across the sky (the goldens and the reduced-motion still catch it there).
 */
export const LOOP = 20, H0 = 62 * DEG, STILL_H = 62 * DEG
/** The boat's waterline range (lattice cells): the bay between the headland's foot and the card's edges. */
export const BAY = { x0: 13, x1: 59, y0: 56, y1: 70 }
/** The boat's default spot (the xy pad's defaults) and its attract lap round the bay. */
const HOME = { bx: .3, by: .45 }
const lap = (t: number): [number, number] => { const a = (TAU * t) / LOOP; return [44 + 14 * Math.sin(a), 63.5 + 2.5 * Math.cos(a)] }
/** Swell under the boat: a bob (cells) and a pitch (radians), both a pure function of t. */
const ride = (t: number): [number, number] => [.4 * Math.sin((TAU * t) / 2.6), .035 * Math.sin((TAU * t) / 2.6 + 1.1)]
const toBay = (bx: number, by: number): [number, number] => [BAY.x0 + bx * (BAY.x1 - BAY.x0), BAY.y1 - by * (BAY.y1 - BAY.y0)]

// ── state ─────────────────────────────────────────────────────────────────────
/**
 * `own`: the visitor has the boat (it glides to the pad's values from where it was). `pos`: where the boat is.
 * `pattern`, `h0`, `t0`: the flash character and the heading it took over at board time t0 (no jump on a switch).
 * `held`: the lantern button's last value (a press is its rising edge). `lastT`: the last clocked frame. `seen`: the pad's
 * last values. It starts at the defaults: the worker may draw every frame before the first tap, so that tap can be the
 * first frame here.
 */
const REST = `${HOME.bx},${HOME.by}`
const S = { own: false, pos: [0, 0] as [number, number], pattern: 0, h0: H0, t0: 0, held: false, lastT: -Infinity, seen: REST }
/** Forget the visitor (a fresh board clock, and the checks). */
export function resetSector() { Object.assign(S, { own: false, pos: [0, 0], pattern: 0, h0: H0, t0: 0, held: false, lastT: -Infinity, seen: REST }) }
/** The heading of the group's first beam at board time t. */
const headingAt = (t: number) => S.h0 + (TAU * (t - S.t0)) / (PANELS * PATTERNS[S.pattern].turn)

/** Whether the visitor's boat or pattern differs from the attract loop's, which the worker draws (`localState`). */
const touched = () => S.own || S.pattern !== 0 || S.h0 !== H0 || S.t0 !== 0
const IN_WORKER = typeof (globalThis as { WorkerGlobalScope?: unknown }).WorkerGlobalScope !== 'undefined'
function input(ctx: WidgetContext, still: boolean) {
  const t = ctx.t, d = ctx.data, pad = `${d.bx ?? HOME.bx},${d.by ?? HOME.by}`
  if (!still) {
    // a t = 0 call while the clock runs is a probe (a new form's first frame): it leaves the visitor's state alone
    if (t === 0 && S.lastT > .5) return
    // time going back: a fresh board clock (it starts near 0) or a real scrub (more than 1.5 s back) starts over; a
    // frame a little behind is a stale one (the X-ray inspector redraws at a t up to a second old) and changes nothing
    if (t < S.lastT - .5) { if (t < 1 || t < S.lastT - 1.5) { resetSector(); S.seen = pad } else return }
  }
  // the pad moved (a drag or the arrow keys): the visitor takes the boat from where it is now. That is where the last
  // frame drew it, unless the worker drew the frames since this thread's last (the clock moved on): then where it is at t
  if (!S.own && pad !== S.seen) { S.own = true; S.pos = still ? toBay(d.bx, d.by) : lap(t - S.lastT < .25 ? S.lastT : t) }
  S.seen = pad
  // the lantern: a press is the button's rising edge, while the lantern has the press or the focus (a caller drawing
  // the card with its defaults, an export or the page's stats, never counts as one)
  const on = (d.lamp ?? 0) >= .5, mine = ctx.pressed === 'lamp' || ctx.focus === 'lamp'
  if (on && !S.held && mine) {
    const h = still ? S.h0 : headingAt(t)
    S.pattern = (S.pattern + 1) % PATTERNS.length; S.h0 = h; S.t0 = t
  }
  S.held = on
  if (S.own) {
    const target = toBay(d.bx, d.by), dt = still ? Infinity : Math.max(0, Math.min(.1, t - S.lastT)), k = 1 - Math.exp(-4 * dt)
    S.pos = [S.pos[0] + (target[0] - S.pos[0]) * k, S.pos[1] + (target[1] - S.pos[1]) * k]
  }
  if (!still) S.lastT = t
}

/** The beams' headings at board time t (the still holds STILL_H), and the glare toward the viewer. */
export function beamsAt(t: number, still: boolean): { beams: number[]; glare: number } {
  const p = PATTERNS[S.pattern], h = still ? STILL_H : headingAt(t), beams: number[] = []
  for (let q = 0; q < PANELS; q++) for (let k = 0; k < p.n; k++) beams.push((((h + (q * TAU) / PANELS - k * p.gap) % TAU) + TAU) % TAU)
  // each beam is its own flash: the glare is the brightest one, so a group's flashes stay apart
  const glare = beams.reduce((a, b) => Math.max(a, Math.exp(-((angDiff(b, TO_VIEWER) / .2) ** 2))), 0)
  return { beams, glare }
}

/** The lantern's box (card cells): the lighthouse head. The bay's box: where the boat's waterline can go. */
const LAMP_BOX: [number, number, number, number] = [2 * TX - 14, 14, 30, 26]
const BAY_BOX: [number, number, number, number] = [2 * BAY.x0, 2 * BAY.y0, 2 * (BAY.x1 - BAY.x0), 2 * (BAY.y1 - BAY.y0)]

/** The boat's waterline as last drawn (lattice cells), for the checks. */
let drawn: [number, number] = [0, 0]
export function sectorLayers(ctx: WidgetContext): Layer[] {
  const still = !!ctx.reducedMotion && !ctx.playing
  if (!pureDraw(ctx) && !IN_WORKER) input(ctx, still)
  const t = still ? 0 : ctx.t, [bob, pitch] = still ? [0, 0] : ride(t)
  const [bx, by] = S.own ? S.pos : still ? toBay(HOME.bx, HOME.by) : lap(t)
  const { beams, glare } = beamsAt(t, still)
  const s = { t, beams, glare, boat: [bx, by + bob] as [number, number], pitch }
  paint(s)
  drawn = s.boat
  const clock = still ? 0 : ctx.t
  return [
    layer(T.text(PATTERNS[S.pattern].text, 143, 0, { align: 'right' }), 'mid'),
    ...sceneLayers(s),
    ...(ui(ctx, 'lamp').focus ? [marching(rr(LAMP_BOX[0], LAMP_BOX[1], LAMP_BOX[2], LAMP_BOX[3], 4), clock, 0)] : []),
    ...(ui(ctx, 'bx').focus ? [marching(rr(BAY_BOX[0] - 12, BAY_BOX[1] - 22, BAY_BOX[2] + 24, BAY_BOX[3] + 24, 5), clock, 0)] : []),
  ]
}

export const sectorControls: Control[] = [
  {
    key: 'bx', keyY: 'by', kind: 'xy', box: BAY_BOX, step: .02, label: 'Boat: drag it round the bay, or steer with the arrow keys',
    valueText: (v, _d, k) => `${Math.round(v * 100)}% ${k === 'bx' ? 'across' : 'out'}`,
  },
  { key: 'lamp', kind: 'button', box: LAMP_BOX, label: 'Lantern: tap or press Enter for the next flash pattern' },
]

/** The warm-up before the first draw (`prepare`, #794): the scene's static tables, in slices. Skipping it draws the same frame. */
export const prepareSector = (): WarmRunner | undefined => (sceneBuilt() ? undefined : warmSlices(sceneStep))
export const lightSector: WidgetPreset = {
  id: 'light-sector', name: 'Sector Light', label: 'SECTOR LIGHT', group: 'composite', inset: 'dark', chrome: 'dots', animated: true, fps: 24,
  grid: TILE, style: tileStyle,
  defaults: { ...HOME, lamp: 0 },
  controls: sectorControls,
  prepare: prepareSector,
  localState: touched,
  layers: sectorLayers,
}
/** The board's sector light cards (the worker build's stub holds the same card). */
export const sectorCards: WidgetPreset[] = [lightSector]
/** The visitor's state, for the checks. */
export const sectorState = () => ({ own: S.own, pos: [...S.pos] as [number, number], pattern: S.pattern, boat: [...drawn] as [number, number] })

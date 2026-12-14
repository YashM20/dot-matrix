/**
 * Board: WATCH, smartwatch faces drawn in dots (issue #126). Eight faces, each in a round or squircle case:
 * analog, large digital, complications, moon phase, tide clock, sunrise and sunset, world clock and step ring,
 * then one card that carries all eight and switches between them (on its own until a visitor picks one).
 *
 * Time comes from the device clock (frozen in goldens, scripts/lib/freeze.ts); the moon, the sun and the tide are
 * computed on the device from it (src/engine/astro). Red is the board's one accent: one live thing per face.
 */
import { hash01 } from '../../engine/math'
import type { Field, Layer } from '../../engine/types'
import { TILE, layer, pureDraw, type WidgetContext, type WidgetPreset } from '../types'
import { CX, CY, T, caseShape, frameOf, mod, states, style, ui, type Pt } from './watch-kit'
import { analogFace, digitalFace } from './watch-hands'
import { complicationsFace, stepsFace } from './watch-life'
import { moonFace, sunFace } from './watch-sky'
import { tideFace, worldFace } from './watch-tide'

/** The faces in the switcher's order (and the board's). */
export const WATCH_FACES: WidgetPreset[] = [analogFace, digitalFace, complicationsFace, moonFace, tideFace, sunFace, worldFace, stepsFace]
const N = WATCH_FACES.length
/** The switcher's face index for a `face` value (wraps, so any number picks a face). */
export const faceIndex = (v: number | undefined) => mod(Math.round(Number.isFinite(v) ? v! : 0), N)
/** Page dots in the label row, one per face. */
const PAGES: Pt[] = Array.from({ length: N }, (_, i) => [104 + i * 5, 3])

// ── FACES ─ the switcher ─────────────────────────────────────────────────────────
/** Untapped, the switcher shows each face for `FACE_HOLD` s, starting on the moon; the last `FADE` s dissolve into the next. */
export const FACE_HOLD = 4.5, FACE_START = WATCH_FACES.indexOf(moonFace)
const FADE = .5

/** The face the clock shows when nobody has tapped, and how far it has dissolved into the next one (0 to 1). */
export function autoFace(t: number, still = false): { i: number; p: number } {
  if (still || !Number.isFinite(t) || t <= 0) return { i: FACE_START, p: 0 }
  const k = Math.floor(t / FACE_HOLD), tau = t - k * FACE_HOLD
  return { i: mod(FACE_START + k, N), p: tau > FACE_HOLD - FADE ? (tau - FACE_HOLD + FADE) / FADE : 0 }
}

/**
 * Card state, changed on live frames only: `face` at the first live frame (`seen`), the face on show (`shown`) and,
 * once the visitor steps, the offset from `face` to the face picked (`base`). A tap or key moves `face` by one, so the
 * step lands next to the face on show, wherever the clock had got to. A pure draw reads this and changes nothing.
 */
const S: { seen?: number; shown: number; base?: number } = { shown: FACE_START }
/** Back to untapped (the checks). */
export const restFaces = () => { S.seen = S.base = undefined; S.shown = FACE_START }

function current(ctx: WidgetContext): { i: number; p: number } {
  const v = Math.round(Number.isFinite(ctx.data.face) ? ctx.data.face : 0), auto = autoFace(ctx.t, !!ctx.reducedMotion)
  const pick = S.base !== undefined ? mod(S.base + v, N) : S.seen !== undefined && v !== S.seen ? mod(S.shown + v - S.seen, N) : undefined
  if (!pureDraw(ctx)) {
    if (S.seen === undefined) S.seen = v
    else if (pick !== undefined && S.base === undefined) S.base = S.shown - S.seen
    S.shown = pick ?? (auto.p >= .5 ? mod(auto.i + 1, N) : auto.i)
  }
  return pick !== undefined ? { i: pick, p: 0 } : auto
}

/**
 * One face's half of the dissolve: each dot goes over at its own hashed moment, so the outgoing face keeps the dots
 * the incoming one has not taken yet. The red dot swaps at the halfway mark, so the card never shows two.
 */
const dissolve = (ls: Layer[], p: number, incoming: boolean): Layer[] => ls.map(l => {
  const f = l.field, cut = l.tone === 'active' ? (p < .5 ? 0 : 1) : p
  const g: Field = (u, v, du, dv) => {
    const x = f(u, v, du, dv)
    return x && (hash01(Math.round(u * 4096), Math.round(v * 4096)) < cut) === incoming ? x : 0
  }
  g.bounds = f.bounds
  if (f.footprint) g.footprint = true
  return { ...l, field: g }
})

const faceLayers = (ctx: WidgetContext, f: WidgetPreset): Layer[] => f.layers({ ...ctx, data: { ...f.defaults, ...ctx.data } })

/**
 * One watch, every face. Until a visitor taps it, it steps through the faces on the clock, starting on the moon
 * (reduced motion holds the moon). Tap the right half (or swipe toward it) for the next face, the left half for the
 * previous one; arrow keys step too, it wraps, and from then on it stays on the face picked. A knob control whose
 * `map` steps by one from the value at press.
 */
export const facesCard: WidgetPreset = {
  id: 'watch-faces', name: 'Faces', group: 'composite', chrome: 'dots', label: '', grid: TILE, style, animated: true, clock: true,
  defaults: { face: 0, ...Object.fromEntries(WATCH_FACES.flatMap(f => Object.entries(f.defaults ?? {}))) },
  controls: [{
    key: 'face', kind: 'knob', box: [CX - 64, CY - 64, 128, 128], min: 0, max: N, step: 1, wrap: true,
    map: (x, _y, v) => v + (x >= CX ? 1 : -1), label: 'Watch face',
  }],
  layers: ctx => {
    const { i, p } = current(ctx), next = mod(i + 1, N), on = p >= .5 ? next : i
    const f = WATCH_FACES[on], s = ui(ctx, 'face'), body = caseShape(frameOf(f.id))
    const faces = p > 0
      ? [...dissolve(faceLayers(ctx, WATCH_FACES[i]), p, false), ...dissolve(faceLayers(ctx, WATCH_FACES[next]), p, true)]
      : faceLayers(ctx, WATCH_FACES[i])
    return [
      layer(T.text(f.name.toUpperCase(), 0, 0), 'idle'),
      layer(T.dots(PAGES.filter((_, k) => k !== on), 1.5), 'faint'),
      layer(T.dots([PAGES[on]], 2.6), 'value'),
      ...faces,
      // hover lights the face's own case (the glow lands on the bezel and just past it), focus marches just inside it
      ...states(s, ctx.t, body, body, 1.5),
    ]
  },
}
export const watchBoard: WidgetPreset[] = [...WATCH_FACES, facesCard]

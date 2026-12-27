/**
 * SCOPE · CLOUD CHAMBER (#915): a diffusion cloud chamber seen from above. A lit layer of fog over a dark floor, and
 * the tracks charged particles leave in it: short thick alpha stubs fanning from a needle source, thin beaded
 * electrons that curl tighter as they slow, and long straight cosmic-ray muons across the whole window. The physics is
 * `./scope-chamber-physics.ts`, the loop `./scope-chamber-loop.ts`, the painting `./scope-chamber-scene.ts`.
 * The one red: the track forming now, for its first second (and its name in the footer while it forms).
 *
 * Nobody playing: the attract loop (`LOOP` s, a pure function of t, so goldens hold, and seamless). Play: drag up or
 * down to change the field (or the arrow keys on it), tap to drop a source where you tap (Enter on the chamber drops one
 * at the next spot), hold to sweep the fog clear (or hold Space or Enter). New tracks form in the field of their moment.
 * 12 s after the last input the field eases back to the loop's, the visitor's sources fade, and once the last track
 * formed in another field has gone the loop takes over again, frame for frame. Reduced motion: a still with a few
 * tracks; the field re-curls them, and a tap or Enter adds a source with one fresh track.
 *
 * The visitor's field, sources, sweep and tracks are card state on the main thread. While nobody has touched them the
 * frames are the loop, which the sampling worker draws; `localState` says when they differ. The worker's copy never
 * reads input. A pure draw (describe, an export, X-ray, the goldens) draws the state as it stands and changes nothing.
 */
import type { Control, Pointer } from '../../engine/context'
import type { Layer, Tone } from '../../engine/types'
import { smoothstep } from '../../engine/math'
import { TILE, layer, layoutFor, pureDraw, tileStyle, type WidgetContext, type WidgetPreset } from '../types'
import { LABEL_SWITCH, clock, marching, rr, ui } from '../dot-controls'
import { warmSlices, type WarmRunner } from '../slices'
import { LIFE, type Kind } from './scope-chamber-physics'
import { LOOP, WIN, paint, sceneBuilt, sceneLayers, sceneStep, type SourceDraw, type Sweep, type TrackDraw } from './scope-chamber-scene'
import { B_LOOP, B_MAX, EMIT, NEEDLE, SCHEDULE, STILL_T, emission, loopAges, loopBuilt, loopDrops, loopStep, loopTracks, traceSpec } from './scope-chamber-loop'

const T = layoutFor(TILE)
const clamp = (x: number, lo: number, hi: number) => (x < lo ? lo : x > hi ? hi : x)
/** A hold this long (s) sweeps; tesla per cell of vertical drag; idle seconds before the hand-back; its easing (s). */
const HOLD = .35, PER_CELL = .0015, IDLE_S = 12, EASE = 2
/** Where Enter drops a source, in turn. */
const SPOTS: [number, number][] = [[72, 70], [42, 48], [104, 98], [104, 42], [44, 102]]

// ── state ───────────────────────────────────────────────────────────────────────────────────────────────────────
interface Live { t0: number; kind: Kind; drops: Float32Array; B: number; loop: number; cut?: Sweep }
interface Src { x: number; y: number; t0: number; n: number; next: number; seed: number; end: number | null }
interface Touch { x: number; y: number; y0: number; t0: number; moved: number; base: number | null; hold: boolean }
/**
 * `touched`: the frames are the visitor's (`tracks`), not the loop's. `own`: the visitor holds the field; `back`: it
 * eases back. `next`: the loop's next crossing (schedule place, board time). `still`: tracks added on the still.
 * `pressed`: each pointer's last press handled (its tDown), so a press seen only by its release counts once.
 */
const fresh = () => ({
  lastT: -Infinity, touched: false, own: false, B: B_LOOP, lastKeys: NaN, back: null as null | { t: number; B: number }, inputT: 0,
  tracks: [] as Live[], next: { i: 0, at: 0 }, sources: [] as Src[], sweep: null as null | { x: number; y: number; t0: number; end: number | null; r: number },
  touches: new Map<number | string, Touch>(), pressed: new Map<number | string, number>(), held: false, key: null as null | { t0: number; hold: boolean },
  seq: 0, spot: 0, still: [] as Live[], stillSrc: [] as SourceDraw[],
})
const S = fresh()
/** Forget the visitor (a fresh board clock, and the checks). */
export function resetChamber() { Object.assign(S, fresh()) }
const IN_WORKER = typeof (globalThis as { WorkerGlobalScope?: unknown }).WorkerGlobalScope !== 'undefined'

/** The keys' slider is in hundredths of a tesla; its range follows its value, so every key changes it (as on WIND TUNNEL). */
const KEY_SPAN = 30
const keysOf = (ctx: WidgetContext) => { const v = ctx.data.field; return Number.isFinite(v) ? v : B_LOOP * 100 }
function recentre(v: number) { const c = chamberControls[0]; c.min = v - KEY_SPAN; c.max = v + KEY_SPAN }
/** The field the slider's value v gives: the change from the field as drawn. */
export const keyField = (v: number) => (Number.isNaN(S.lastKeys) || v === S.lastKeys || !Number.isFinite(v) ? S.B : clamp(S.B + (v - S.lastKeys) / 100, -B_MAX, B_MAX))
export const fieldText = (B: number) => `B ${B < -.0049 ? '-' : '+'}${Math.abs(B).toFixed(2)} T`

/** Take over from the loop at board time t: its tracks alive now become the visitor's, the schedule goes on. */
function take(t: number) {
  if (!S.touched) {
    S.touched = true
    S.tracks = loopAges(t).map(({ i, age }) => ({ t0: t - age, kind: SCHEDULE[i].kind, drops: loopDrops(i, B_LOOP), B: B_LOOP, loop: i }))
    const base = t - (((t % LOOP) + LOOP) % LOOP), i = SCHEDULE.findIndex(s => base + s.t0 > t)
    S.next = i < 0 ? { i: 0, at: base + LOOP + SCHEDULE[0].t0 } : { i, at: base + SCHEDULE[i].t0 }
  }
  S.inputT = t; S.back = null
}
function tap(x: number, y: number, t: number, clocked: boolean) {
  x = clamp(x, WIN.x0 + 6, WIN.x1 - 6); y = clamp(y, WIN.y0 + 6, WIN.y1 - 6)
  const seed = ++S.seq
  if (!clocked) {
    // on the still: the source and one track from it, just formed
    S.stillSrc = [...S.stillSrc, { x, y, a: 1 }].slice(-3)
    S.still = [...S.still, { t0: 0, kind: 'alpha' as Kind, drops: traceSpec(emission(x, y, 0, seed), S.B, 7000 + seed), B: S.B, loop: -1 }].slice(-4)
    return
  }
  take(t)
  const live = S.sources.filter(s => s.end === null)
  if (live.length >= 3) live[0].end = t
  S.sources.push({ x, y, t0: t, n: 0, next: t + .12, seed, end: null })
}
function sweepFrom(x: number, y: number, t: number) { take(t); S.sweep = { x, y, t0: t, end: null, r: 6 } }
function endSweep(t: number) {
  const w = S.sweep
  if (!w || w.end !== null) return
  w.end = t
  for (const tr of S.tracks) if (tr.t0 <= t) tr.cut = { x: w.x, y: w.y, r: w.r, k: 1 }
}
/** A press this card never saw held: a click between two frames, or a touch seen first by its release (as on WIND TUNNEL). */
function quickTap(p: Pointer): boolean {
  const last = S.pressed.get(p.id)
  S.pressed.set(p.id, p.tDown)
  if (p.tDown === 0 && p.tUp === 0) return false
  return (last === undefined ? !!p.up : p.tDown !== last) && p.tUp >= p.tDown && p.tUp - p.tDown < .5
}

function input(ctx: WidgetContext, still: boolean) {
  const clocked = !still, t = ctx.t, keys = keysOf(ctx)
  if (clocked) {
    // t = 0 while the clock runs is a probe (a form's first frame); time going back a little is a stale frame (X-ray);
    // a fresh clock or a real scrub starts over
    if (t === 0 && S.lastT > .5) return
    if (t < S.lastT - .5) { if (t < 1 || t < S.lastT - 1.5) resetChamber(); else return }
    // a field or a track set on the still: the clock's frames take it from here
    if (!S.touched && (S.own || S.still.length)) take(t)
  }
  // the arrow keys: the field moves by the slider's change, from the field as drawn
  if (!Number.isNaN(S.lastKeys) && keys !== S.lastKeys) { S.B = keyField(keys); S.own = true; if (clocked) take(t) }
  S.lastKeys = keys
  recentre(keys)
  const seen = new Set<number | string>()
  for (const p of ctx.pointers ?? []) {
    if (!Number.isFinite(p.x) || !Number.isFinite(p.y)) continue
    seen.add(p.id)
    if (p.down && !p.up) {
      let s = S.touches.get(p.id)
      if (!s) { S.touches.set(p.id, (s = { x: p.x, y: p.y, y0: p.y, t0: t, moved: 0, base: null, hold: false })); S.pressed.set(p.id, p.tDown) }
      s.moved += Math.abs(p.y - s.y) + Math.abs(p.x - s.x); s.x = p.x; s.y = p.y
      if (s.hold) { if (S.sweep && S.sweep.end === null) { S.sweep.x = p.x; S.sweep.y = p.y } S.inputT = t; continue }
      if (s.moved > 2) {
        // a drag sets the field: up for a stronger field toward the viewer; past an end it rebases, so turning back acts at once
        S.own = true; if (clocked) take(t)
        if (s.base === null) s.base = S.B
        const want = s.base - (p.y - s.y0) * PER_CELL
        S.B = clamp(want, -B_MAX, B_MAX); s.base += S.B - want
      } else if (clocked && t - s.t0 >= HOLD) { s.hold = true; sweepFrom(p.x, p.y, t) }
      continue
    }
    const s = S.touches.get(p.id)
    if (s) { if (s.hold) endSweep(t); else if (s.moved <= 2) tap(p.x, p.y, t, clocked); S.touches.delete(p.id); S.pressed.set(p.id, p.tDown) }
    else if (quickTap(p)) tap(p.x, p.y, t, clocked)
  }
  for (const [id, s] of S.touches) if (!seen.has(id)) { if (s.hold) endSweep(t); else if (s.moved <= 2) tap(s.x, s.y, t, clocked); S.touches.delete(id) }
  for (const id of [...S.pressed.keys()]) if (!seen.has(id)) S.pressed.delete(id)
  // Enter or Space on the chamber: a press drops a source at the next spot, a hold sweeps from the middle
  const on = (ctx.data.chamber ?? 0) >= .5, byKey = !(ctx.pointers ?? []).some(p => p.down && !p.up)
  if (on && !S.held && byKey && (!clocked || ctx.focus === 'chamber' || ctx.pressed === 'chamber')) S.key = { t0: t, hold: false }
  if (S.key) {
    if (on && clocked && !S.key.hold && t - S.key.t0 >= HOLD) { S.key.hold = true; sweepFrom(72, 70, t) }
    if (S.key.hold) S.inputT = t
    if (!on || !clocked) { if (S.key.hold) endSweep(t); else { const [x, y] = SPOTS[S.spot]; S.spot = (S.spot + 1) % SPOTS.length; tap(x, y, t, clocked) } S.key = null }
  }
  S.held = on
  if (clocked) { step(t); S.lastT = t }
}

/** The clock's work: the field's hand-back, new tracks from the loop and the sources, the sweep, and the return to the loop. */
function step(t: number) {
  if (!S.touched) return
  if (S.touches.size || S.key) S.inputT = t
  if (S.own && t - S.inputT > IDLE_S) { S.own = false; S.back = { t, B: S.B }; for (const s of S.sources) if (s.end === null) s.end = t }
  if (!S.own && S.back) { const k = smoothstep(0, EASE, t - S.back.t); S.B = k >= 1 ? B_LOOP : S.back.B + (B_LOOP - S.back.B) * k; if (k >= 1) S.back = null }
  if (!S.own && !S.back && t - S.inputT > IDLE_S) for (const s of S.sources) if (s.end === null) s.end = t
  // the loop's crossings, each in the field of its moment (the loop's own field gives the loop's own droplets)
  for (let n = 0; S.next.at <= t && n < 8; n++) {
    const { i, at } = S.next
    if (t - at < LIFE) S.tracks.push({ t0: at, kind: SCHEDULE[i].kind, drops: loopDrops(i, S.B), B: S.B, loop: i })
    S.next = i + 1 < SCHEDULE.length ? { i: i + 1, at: at - SCHEDULE[i].t0 + SCHEDULE[i + 1].t0 } : { i: 0, at: at - SCHEDULE[i].t0 + LOOP + SCHEDULE[0].t0 }
  }
  for (const s of S.sources) {
    if (t - s.next > 2) s.next = t
    for (; s.end === null && s.next <= t; s.n++) {
      const spec = emission(s.x, s.y, s.n, s.seed)
      S.tracks.push({ t0: s.next, kind: spec.kind, drops: traceSpec(spec, S.B, 5000 + s.seed * 97 + s.n), B: S.B, loop: -1 })
      s.next += EMIT * (.7 + .6 * ((s.n * .618 + s.seed * .37) % 1))
    }
  }
  S.tracks = S.tracks.filter(tr => t - tr.t0 <= LIFE)
  S.sources = S.sources.filter(s => s.end === null || t - s.end < 1.5)
  const w = S.sweep
  if (w && w.end === null) w.r = Math.min(210, 6 + 70 * (t - w.t0))
  if (w && w.end !== null && t - w.end > 2.5) S.sweep = null
  // back to the loop once nothing the visitor did still shows: every track is the loop's own, in the loop's field
  if (!S.own && !S.back && !S.sources.length && !S.sweep && !S.touches.size && !S.key && S.tracks.every(tr => tr.loop >= 0 && tr.B === B_LOOP && !tr.cut)) {
    const { lastKeys, pressed, held, seq, spot } = S
    resetChamber(); Object.assign(S, { lastKeys, pressed, held, seq, spot })
  }
}

/** Whether the frames differ from the loop's, which the worker draws (`localState`). */
const touched = () => S.touched || S.own || S.still.length > 0

// ── the frame ───────────────────────────────────────────────────────────────────────────────────────────────────
const WORD: Record<Kind, string> = { alpha: 'ALPHA', electron: 'ELECTRON', muon: 'MUON' }
const FOOT = 136
/** The field's sign in the corner: ⊙ toward the viewer, ⊗ away, a bare ring with no field. */
function fieldGlyph(B: number): Layer[] {
  const cx = 139.5, cy = 3.5, ring: [number, number][] = []
  for (let k = 0; k < 10; k++) ring.push([cx + 3 * Math.cos((k * Math.PI) / 5), cy + 3 * Math.sin((k * Math.PI) / 5)])
  const mid: [number, number][] = B > .0049 ? [[cx, cy]] : B < -.0049 ? [[cx - 1.1, cy - 1.1], [cx + 1.1, cy + 1.1], [cx + 1.1, cy - 1.1], [cx - 1.1, cy + 1.1], [cx, cy]] : []
  return [{ field: () => 1, sites: ring, size: .9, tone: 'mid' }, ...(mid.length ? [{ field: () => 1, sites: mid, size: mid.length > 1 ? .9 : 1.5, tone: 'idle' as Tone }] : [])]
}
/** What this frame draws: tracks with their ages, sources, the sweep, the field. */
function frameOf(t: number, still: boolean): { tracks: TrackDraw[]; sources: SourceDraw[]; sweep: Sweep | null; B: number; ft: number } {
  const needle: SourceDraw = { x: NEEDLE[0], y: NEEDLE[1], a: 1, needle: true }
  if (still) {
    const added = S.still.map((tr, k): TrackDraw => ({ age: k === S.still.length - 1 ? .55 : 1.8, kind: tr.kind, drops: tr.drops }))
    return { tracks: [...loopTracks(STILL_T, S.B), ...added], sources: [needle, ...S.stillSrc], sweep: null, B: S.B, ft: STILL_T }
  }
  if (!S.touched) return { tracks: loopTracks(t), sources: [needle], sweep: null, B: S.own ? S.B : B_LOOP, ft: t }
  const w = S.sweep, sweep = w ? { x: w.x, y: w.y, r: w.r, k: w.end === null ? 1 : 1 - smoothstep(0, 2.5, t - w.end) } : null
  const live = w && w.end === null ? { x: w.x, y: w.y, r: w.r, k: 1 } : undefined
  const tracks = S.tracks.map((tr): TrackDraw => ({ age: t - tr.t0, kind: tr.kind, drops: tr.drops, cut: tr.cut ?? (live && tr.t0 <= t ? live : undefined) }))
  const sources = S.sources.map((s): SourceDraw => ({ x: s.x, y: s.y, a: s.end === null ? smoothstep(0, .25, t - s.t0) : 1 - smoothstep(0, 1.5, t - s.end) }))
  return { tracks, sources: [needle, ...sources], sweep, B: S.B, ft: t }
}

export function chamberLayers(ctx: WidgetContext): Layer[] {
  const still = !!ctx.reducedMotion && !ctx.playing
  if (!pureDraw(ctx) && !IN_WORKER) input(ctx, still)
  const f = frameOf(ctx.t, still)
  paint({ t: f.ft, tracks: f.tracks, sources: f.sources, sweep: f.sweep })
  // the newest track names itself in the footer: in red while it forms, then grey until the next
  let newest: TrackDraw | null = null
  for (const tr of f.tracks) if (tr.age >= 0 && (!newest || tr.age < newest.age)) newest = tr
  const tick = still ? 0 : ctx.t
  return [
    ...sceneLayers(),
    ...fieldGlyph(f.B),
    // the readout lifts while the visitor holds the field, or the pointer is on it (the chamber answers: no halo)
    layer(T.text(fieldText(f.B), 0, FOOT), S.own || ctx.hover === 'field' ? 'value' : 'idle'),
    ...(newest ? [layer(T.text(WORD[newest.kind], 143, FOOT, { align: 'right' }), newest.age < .9 ? 'active' : 'mid')] : []),
    // focus: the field's ring round the window it acts in; the chamber, a touch surface, marches the line under the label
    ...(ctx.focus === 'field' ? [marching(rr(WIN.x0, WIN.y0, WIN.x1 - WIN.x0, WIN.y1 - WIN.y0, WIN.r), tick, 0)] : []),
    ...(ui(ctx, 'chamber').focus ? [marching(() => UNDERLINE, clock(ui(ctx, 'chamber'), ctx.t), 0)] : []),
  ]
}

/** The line under the label (as on POND's touch surfaces, #393): a card dot every other cell on the shared underline row. */
const UNDERLINE: [number, number][] = Array.from({ length: 72 }, (_, k) => [1 + 2 * k, LABEL_SWITCH.row])
const BOX: [number, number, number, number] = [0, WIN.y0, TILE.cols, WIN.y1 - WIN.y0 + 1]
export const chamberControls: Control[] = [
  // min and max follow the value (`recentre`), so every key changes it
  {
    key: 'field', kind: 'slider', orientation: 'vertical', min: 6 - KEY_SPAN, max: 6 + KEY_SPAN, step: 1, box: BOX, label: 'Magnetic field: the arrow keys set it',
    valueText: v => { const B = keyField(v); return `${B.toFixed(2)} tesla${B > .0049 ? ', toward you' : B < -.0049 ? ', away from you' : ''}` },
  },
  { key: 'chamber', kind: 'button', gesture: 'surface', box: BOX, label: 'Cloud chamber: drag up or down to change the field, tap to drop a source, hold to sweep the fog. Enter drops a source, hold Space to sweep' },
]

/** The warm-up before the first draw (`prepare`): the scene's tables, then the loop's tracks, in slices. */
export const prepareChamber = (): WarmRunner | undefined => (sceneBuilt() && loopBuilt() ? undefined : warmSlices(() => sceneStep() || loopStep()))
/** The visitor's state, for the checks. */
export const chamberState = () => ({ touched: S.touched, own: S.own, B: S.B, sources: S.sources.length, tracks: S.tracks.length, sweep: S.sweep ? { ...S.sweep } : null, still: S.still.length, back: S.back !== null })

export const scopeChamber: WidgetPreset = {
  id: 'scope-chamber', name: 'Cloud Chamber', label: 'CLOUD CHAMBER', numbered: true, group: 'composite', chrome: 'dots', inset: 'dark',
  grid: TILE, style: tileStyle, animated: true, fps: 24, defaults: { field: B_LOOP * 100, chamber: 0 }, controls: chamberControls,
  prepare: prepareChamber, localState: touched, layers: chamberLayers,
  credit: [
    { by: ['Carl D. Anderson'], title: 'Cloud chamber photograph of the first positron, 1932 (public domain, Wikimedia Commons)', source: 'https://commons.wikimedia.org/wiki/File:PositronDiscovery.jpg', note: 'mood: a curled track in a magnetic field' },
    { by: ['Bionerd'], title: 'Diffusion cloud chamber animation (CC BY-SA 3.0, Wikimedia Commons)', source: 'https://commons.wikimedia.org/wiki/File:Cloud_chamber_ani_bionerd.gif', note: 'mechanics: how tracks condense, spread and fade' },
    { by: ['NIST'], title: 'ESTAR and ASTAR stopping-power tables for air (public domain, US government)', source: 'https://physics.nist.gov/PhysRefData/Star/Text/intro.html', note: 'data: the energy loss the tracks are calibrated to' },
    { by: ['Virgil L. Highland'], title: 'Some practical remarks on multiple scattering (1975)', source: 'https://doi.org/10.1016/0029-554X(75)90743-0', note: 'the scattering angle that kinks the electron tracks' },
  ],
}

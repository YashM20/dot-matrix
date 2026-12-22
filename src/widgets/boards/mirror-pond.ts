/**
 * mirror-pond (#22, docs/living-matter/X-advanced.md #9 and §7 "XL pond senses"): the koi pond on the MIRROR board,
 * stirred by the visitor's senses. It is the pond-koi scene (the same spec, its own world) with two switches in the
 * label row:
 *   CAMERA  Horn–Schunck optical flow (`src/vision/flow.ts`) on 48 × 44 luma, 3 × 3 card cells per flow cell over the
 *           pond's tiles, from the camera frame the card already gets (mirrored). Where a patch moves, the card pokes
 *           the world: ripples along the motion and, for a fast sweep, koi that dart the way the hand went. The pads
 *           drift with the motion (render-time, One Euro smoothed).
 *   MIC     onsets from the microphone (`src/audio/onset.ts`): each clap splashes a ripple at a hashed spot in the water.
 * Both are input only and live only: nothing starts before its own tap, no sound plays, no frame or sample leaves the
 * page. Pokes are world input (`FrameInput.pokes`), so the pristine run, its loop and the goldens never see them.
 * `/pond/` never asks for the camera: this card lives on MIRROR only (owner decision 3 in X-advanced.md).
 * Until the camera is live the card draws its rest state over the pond (`./mirror-pond-rest`, #694): a dotted open
 * hand, ripple rings spreading from it and `TAP CAMERA`, so it reads as its own card next to pond-koi.
 */
import { createKoiPond, createTileRaster, drawKoiPond, koiPondSteps, tileLayers, warmKoiTiles, type KoiPond, type KoiPondSteps } from '../../engine/life'
import { blueNoiseReady, stepBlueNoise } from '../../engine/halftone/mask'
import { ihash } from '../../engine/noise/dmath'
import { worldAt, worldTime } from '../../engine/physics/world'
import type { Control } from '../../engine/context'
import type { Layer } from '../../engine/types'
import { TILE, layer, pureDraw, type WidgetContext, type WidgetPreset } from '../types'
import { OUTLINE, at, clock, labelSwitch, marching, ui } from '../dot-controls'
import { boxDown, createFlow, type FlowCell } from '../../vision/flow'
import { OneEuro } from '../../vision/oneEuro'
import { ONSET } from '../../audio/onset'
import { ELIAS_WATER } from '../creditSources'
import { warmSim, warmSlices, type WarmRunner } from '../warm'
import { KOI_SPEC, KOI_TILES, koiSdf } from './pond/koi'
import { drawRest, restBuilt, restStep } from './mirror-pond-rest'
import { caption, frameOf, hourNow, labelLine, mainThread, T, tile, touch } from './pond/shared'

/** The flow grid: FW × FH cells of FK × FK card cells from row FY (the pond's tiles: 144 × 132 cells). */
export const FLOW = { w: 48, h: 44, k: 3, y0: 11 } as const
/** A frame needs at least this many moving flow cells (a hand is a patch of 30 or more) before it pokes. */
export const MIN_CELLS = 10
/** Pokes per camera frame, strongest first, at least 5 flow cells apart. */
const MAX_POKES = 3

let pondCache: KoiPond | undefined
let rasterCache: ReturnType<typeof createTileRaster> | undefined
const getPond = () => (pondCache ??= createKoiPond(KOI_SPEC))
const getRaster = () => (rasterCache ??= createTileRaster(KOI_SPEC.card, KOI_TILES))
let building: KoiPondSteps | null = null, splatted = false
/**
 * The first draw's warm-up (#707), a few ms a task, as pond-koi's (#781): build the scene in slices (`koiPondSteps`, the
 * same pond `createKoiPond` builds in one go), run the world to the board time its first live frame draws at (`at`,
 * #794; the loop start without it, 4 steps a slice, at most 6 slices a task), the blue-noise table the water reads, one
 * splat of each koi so its code runs warm in the first frame, then the rest state's hand mask (`restStep`), which the
 * first draw built in one go: /widget/mirror-pond/'s longest task. Back on a board it left, the card goes on from where
 * it was (`worldTime`, #794), so there is nothing to chase.
 */
function preparePond(_data: Record<string, number>, rm: boolean, at?: () => number): WarmRunner | undefined {
  const goal = (pond: KoiPond) => (at && !rm ? () => worldTime(pond.world, at()) : at)
  let sim = pondCache ? warmSim(pondCache.world.sim, 4, goal(pondCache)) : null, koi = 0
  if (pondCache && !sim && blueNoiseReady() && splatted && restBuilt()) return undefined
  return warmSlices(() => {
    if (!pondCache) {
      building ??= koiPondSteps(KOI_SPEC)
      if (building.step()) return true
      pondCache = building.result()!
      building = null
    }
    const pond = pondCache
    if (sim === null) sim = warmSim(pond.world.sim, 4, goal(pond)) ?? undefined
    if (sim?.step()) return true
    sim = undefined
    if (stepBlueNoise(240)) return true
    if (koi < pond.spec.koi.length && !splatted) { warmKoiTiles(pond, worldAt(pond.world, 0, undefined, true), koi++); return true }
    splatted = true
    return restStep()
  }, 4, 6)
}

const SW = labelSwitch(['CAMERA', 'MIC'])
/** Each word's hit box: 2 cells either side of it, MIC's to the card's edge (the word ends on the last column, as on pond-koi). */
const boxOf = (i: number): [number, number, number, number] => [SW.xs[i] - 2, 0, Math.min(SW.ws[i] + 4, TILE.cols - SW.xs[i] + 2), 8]
const KEYS = ['cam', 'mic'] as const
const controls: Control[] = [
  { key: 'cam', kind: 'toggle', box: boxOf(0), label: 'Camera: move a hand to stir the pond (video stays on this device)' },
  { key: 'mic', kind: 'toggle', box: boxOf(1), label: 'Microphone: clap to splash the pond (sound stays on this device)' },
  ...touch('pond', 'Feed the koi'),
]

/** The live senses: flow state, the smoothed sweep, the pads' drift, the last onset seen. Never touched by a pure draw. */
const sense = {
  flow: createFlow(FLOW.w, FLOW.h), luma: new Float32Array(FLOW.w * FLOW.h), lastT: -1,
  fx: new OneEuro({ minCutoff: 1, beta: .02 }), fy: new OneEuro({ minCutoff: 1, beta: .02 }),
  drift: [0, 0] as [number, number], driftT: -1, micSeen: -1, micN: 0,
  cells: [] as FlowCell[], pokes: [] as number[],
}
/** The live senses (Node checks and the browser probe read and reset them). */
export const pondSenses = sense
export const resetSenses = () => {
  sense.flow.reset(); sense.luma.fill(0); sense.lastT = -1; sense.fx.reset(); sense.fy.reset()
  sense.drift[0] = sense.drift[1] = 0; sense.driftT = -1; sense.micSeen = -1; sense.micN = 0; sense.pokes.length = 0
}

/** A hashed spot well inside the water for onset `k` (the mic has no position). */
function splashAt(k: number): [number, number] {
  for (let q = 0; q < 8; q++) {
    const x = 16 + 112 * (ihash(480, k, 0x6d + 2 * q) / 4294967296), y = 24 + 108 * (ihash(480, k, 0x6e + 2 * q) / 4294967296)
    if (koiSdf(x, y) < -8) return [x, y]
  }
  return [72, 77]
}

/**
 * This frame's pokes from the camera and the mic (packed `POKE` floats), or undefined. Runs the flow once per new
 * camera frame (a frame whose luma did not change is the same camera frame again), so the koi answer the frame that
 * showed the motion.
 */
export function sensePokes(ctx: WidgetContext): number[] | undefined {
  const { t, media } = ctx, s = sense, cam = media?.camera
  s.pokes.length = 0
  if (t < s.lastT - .5) resetSenses() // another clock (a remount): start over
  let vx = 0, vy = 0, moving = false
  if (cam && cam.grid.cols >= FLOW.w * FLOW.k && cam.grid.rows >= FLOW.y0 + FLOW.h * FLOW.k) {
    const changed = boxDown(cam.data, cam.grid.cols, 0, FLOW.y0, FLOW.k, FLOW.w, FLOW.h, s.luma) > 1e-6
    if (changed) {
      const dtf = s.lastT >= 0 && t > s.lastT ? Math.min(.2, t - s.lastT) : 1 / 30
      s.flow.push(s.luma); s.lastT = t
      if (s.flow.energy * FLOW.w * FLOW.h >= MIN_CELLS) {
        const cells = s.flow.strongest(MAX_POKES, 5, s.cells)
        let su = 0, sv = 0, sm = 0
        for (const c of cells) { su += c.u * c.mag; sv += c.v * c.mag; sm += c.mag }
        // the sweep in card cells per second, smoothed: one direction for the whole hand
        vx = s.fx.filter(su / sm * FLOW.k / dtf, t); vy = s.fy.filter(sv / sm * FLOW.k / dtf, t); moving = true
        for (const c of cells) {
          const x = (c.x + .5) * FLOW.k, y = FLOW.y0 + (c.y + .5) * FLOW.k
          if (koiSdf(x, y) < -1) s.pokes.push(x, y, vx, vy, Math.min(1, c.mag / 3)) // a hand over the bank stirs nothing
        }
      }
    }
  } else if (s.lastT >= 0) { s.flow.reset(); s.lastT = -1; s.fx.reset(); s.fy.reset() }
  // pads: pushed along the sweep (up to 1.5 units, 4.5 cells), easing back over about 2 s once it stops
  const ddt = s.driftT >= 0 && t > s.driftT ? Math.min(.2, t - s.driftT) : 0
  s.driftT = t
  if (moving) { const k = Math.min(1, ddt * 4); s.drift[0] += (Math.max(-1.5, Math.min(1.5, vx / 80)) - s.drift[0]) * k; s.drift[1] += (Math.max(-1.5, Math.min(1.5, vy / 80)) - s.drift[1]) * k }
  else { const k = Math.exp(-ddt / 2); s.drift[0] *= k; s.drift[1] *= k }
  const mic = media?.onset
  if (mic) {
    const n = mic.data[ONSET.count]
    if (s.micSeen >= 0 && n !== s.micSeen) { const [x, y] = splashAt(++s.micN); s.pokes.push(x, y, 0, 0, mic.data[ONSET.strength]) }
    s.micSeen = n
  } else s.micSeen = -1
  return s.pokes.length ? s.pokes : undefined
}

/** A switch's tone and the label row's words for the camera (`cam`) or the mic. 0 off, 1 asking, 2 live, 3 refused. */
const stateOf = (data: Record<string, number>, key: 'cam' | 'mic') => {
  const on = (data[key] ?? 0) >= .5, st = data[key === 'cam' ? 'camState' : 'micState'] ?? 0
  return on ? (st ? st : 1) : 0
}
const NOTE = { cam: ['', 'ALLOW CAMERA', '', 'NO CAMERA'], mic: ['', 'ALLOW MIC', '', 'NO MIC'] }

function labelRow(ctx: WidgetContext): Layer[] {
  const out: Layer[] = []
  let note = ''
  KEYS.forEach((key, i) => {
    const st = stateOf(ctx.data, key), u = ui(ctx, key), pts = labelLine(SW.xs[i], SW.ws[i])
    note ||= NOTE[key][st]
    // on: the word in `value` over a dotted line (asking: the word pulses); off: `mid`. Hover and focus as on pond-koi
    const shown = st !== 1 || ctx.t % 1.2 < .8
    if (shown) out.push(caption(key === 'cam' ? 'CAMERA' : 'MIC', SW.xs[i], 0, 'left', st === 2 || st === 1 ? 'value' : 'mid'))
    if (st === 2) out.push(layer(T.dots(pts, OUTLINE.size * .8), 'value'))
    else if (u.hover) out.push(layer(at(T.dots(pts, OUTLINE.size), .5), 'value'))
    if (u.focus) out.push(marching(() => pts, clock(u, ctx.t), 0))
  })
  out.push(caption(note || 'HAND POND', 0, 0, 'left', 'idle'))
  const s = ui(ctx, 'pond')
  if (s.focus) out.push(marching(() => labelLine(1, SW.xs[0] - 8), clock(s, ctx.t), 0))
  return out
}

export const mirrorPond: WidgetPreset = {
  id: 'mirror-pond', name: 'Hand Pond', label: '', ...tile, fps: 30, media: 'camera',
  credit: [
    { by: ['Berthold K. P. Horn', 'Brian G. Schunck'], title: 'Determining optical flow (1981)', source: 'https://doi.org/10.1016/0004-3702(81)90024-2', note: 'the flow that steers the water' },
    { by: ['Dao Ho'], title: 'daoho.dev koi pond', source: 'https://www.daoho.dev/', note: 'the pond the koi card is after; none of its code' },
    ELIAS_WATER,
  ],
  defaults: { cam: 0, camState: 0, mic: 0, micState: 0 },
  controls,
  prepare: preparePond,
  layers: ctx => {
    mainThread()
    const pond = getPond(), raster = getRaster()
    const pure = pureDraw(ctx), f = frameOf(ctx, 'pond')
    if (f && !pure) { const pk = sensePokes(ctx); if (pk) f.pokes = pk }
    const st = worldAt(pond.world, ctx.t, f, pure, !ctx.reducedMotion), d = sense.drift
    drawKoiPond(pond, st, ctx.t, hourNow(), raster, { tilt: d[0] || d[1] ? [d[0], d[1]] : undefined })
    // until the camera is live: the hand, its rings and the prompt (#694); with it live, the pond as it was
    const cam = stateOf(ctx.data, 'cam'), rest = cam === 2 ? [] : drawRest(raster, ctx.t, !!ctx.reducedMotion, cam === 0)
    return [...labelRow(ctx), ...tileLayers(raster), ...rest]
  },
}

/** The card's world (checks and the probe, built lazily on first access). */
export const getMirrorPondWorld = getPond
/** Whether the scene is built yet (the first-draw check reads it). */
export const mirrorPondBuilt = (): boolean => pondCache !== undefined

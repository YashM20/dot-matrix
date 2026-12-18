/**
 * Mirror — live media (MASTER-PLAN P4 "webcam mirror", §8 halftone ladder + STBN).
 * `mirror-camera`: the webcam as a step-2 halftone with temporal stability (`halftoneStream`). Before the
 * user taps (and in snapshots/goldens) it shows a deterministic test portrait built from fields, so the
 * card is a pure function of ctx; the host feeds `ctx.media.camera` only after the toggle grants access.
 */
import { clamp, hash01 } from '../../engine/math'
import type { Control } from '../../engine/context'
import type { Field, Tone } from '../../engine/types'
import { createRaster, type Raster } from '../../engine/raster'
import { halftone, halftoneStream, halftoneSteps, type HalftoneStream, type HalftoneSteps } from '../../engine/halftone'
import { blueNoiseReady, stepBlueNoise } from '../../engine/halftone/mask'
import { frameMemo } from '../../engine/sampler/repeat'
import { LIVE_DOT, TILE, asLabel, layer, layoutFor, pureDraw, tileStyle, type WidgetContext, type WidgetPreset } from '../types'
import { runWarm, warmSlices, type WarmRunner } from '../warm'
import type { Layer } from '../../engine/types'
import { splitFlapText } from '../../engine/motion/text'
import { handAt, handPath } from '../../vision/synthetic'
import { mirrorPond } from './mirror-pond'

const T = layoutFor(TILE)
const N = TILE.cols - 1
/**
 * Halftone cards (photo exemption: no quantization): luminance is carried by dot size and tone. A lit dot's
 * value is .7 + .3·level, so opacity stays .76–1 (the smallest dots a touch dimmer) and empty cells are skipped
 * by the sampler; `sizeCurve` maps the value back to a size fraction of .3 + .7·level.
 */
const photoStyle = { ...tileStyle, sizeMin: 0, sizeMax: 1.2, quantizeSteps: 0, opacityMode: 'fromValue' as const, sizeCurve: (v: number) => (v - .7) / .3 * .7 + .3 }
/** First card row under the dot-drawn label. */
const TOP = 11
const LEVELS = 6

// ── test portrait: a head-and-shoulders study in card cells. Soft key light from the upper left (wrapped
// lambert), the backdrop brighter on the shadow side so both cheeks separate from it, spanning void →
// mid → highlight like a real webcam frame ─────────────────────────────────────────────────────────────
const HX = 72, HY = 64, RX = 30, RY = 38
const L = (() => { const x = -.45, y = -.4, z = .8, n = Math.hypot(x, y, z); return [x / n, y / n, z / n] })()
const H = (() => { const x = L[0], y = L[1], z = L[2] + 1, n = Math.hypot(x, y, z); return [x / n, y / n, z / n] })()
const ell = (x: number, y: number, cx: number, cy: number, rx: number, ry: number) => ((x - cx) / rx) ** 2 + ((y - cy) / ry) ** 2
/** Shoulder line: high at the neck, falling off to both sides. */
const shoulder = (x: number) => 114 + 20 * (1 - Math.exp(-(((x - HX) / 40) ** 2)))
/** Wrapped lambert (soft studio light): the terminator falls past 90°, so the shadow side keeps some form. */
const wrapLit = (nx: number, ny: number, nz: number) => Math.max(0, (nx * L[0] + ny * L[1] + nz * L[2] + .35) / 1.35)

/** Luma of the test portrait at card cell (x, y). `eyes` 1 = open, 0 = closed (blink). */
export function portrait(x: number, y: number, eyes = 1): number {
  // backdrop: dark behind the lit cheek, a soft glow behind the shadow side, a little lighter at the top
  let lum = .02 + .34 * Math.exp(-((x - 116) ** 2 + (y - 46) ** 2) / (2 * 34 ** 2)) + .04 * clamp(1 - y / 110)
  // torso: knit lit from the left, a V-neck of skin
  const st = shoulder(x)
  if (y >= st) {
    const lit = clamp(1 - (x - 10) / 130)
    lum = .14 + .34 * lit * lit + .03 * Math.sin(x * 1.4 + y * .5)
    if (y - st < 1.5 && x < HX - 10) lum += .2
    if (Math.abs(x - HX) < 10 - (y - st) * .12 - Math.max(0, y - st - 16) && y - st < 26) lum = .3 + .2 * clamp((HX + 8 - x) / 20)
  }
  // neck: skin in the jaw's shadow, the right side darker
  if (Math.abs(x - HX) < 12.5 && y > HY + RY * .5 && y < st + 3) {
    const shade = clamp((y - (HY + RY * .8)) / 9)
    lum = (.16 + .3 * shade) * (x < HX + 2 ? 1 : .7)
  }
  // ears
  for (const s of [-1, 1]) if (ell(x, y, HX + s * RX * .98, HY + 4, 4, 7) < 1) lum = s < 0 ? .5 : .22
  // head: a jaw-tapered ellipsoid
  const Y = (y - HY) / RY, rx = RX * (Y > 0 ? 1 - .25 * Y * Y : 1 - .05 * Y * Y), X = (x - HX) / rx, q = X * X + Y * Y
  // hair: a volume over the skull's top and sides, side-swept (lower on the right)
  const hq = ell(x, y, HX + 1, HY - 4, RX + 4, RY + 4), inHead = q < 1
  if (hq < 1 && Y < .05 && (!inHead || Y < -.5 + .3 * X * X + .08 * X)) {
    const nx = (x - HX - 1) / (RX + 4), ny = (y - HY + 4) / (RY + 4), nz = Math.sqrt(Math.max(0, 1 - nx * nx - ny * ny))
    const lam = wrapLit(nx, ny, nz)
    // strands: a fine sweep across the crown, brighter where lit
    return clamp(.1 + .32 * lam * lam + .07 * lam * Math.sin(x * .8 - y * .45 + 2 * Math.sin(y * .15)))
  }
  if (!inHead) return lum
  const nz = Math.sqrt(Math.max(0, 1 - q)), nx = X, ny = Y * .85, nn = Math.hypot(nx, ny, nz) || 1
  const lam = wrapLit(nx / nn, ny / nn, nz / nn), spec = Math.max(0, (nx * H[0] + ny * H[1] + nz * H[2]) / nn) ** 30
  lum = .12 + .7 * lam + .2 * spec
  // cheekbone highlight on the lit side
  lum += .06 * Math.exp(-(((X + .45) / .2) ** 2 + ((Y - .12) / .16) ** 2))
  const ax = Math.abs(X), side = X < 0 ? 1 : .75
  // brows
  // brows: arched, thinning toward the temples
  if (ax > .14 && ax < .62 && Math.abs(Y + .31 - 1.1 * (ax - .36) ** 2) < .036 * (1 - .5 * clamp((ax - .36) / .26))) lum *= .3
  // eye sockets, then the eyes
  const sock = ((ax - .36) / .26) ** 2 + ((Y + .12) / .14) ** 2
  if (sock < 1) lum *= .6 + .4 * sock
  if (eyes > .5) {
    const white = ((ax - .36) / .16) ** 2 + ((Y + .12) / .062) ** 2, iris = ((ax - .35) / .07) ** 2 + ((Y + .118) / .07) ** 2
    if (white < 1) lum = .62 * side
    if (iris < 1) lum = .05
    // one catch-light per eye, up and left of the pupil
    if (Math.abs(X - (Math.sign(X) * .35 - .03)) < .03 && Math.abs(Y + .14) < .022) lum = .9
  } else if (Math.abs(Y + .1) < .02 && ax > .22 && ax < .5) lum = .06
  // nose: shadow down the right of the bridge, a lit tip, nostrils, the shadow under it
  if (X > .04 && X < .16 && Y > -.04 && Y < .34) lum *= .6
  if (((X + .02) / .08) ** 2 + ((Y - .3) / .05) ** 2 < 1) lum = Math.min(1, lum + .14)
  if (((ax - .09) / .045) ** 2 + ((Y - .38) / .025) ** 2 < 1) lum = .08
  if (Y > .4 && Y < .45 && ax < .12) lum *= .7
  // mouth: a dark parting line, a shaded upper lip and a lit lower lip, the chin's shadow under it
  const ym = .6 + .14 * X * X
  if (ax < .28 && Math.abs(Y - ym) < .022) lum = .08
  else if (ax < .25 && Y < ym && Y > ym - .06) lum *= .78
  else if (ax < .2 && Y > ym && Y < ym + .07) lum = Math.min(1, lum * 1.1)
  if (ax < .24 && Y > ym + .1 && Y < ym + .14) lum *= .82
  return clamp(lum)
}

/** The portrait rasterized on the card grid below the label row (eyes open / closed). */
function portraitRaster(eyes: number, noise = 0): Raster {
  const r = createRaster(TILE, 'card', [0, TOP, N, N])
  for (let y = TOP; y <= N; y++) portraitRow(r, y, eyes, noise)
  return r
}
function portraitRow(r: Raster, y: number, eyes: number, noise: number): void {
  for (let x = 0; x <= N; x++) r.data[y * TILE.cols + x] = clamp(portrait(x, y, eyes) + (noise ? (hash01(x * 131 + y, 9) + hash01(x * 37 + y * 101, 4) - 1) * noise : 0))
}

// ── halftone raster → one multi-tone layer: level sets size, the band sets tone ───────────────────
const bandOf = (v: number): Tone => (v < .79 ? 'faint' : v < .85 ? 'mid' : v < .91 ? 'idle' : 'value')
type Box = [number, number, number, number]
const holeMasks = new Map<string, Uint8Array>()
/** 1 inside any of the inclusive cell boxes, cached per box set (the prompt plates are a handful). */
function holeMask(holes: Box[]): Uint8Array {
  const key = holes.join(';')
  let m = holeMasks.get(key)
  if (!m) {
    m = new Uint8Array(TILE.cols * TILE.rows)
    for (const [c0, r0, c1, r1] of holes) for (let y = r0; y <= r1; y++) m.fill(1, y * TILE.cols + c0, y * TILE.cols + c1 + 1)
    holeMasks.set(key, m)
  }
  return m
}
/** A halftone raster (on TILE) drawn as dots; cells inside `holes` are cleared (text moats). */
const liveVals = new Float32Array(TILE.cols * TILE.rows), liveTones = new Int8Array(TILE.cols * TILE.rows)
function dotsLayer(r: Raster, holes: Box[] = [], owned = false): Layer {
  const d = r.data, hole = holeMask(holes), { cols, rows } = TILE, kx = cols - 1, ky = rows - 1, len = cols * rows
  const vals = owned ? new Float32Array(len) : liveVals, tones = owned ? new Int8Array(len) : liveTones
  vals.fill(0); tones.fill(-1)
  const [c0, r0, c1, r1] = r.bounds ?? [0, 0, kx, ky]
  for (let y = r0; y <= r1; y++) {
    const row = y * cols
    for (let x = c0; x <= c1; x++) {
      const i = row + x, q = d[i]
      if (!q || hole[i]) continue
      const v = .7 + .3 * q
      vals[i] = v; tones[i] = v < .79 ? 0 : v < .85 ? 1 : v < .91 ? 2 : 3
    }
  }
  const field: Field = (u, v) => vals[Math.round(v * ky) * cols + Math.round(u * kx)]
  field.cells = { cols, rows, data: vals, tones }
  if (r.bounds) field.bounds = [...r.bounds]
  return { field, toneOf: bandOf }
}

const STEP2 = { step: 2 as const, levels: LEVELS }
let openRaster: Raster | undefined, openHalftone: Raster | undefined, shutHalftone: Raster | undefined
const getOpenRaster = () => (openRaster ??= portraitRaster(1))
const stillOpen = () => (openHalftone ??= halftone(getOpenRaster(), STEP2))
const stillShut = () => (shutHalftone ??= halftone(portraitRaster(0), STEP2))
/**
 * A still in slices (#707): the portrait 8 rows a slice, then its halftone 16 rows a slice, the same rasters
 * `stillOpen` and `stillShut` bake in one go. `keep` stores both when done (unless a frame baked them first).
 */
function stillSteps(eyes: number, keep: (raster: Raster, still: Raster) => void): () => boolean {
  let r: Raster | null = null, y = TOP, ht: HalftoneSteps | null = null
  return () => {
    r ??= createRaster(TILE, 'card', [0, TOP, N, N])
    if (y <= N) { for (const end = Math.min(N + 1, y + 8); y < end; y++) portraitRow(r, y, eyes, 0); return true }
    ht ??= halftoneSteps(r, STEP2)
    if (ht.step(16)) return true
    keep(r, ht.result()!)
    return false
  }
}
/** The first draw's warm-up: the blue-noise table, then the open-eyed still, a few ms a task. */
function prepareCamera(): WarmRunner | undefined {
  if (blueNoiseReady() && openHalftone) return undefined
  const open = stillSteps(1, (r, h) => { openRaster ??= r; openHalftone ??= h })
  return warmSlices(() => stepBlueNoise(240) || (!openHalftone && open()))
}
/** On live frames: the closed-eyed still bakes in the background, so the first blink (4.3 s in) doesn't bake it in a frame. */
let shutWarm = false
function warmShut(): void {
  if (shutWarm || shutHalftone || typeof window === 'undefined') return
  shutWarm = true
  warmSlices(stillSteps(0, (_r, h) => { shutHalftone ??= h }))(() => {})
}
const idleMemo = frameMemo()
/** In the sample worker: no `window`, so `warmShut` never runs there, and a frame there may bake the shut still itself. */
const IN_WORKER = typeof window === 'undefined' && 'WorkerGlobalScope' in globalThis
/** One temporal-stability stream per live camera raster (the host keeps one raster per capture). */
const streams = new WeakMap<Raster, HalftoneStream>()

/** Camera states the host writes to `data.camState`. */
export const CAM = { idle: 0, starting: 1, live: 2, denied: 3 } as const
const PROMPT: Record<number, string> = { [CAM.idle]: 'TAP TO START', [CAM.starting]: 'ALLOW CAMERA', [CAM.denied]: 'NO CAMERA' }
const cameraControl: Control = { key: 'cam', kind: 'toggle', box: [0, 0, 144, 144], label: 'Camera mirror: start or stop the webcam' }

/** A REC or LIVE word with the chrome's live dot (same size and column), both on the inset label row. */
const liveTag = (word: string) => [layer(T.text(word, 132, 1, { align: 'right' }), 'idle'), layer(T.dots([[TILE.cols - 4, 4]], LIVE_DOT), 'active')].map(asLabel)
/** Live: REC + the board's one red dot, top right. */
const REC = liveTag('REC')
/**
 * The label of a bleed card (no padding): drawn one cell in from the top and left edges, on REC's row, instead of
 * the chrome label at (0, 0), which would sit on the card's edge.
 */
const insetLabel = (s: string) => asLabel(layer(T.text(s, 1, 1), 'idle'))
const MIRROR_LABEL = insetLabel('MIRROR')
const prompts = new Map<string, Layer>()
const promptLayer = (s: string) => { let l = prompts.get(s); if (!l) prompts.set(s, (l = layer(T.text(s, 72, 130, { align: 'center' }), 'value'))); return l }

export const mirrorCamera: WidgetPreset = {
  id: 'mirror-camera', name: 'Mirror', label: '', group: 'photo', chrome: 'dots', bleed: true, animated: true, media: 'camera', idleWorker: true, grid: TILE, style: photoStyle,
  credit: { by: ['Robert Ulichney'], title: 'The void-and-cluster method for dither array generation (1993)', source: 'https://doi.org/10.1117/12.152707', note: 'the blue-noise thresholds' },
  defaults: { cam: 0, camState: 0 },
  controls: [cameraControl],
  prepare: prepareCamera,
  layers: ctx => {
    const { t, data, media, frame } = ctx, cam = media?.camera
    const state = cam ? CAM.live : data.cam && !data.camState ? CAM.starting : data.camState ?? CAM.idle
    if (cam && state === CAM.live) {
      let s = streams.get(cam)
      if (!s) streams.set(cam, (s = halftoneStream({ ...STEP2 })))
      return [
        dotsLayer(s.push(cam, frame ?? Math.round(t * 30)), [[0, 0, N, TOP - 1]]),
        MIRROR_LABEL, ...REC,
      ]
    }
    // test portrait: blinks for ~0.2 s every 4.5 s; the prompt pulses (on 0.8 s of each 1.2 s)
    // a live first draw that lands in a blink before the shut still has baked skips that blink, so no main-thread frame
    // bakes it. The sample worker draws this card while the camera is off (#794) and bakes it in its frame there
    const pure = pureDraw(ctx), blink = (t % 4.5) > 4.3 && (pure || IN_WORKER || !!shutHalftone)
    if (!pure) warmShut()
    const prompt = PROMPT[state] ?? PROMPT[CAM.idle], [pw] = T.size(prompt)
    const showPrompt = state !== CAM.idle || t % 1.2 < .8
    const plate: Box = [Math.round(72 - pw / 2) - 4, 126, Math.round(72 + pw / 2) + 3, 140]
    return idleMemo(`${blink ? 1 : 0}|${state}|${showPrompt ? 1 : 0}`, () => [
      dotsLayer(blink ? stillShut() : stillOpen(), [plate], true),
      MIRROR_LABEL,
      ...(showPrompt ? [promptLayer(prompt)] : []),
    ])
  },
}

// ── C6 camera magic: shared bits ─────────────────────────────────────────────────────────────────────
const tileUi = tileStyle
/** Two centred lines on the bottom plate: the call to action (pulsing when idle) and the privacy line. */
const PRIVACY = layer(T.text('VIDEO STAYS LOCAL', 72, 136, { align: 'center' }), 'mid')
const ctaCache = new Map<string, Layer>()
const cta = (s: string) => { let l = ctaCache.get(s); if (!l) ctaCache.set(s, (l = layer(T.text(s, 72, 126, { align: 'center' }), 'value'))); return l }
/** The scripted hand (synthetic camera path) in card cells: x across the card, y over the area below the label. */
const scriptedHand = (t: number) => { const p = handPath(t); return { x: 8 + p.x * 128, y: TOP + 4 + p.y * 112, down: p.pinch > .5 } }
/** The live pointer over the card (mouse, touch or the HAND-mode hand), if any. */
const livePointer = (ctx: WidgetContext) => ctx.pointers?.find(q => q.inside && !q.up)

// ── mirror-shadow: your silhouette as a shadow puppet on a lit wall, with depth parallax ─────────────
// A spotlight on the wall (far plane) and the silhouette's shadow (near plane) move against each other with
// device tilt, the pointer over the card, or a slow sway in the fixture. Live: the camera's foreground
// (`media.silhouette`: what differs from the room as first seen). Fixture: the test portrait's outline in the
// front row plus a scripted hand puppet moving through the light. The shadow's edge is thresholded: no grey fringe
// round the shape. Exception to "bigger elements use a coarser lattice" (#242, owner's call): the wall stays on a 2×
// lattice. On 3× the fingers shrink to single-dot stubs and the edge steps, so the hand loses its shape.
const WALL_K = 2, WALL_TOP = TOP + 1
const WALL = { cols: Math.floor(TILE.cols / WALL_K), rows: Math.floor((TILE.rows - WALL_TOP) / WALL_K) }
/** The test portrait's outline (head + hair + ears + neck + shoulders), 1 inside, in portrait cells. */
const inPortrait = (x: number, y: number) => {
  if (ell(x, y, HX + 1, HY - 4, RX + 4, RY + 4) < 1 || y >= shoulder(x)) return true
  if (Math.abs(x - HX) < 12.5 && y > HY + RY * .5) return true
  for (const s of [-1, 1]) if (ell(x, y, HX + s * RX * .98, HY + 4, 4, 7) < 1) return true
  const Y = (y - HY) / RY, rx = RX * (Y > 0 ? 1 - .25 * Y * Y : 1 - .05 * Y * Y)
  return ((x - HX) / rx) ** 2 + Y * Y < 1
}
/** The fixture's front row: the portrait outline at .75× with its head low on the left (an audience member). */
let audienceCache: Float32Array | undefined
const audience = () => {
  if (!audienceCache) {
    const m = new Float32Array(TILE.cols * TILE.rows)
    for (let y = 0; y < TILE.rows; y++) for (let x = 0; x < TILE.cols; x++) m[y * TILE.cols + x] = inPortrait(HX + (x - 34) / .75, HY + (y - 118) / .75) ? 1 : 0
    audienceCache = m
  }
  return audienceCache
}
const HAND_S = 30
const shadowTone = (v: number): Tone => (v >= .8 ? 'value' : v >= .55 ? 'idle' : v >= .3 ? 'mid' : 'faint')
const shadowControl: Control = { key: 'cam', kind: 'toggle', box: [0, 0, 144, 144], label: 'Shadow puppet: start or stop the webcam (video stays on this device)' }

/** Parallax in -1..1: device tilt, else the pointer over the card, else (fixture) a slow sway. */
function parallax(ctx: WidgetContext): [number, number] {
  const { data } = ctx
  if (data.tiltX !== undefined && data.tiltY !== undefined) return [data.tiltX, data.tiltY]
  const p = livePointer(ctx)
  if (p) return [clamp((p.x - 72) / 72, -1, 1), clamp((p.y - 78) / 66, -1, 1)]
  return [.7 * Math.sin(ctx.t * .9), .3 * Math.sin(ctx.t * .6 + 1)]
}

export const mirrorShadow: WidgetPreset = {
  id: 'mirror-shadow', name: 'Shadow', group: 'photo', chrome: 'dots', animated: true, media: 'camera', grid: TILE, style: tileUi,
  defaults: { cam: 0, camState: 0 },
  controls: [shadowControl],
  prepare: () => (audienceCache ? undefined : runWarm(() => (audience(), false))),
  layers: ctx => {
    const { t, data, media } = ctx, sil = media?.silhouette
    const live = !!sil, [px, py] = parallax(ctx)
    // far plane (wall + spot) shifts against the near plane (the shadow): depth from relative motion
    const lx = 72 - px * 4, ly = 72 - py * 3, sx = px * 9, sy = py * 6, R = 62
    const cols = TILE.cols, fixture = live ? null : audience(), hand = live ? null : handPath(t)
    const hx = hand ? 30 + hand.x * 90 : 0, hy = hand ? 40 + hand.y * 36 : 0
    // text plates stay clear (lattice dots would hide the label / prompt): rows under the label, the bottom two lines
    const plateTop = live ? 144 : 122
    /** Occlusion 0..1 at card cell (x, y) of the object plane. */
    const occ = (x: number, y: number) => {
      const c = Math.round(x), r = Math.round(y)
      if (c < 0 || r < 0 || c >= cols || r >= TILE.rows) return 0
      if (sil) return sil.data[r * cols + c]
      return fixture![r * cols + c] || (hand && handAt(x, y, hx, hy, HAND_S, hand.pinch) ? 1 : 0)
    }
    const field: Field = (u, v) => {
      const x = Math.round(u * (WALL.cols - 1)) * WALL_K + (WALL_K - 1) / 2, y = WALL_TOP + Math.round(v * (WALL.rows - 1)) * WALL_K + (WALL_K - 1) / 2
      if (y >= plateTop) return 0
      const d = Math.hypot(x - lx, y - ly), spot = d >= R ? 0 : d <= R - 7 ? 1 : (R - d) / 7
      const wall = .14 + .02 * Math.sin(x * .7 + y * .3)
      if (!spot) return wall
      // the shadow grows away from the lamp (×1.12 about the light); its edge is averaged over the site, then cut at
      // half, so the shape stays one crisp mass on the lattice
      const ox = lx + (x - lx) / 1.12 - sx, oy = ly + (y - ly) / 1.12 - sy
      const o = (occ(ox, oy) * 2 + occ(ox - 1, oy) + occ(ox + 1, oy) + occ(ox, oy - 1) + occ(ox, oy + 1)) / 6
      if (o >= .5) return wall
      return Math.max(wall, .36 + .64 * spot * (1 - .25 * (d / R) ** 2))
    }
    const wall: Layer = { ...T.lattice(WALL_K, 0, WALL_TOP).at(field), toneOf: shadowTone }
    const state = live ? CAM.live : data.cam && !data.camState ? CAM.starting : data.camState ?? CAM.idle
    if (live) return [wall, ...liveTag('LIVE')]
    const prompt = state === CAM.starting ? 'ALLOW CAMERA' : state === CAM.denied ? 'NO CAMERA' : 'TAP FOR YOUR SHADOW'
    const showPrompt = state !== CAM.idle || t % 1.2 < .8
    return [wall, ...(showPrompt ? [cta(prompt)] : []), PRIVACY]
  },
}

// ── mirror-conduct: wave to flip a split-flap word, pinch to grab the dots; HAND mode lives here ──────
// Any pointer conducts (mouse, touch, or the hand once HAND mode is on): a fast horizontal wave that changes
// direction flips the word; hovering scatters the dot field, pressing / pinching gathers it. The bottom plate
// toggles HAND mode for the whole page (the camera hand becomes a pointer for every card). With no pointer
// (snapshots, goldens, idle) a scripted hand conducts: a flip every 2.6 s, a pinch every 3 s.
const WORDS = ['HELLO', 'WAVES', 'PINCH', 'LOCAL', 'HANDS', 'MAGIC'], FLIP_EVERY = 2.6
const handControl: Control = { key: 'hand', kind: 'toggle', box: [0, 122, 144, 22], label: 'Hand mode: control every card with your hand (uses the camera; video stays on this device)' }
interface Conductor { word: number; prev: number; at: number; dir: number; lastT: number; seen: number }
/** Wave state for the live card (the scripted demo is a pure function of t). */
const conductor: Conductor = { word: 0, prev: 0, at: -99, dir: 0, lastT: -1, seen: -99 }
/** Cells per second of horizontal speed that count as a wave. */
const WAVE_SPEED = 110
const FIELD = { x0: 8, x1: 136, y0: 64, y1: 116, step: 4 }
const fieldSites: [number, number][] = []
for (let y = FIELD.y0; y <= FIELD.y1; y += FIELD.step) for (let x = FIELD.x0; x <= FIELD.x1; x += FIELD.step) fieldSites.push([x, y])
const FLAP = { flip: .045, stagger: .06 }
/** The pointer ring's radius in cells: tight while pressing / pinching. */
const ringR = (down: boolean) => (down ? 4 : 7)

function conduct(ctx: WidgetContext) {
  // a pure draw (#565: describe(), an export, X-ray) works on a copy, so the live wave state stays as it is
  const { t } = ctx, c = pureDraw(ctx) ? { ...conductor } : conductor, p = livePointer(ctx)
  if (t < c.lastT - .5) Object.assign(c, { word: 0, prev: 0, at: -99, dir: 0, seen: -99 }) // another clock (snapshot): start over
  c.lastT = t
  if (p) {
    c.seen = t
    const dir = Math.sign(p.vx)
    if (Math.abs(p.vx) > WAVE_SPEED && dir !== c.dir && t - c.at > .4) { c.prev = c.word; c.word = (c.word + 1) % WORDS.length; c.at = t; c.dir = dir }
    return { word: c.word, prev: c.prev, tau: t - c.at, p: { x: p.x, y: p.y, down: p.down, speed: Math.hypot(p.vx, p.vy) }, mode: p.id === 'hand' ? 'HAND' : 'POINTER' }
  }
  if (t - c.seen < 6) return { word: c.word, prev: c.prev, tau: t - c.at, p: null, mode: 'POINTER' }
  const k = Math.floor(t / FLIP_EVERY), s = scriptedHand(t)
  return { word: k % WORDS.length, prev: (k + WORDS.length - 1) % WORDS.length, tau: k ? t - k * FLIP_EVERY : 99, p: { ...s, speed: 0 }, mode: 'DEMO' }
}

export const mirrorConduct: WidgetPreset = {
  id: 'mirror-conduct', name: 'Conduct', group: 'composite', chrome: 'dots', animated: true, grid: TILE, style: tileUi,
  defaults: { hand: 0, handState: 0, handSeen: 0 },
  controls: [handControl],
  layers: ctx => {
    const { t, data } = ctx, { word, prev, tau, p, mode } = conduct(ctx)
    const text = splitFlapText(WORDS[prev], WORDS[word], tau, FLAP).text
    // the dot field: scattered away from a hovering pointer, gathered toward a pressing one
    const calm: [number, number][] = [], stirred: [number, number][] = []
    for (const [x0, y0] of fieldSites) {
      let x = x0, y = y0 + .6 * Math.sin(t * 1.6 + x0 * .21)
      if (p) {
        const dx = x - p.x, dy = y - p.y, r2 = dx * dx + dy * dy, r = Math.sqrt(r2) || 1
        if (p.down) { const k = .8 * Math.exp(-r2 / (2 * 20 * 20)); x -= dx * k; y -= dy * k }
        else { const push = (10 + Math.min(10, p.speed / 30)) * Math.exp(-r2 / (2 * 16 * 16)); x += dx / r * push; y += dy / r * push }
      }
      // a dot pushed up toward the WAVE / PINCH line drops out instead of piling up under it: two clear rows stay
      if (y < FIELD.y0 - 4) continue
      x = clamp(x, 1, 142); y = Math.min(y, FIELD.y1 + 4)
      ;(Math.abs(x - x0) + Math.abs(y - y0) > 3 ? stirred : calm).push([x, y])
    }
    const on = data.hand >= .5, hs = data.handState ?? 0
    const status = on ? (hs === 1 ? 'ALLOW CAMERA' : hs === 3 ? 'NO CAMERA' : data.handSeen ? 'HAND ON · TRACKING' : 'HAND ON · SHOW A HAND') : 'TAP FOR HAND MODE'
    const pulse = on || t % 1.2 < .8
    return [
      layer(T.big(text, 72, 20, { lattice: 3, align: 'center' }), 'value'),
      layer(T.text('WAVE: FLIP', 4, 50), 'idle'), layer(T.text('PINCH: GRAB', 140, 50, { align: 'right' }), 'idle'),
      layer(T.dots(calm, 1.3), 'mid'),
      layer(T.dots(stirred, 1.5), 'value'),
      // the pointer ring, only inside the field's rows: clear of the WAVE / PINCH line and the bottom plate (#242)
      ...(p && p.y - ringR(p.down) >= FIELD.y0 - 4 && p.y + ringR(p.down) <= FIELD.y1 + 4 ? [layer(T.dotRing(p.x, p.y, ringR(p.down), { spacing: 3, size: 1 }), p.down ? 'value' : 'idle')] : []),
      ...(on && hs === 2 ? liveTag(mode === 'HAND' ? 'HAND' : 'LIVE') : [asLabel(layer(T.text(mode, 143, 1, { align: 'right' }), 'mid'))]),
      ...(pulse ? [cta(status)] : []),
      PRIVACY,
    ]
  },
}

export const mirrorBoard: WidgetPreset[] = [mirrorCamera, mirrorShadow, mirrorConduct, mirrorPond]
/** The test portrait rasterized below the label row, optionally with deterministic sensor noise (tests, bench). */
export const mirrorPortrait = (eyes = 1, noise = 0): Raster => portraitRaster(eyes, noise)
/** The camera card's stills in slices and the shut still's state (the first-draw check drives them). */
export const mirrorCameraHooks = { stillSteps, shutBaked: () => !!shutHalftone }

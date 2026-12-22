/**
 * Board — LIGHT: the P3 Raster light stack on TILE cards (MASTER-PLAN §3.8).
 * Geometry is a signed distance → cached height + normal rasters; per frame only the light moves
 * (`lambert` / `phong`, one dot product per lattice dot). The lit surface sits on a 2× lattice so the
 * relief reads as big dots, and its tone is split into bands (faint → mid → idle, `value` for the
 * gloss), never one grey ramp. Red only on the ON AIR sign (emissive = live) and SECTOR LIGHT's red sector (`./light-sector.ts`). Every card stays a dark inset on a light page (`inset: 'dark'`).
 */
import { blur, createRaster, outline, rasterize, sample, type Raster } from '../../engine/raster'
import { bloom, emissive, fabric, STUDIO, heightRaster, hourOf, illuminate, lambert, metal, normalRaster, phong, sdfBox, sdfCircle, sdfRing, sdfSubtract, sdfUnion, stackHeights, sunAt, torch, type HeightRaster, type Light, type NormalRaster, type Vec3 } from '../../engine/light'
import type { Control } from '../../engine/context'
import { latticeGrid } from '../../engine/sampler/gridSampler'
import { smoothstep } from '../../engine/math'
import type { Field, Layer, Tone } from '../../engine/types'
import { TILE, dim, layer, layoutFor, pureDraw, tileStyle, type WidgetContext, type WidgetPreset } from '../types'
import { sectorCards } from './light-sector'
import { warmSlices, type WarmRunner } from '../slices'

const T = layoutFor(TILE)
/** The lit surfaces' lattice: 2 card cells per dot, anchored at the card origin (72 × 72 dots). */
const K = 2, LG = latticeGrid(TILE, K), LAT = T.lattice(K, 0, 0)
/** Card cell → lattice cell (the inverse of the sampler's lattice centre mapping). */
const toLat = (c: number) => (c + .5) / K - .5
const BODY = { lattice: 1.3 }
/**
 * Built on first use, never at import (#794): ALL's search and every card page with a LIGHT card load this chunk, and
 * its rasters (heights, normals, blooms) took 62 to 97 ms at 4x CPU in the module's evaluation.
 */
const once = <V>(make: () => V) => { let v: V | undefined; return () => (v ??= make()) }
/** How many of the board's lazy assets are built (a check reads it: loading the module builds none). */
let builtCount = 0
const lazy = <V>(make: () => V) => once(() => { builtCount++; return make() })
export const lightBuilt = () => builtCount

/**
 * Tone bands of one lit field: each band is its own layer, so the shadow side drops to faint and the
 * lit side climbs to idle. Values outside a band are 0 there (the bands never overlap).
 */
const BANDS: [number, number, Tone][] = [[.06, .3, 'faint'], [.3, .62, 'mid'], [.62, 2, 'idle']]
const same = (f: Field) => f
function banded(f: Field, bands = BANDS, cut = same): Layer[] {
  return bands.map(([lo, hi, tone]) => {
    const g: Field = (u, v) => { const x = f(u, v); return x >= lo && x < hi ? x : 0 }
    g.bounds = f.bounds
    return layer(LAT.at(cut(g)), tone)
  })
}
/**
 * Gloss on a lit surface: the diffuse bands, then the specular highlight as one `value` dot at its peak, sized to the
 * cells at half the peak or more, with the lattice dots under it cleared. No cluster of small bright dots round it.
 */
function gloss(diffuse: Field, specular: Field, from: number, bands = BANDS): Layer[] {
  const { dot, cut } = T.peak(K, [0, 0], specular, { from, top: .5 })
  return [...banded(diffuse, bands, cut), ...(dot ? [layer(dot, 'value')] : [])]
}

// ── TORCH ───────────────────────────────────────────────────────────────────
// A round power button: a domed plate with the power glyph raised out of it. The pointer is a torch
// held over the card; without one the torch circles slowly. Keyboard: the XY control parks it.
const BTN = { cx: 35.75, cy: 37.5, r: 27 }
/**
 * The button's rasters, built a stage a slice (#794): the plate, the rim round it, the raised glyph, then the normals of
 * the two stacked. The first draw built them all in one go: /widget/light-torch/'s longest task.
 */
const torchParts: { plate?: HeightRaster; rim?: Field; raised?: HeightRaster; button?: NormalRaster } = {}
const TORCH_STAGES: (() => void)[] = [
  () => { torchParts.plate = heightRaster(sdfCircle(LG, BTN.cx, BTN.cy, BTN.r), { shape: 'round', width: 7, height: 5 }, LG) },
  /** A one-dot contour just outside the plate, so the button keeps its edge on the side the torch leaves dark. */
  () => { const p = torchParts.plate!; torchParts.rim = dim(sample(outline({ ...p, data: p.mask }, 1, { side: 'outer' })), .45) },
  () => {
    const glyph = sdfUnion(
      sdfSubtract(sdfRing(LG, BTN.cx, BTN.cy + 1.5, 12.5, 2.3), sdfBox(LG, BTN.cx, BTN.cy - 10, 5.6, 6)),
      sdfBox(LG, BTN.cx, BTN.cy - 6, 2.3, 8.5, 2.3),
    )
    torchParts.raised = heightRaster(glyph, { shape: 'round', width: 2.3, height: 3 }, LG)
  },
  () => { torchParts.button = normalRaster(stackHeights(torchParts.plate!, torchParts.raised!)) },
]
let torchStage = 0
/** One more stage of the button; false once it is built. */
const torchStep = (): boolean => { if (torchStage < TORCH_STAGES.length) TORCH_STAGES[torchStage++](); return torchStage < TORCH_STAGES.length }
const torchAssets = lazy(() => {
  while (torchStep()) { /* a stage a step */ }
  return { rim: torchParts.rim!, button: torchParts.button! }
})
/**
 * The warm-up before the first draw (`prepare`, #794): the button's rasters, a stage a slice. A run that skips it
 * draws the same frame.
 */
export const prepareTorch = (): WarmRunner | undefined => (torchStage < TORCH_STAGES.length ? warmSlices(torchStep) : undefined)
/** The idle torch: a slow circle round the button. */
const orbitAt = (t: number): [number, number] => { const a = t * .45 - 2.2; return [BTN.cx + 22 * Math.sin(a), BTN.cy - 22 * Math.cos(a)] }
/** Seconds the light takes to glide from one source (pointer, keyboard, orbit) to the next. */
const HANDOFF = .5
/**
 * The light's last place and its handoff in flight. A frame more than a few ticks after the last one starts from the
 * orbit (a still, a golden, or the idle orbit sampled off this thread), so a static render is always the plain orbit.
 */
const glide = { src: 'orbit', from: [0, 0] as [number, number], at: -Infinity, x: 0, y: 0, t: -Infinity }
function torchLight(ctx: WidgetContext): Light {
  // a pure draw (#565: describe(), an export, X-ray) glides a copy, so the live light stays where it is
  const p = ctx.pointers?.find(q => q.inside && !q.up), t = ctx.t, g = pureDraw(ctx) ? { ...glide } : glide
  const [src, x, y]: [string, number, number] = p ? ['pointer', toLat(p.x), toLat(p.y)]
    : ctx.focus === 'lx' ? ['key', ctx.data.lx * (LG.cols - 1), (1 - ctx.data.ly) * (LG.rows - 1)]
    : ['orbit', ...orbitAt(t)]
  if (!(t >= g.t && t - g.t < .25)) { g.src = 'orbit'; g.at = -Infinity; [g.x, g.y] = orbitAt(t) }
  if (src !== g.src) { g.src = src; g.from = [g.x, g.y]; g.at = t }
  // ease-out: the light leaves at once toward the new source and settles on it (under reduced motion it jumps)
  const k = ctx.reducedMotion ? 1 : Math.min(1, (t - g.at) / HANDOFF), e = 1 - (1 - k) ** 3
  g.x = g.from[0] + (x - g.from[0]) * e; g.y = g.from[1] + (y - g.from[1]) * e; g.t = t
  return torch(g.x, g.y, 22, 160)
}
const TORCH_BANDS: [number, number, Tone][] = [[.08, .4, 'faint'], [.4, .8, 'mid'], [.8, 2, 'idle']]
/**
 * A cell alone in its band (no 8-neighbour in the same band or above) drops to its brightest neighbour's value, so a
 * glyph slope that catches the torch on one cell never reads as a stray dot. The faint band is left as it is.
 */
function settle(r: Raster, bands: [number, number, Tone][]): Raster {
  const { cols, rows } = r.grid, d = r.data, band = new Int8Array(d.length)
  for (let i = 0; i < d.length; i++) band[i] = bands.findIndex(([lo, hi]) => d[i] >= lo && d[i] < hi)
  for (let y = 1; y < rows - 1; y++) for (let x = 1; x < cols - 1; x++) {
    const i = y * cols + x
    if (band[i] < 1) continue
    let alone = true, top = 0
    for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
      const j = i + dy * cols + dx
      if (j === i) continue
      if (band[j] >= band[i]) alone = false
      top = Math.max(top, d[j])
    }
    if (alone) d[i] = top
  }
  return r
}
export const lightTorch: WidgetPreset = {
  id: 'light-torch', name: 'Torch', group: 'composite', inset: 'dark', chrome: 'dots', animated: true, grid: TILE, style: tileStyle,
  defaults: { lx: .3, ly: .7 },
  controls: [{ key: 'lx', keyY: 'ly', kind: 'xy', box: [16, 18, 112, 112], label: 'Torch position' }],
  prepare: prepareTorch,
  layers: ctx => {
    const { rim, button } = torchAssets()
    const into = createRaster(button.grid, button.space), { specular } = illuminate(button, torchLight(ctx), { ambient: .04, shininess: 24, into })
    const diffuse = sample(settle(into, TORCH_BANDS))
    // the flat face sits in the mid band; only slopes turned to the torch climb to idle, the far ones fall to faint
    return [layer(LAT.at(rim), 'mid'), ...gloss(diffuse, specular, .35, TORCH_BANDS)]
  },
}

// ── ORB ─────────────────────────────────────────────────────────────────────
// A gloss sphere under the board's sun (the time-of-day light): Lambert body in three bands,
// the Phong highlight two size steps up, and a soft contact shadow cut out of a faint floor.
const ORB = { cx: 35.75, cy: 33, r: 21 }
const orbAssets = lazy(() => {
  const sphere = normalRaster(heightRaster(sdfCircle(LG, ORB.cx, ORB.cy, ORB.r), { width: ORB.r }, LG))
  /** The orb's own coverage: the floor never shows through its dark underside. */
  return { sphere, bodyMask: sample({ ...sphere, data: sphere.mask }) }
})
/**
 * The board-wide light: the sun of the wall-clock hour (`sunAt`), shared by the orb and the materials,
 * so the whole board is lit from one side and the light walks across it over the day.
 */
function boardSun() { return sunAt(hourOf(new Date())) }
/** Floor: a pool of dots under the orb, fading out to the sides (a table top seen at a low angle). */
const floorDots: Field = (u, v) => {
  const x = u * (LG.cols - 1) - ORB.cx, y = v * (LG.rows - 1) - 59.5, e = Math.sqrt((x / 33) ** 2 + (y / 6.5) ** 2)
  return e > 1 ? 0 : .62 * (1 - smoothstep(.55, 1, e))
}
floorDots.bounds = [0, 52, LG.cols - 1, 67]
function contactShadow(L: readonly [number, number, number]): Field {
  // the shadow slides away from the sun along the floor; its blur is precomputed per quantized offset
  const dx = Math.round(-L[0] / Math.max(.2, L[2]) * 6)
  let f = shadows.get(dx)
  if (!f) {
    const s = rasterize((u, v) => { const x = u * (LG.cols - 1) - ORB.cx - dx, y = v * (LG.rows - 1) - 55; return (x / 13) ** 2 + (y / 3) ** 2 <= 1 ? 1 : 0 }, LG)
    shadows.set(dx, (f = sample(blurred(s))))
  }
  return f
}
const shadows = new Map<number, Field>()
const blurred = (r: Raster) => { const b = blur(r, 2.5); for (let i = 0; i < b.data.length; i++) b.data[i] = Math.min(1, b.data[i] * 1.5); return b }
export const lightOrb: WidgetPreset = {
  // the light is the sun of the wall-clock hour: re-sampled on the minute tick, no frame loop
  id: 'light-orb', name: 'Orb', group: 'composite', inset: 'dark', chrome: 'dots', clock: true, grid: TILE, style: tileStyle,
  layers: () => {
    const { sphere, bodyMask } = orbAssets()
    const L = boardSun(), diffuse = lambert(sphere, L, { ambient: .16 }), specular = phong(sphere, L, [0, 0, 1], 60)
    const shadow = contactShadow(L), floor: Field = (u, v) => floorDots(u, v) * (1 - shadow(u, v)) * (1 - bodyMask(u, v))
    floor.bounds = floorDots.bounds
    return [layer(LAT.at(floor), 'mid'), ...gloss(diffuse, specular, .3)]
  },
}

// ── ON AIR ──────────────────────────────────────────────────────────────────
// Emissive: the sign's letters are the accent, their bloom (blurred on the letters' own lattice, a
// one-dot moat cut out) glows around them in activeDim and breathes slowly, like a lamp warming.
const SIGN = { k: 1.6, text: 'ON AIR', y: 52 }
const SIGN_LAT = T.lattice(SIGN.k, 0, 0), SG = latticeGrid(TILE, SIGN.k)
const SIGN_W = T.size(SIGN.text, { smooth: true })[0], SIGN_X = Math.round((SG.cols - SIGN_W) / 2), SIGN_Y = Math.round(SIGN.y / SIGN.k)
/** Closed counters (the insides of O, A and R): cells off the letters that a flood from the grid's edge never reaches. */
const counters = (r: Raster): Uint8Array => {
  const { cols, rows } = r.grid, out = new Uint8Array(cols * rows).fill(1), stack: number[] = []
  const push = (x: number, y: number) => { const i = y * cols + x; if (x >= 0 && y >= 0 && x < cols && y < rows && out[i] && r.data[i] < .5) { out[i] = 0; stack.push(i) } }
  for (let x = 0; x < cols; x++) { push(x, 0); push(x, rows - 1) }
  for (let y = 0; y < rows; y++) { push(0, y); push(cols - 1, y) }
  while (stack.length) { const i = stack.pop()!, x = i % cols, y = (i - x) / cols; push(x + 1, y); push(x - 1, y); push(x, y + 1); push(x, y - 1) }
  for (let i = 0; i < out.length; i++) if (r.data[i] >= .5) out[i] = 0
  return out
}
const onAirAssets = lazy(() => {
  // the bloom's mask is the plain glyph at 2×2 per pixel; the letters themselves are that glyph on a lattice twice as coarse
  const letters = SIGN_LAT.text(SIGN.text, SIGN_X, SIGN_Y, { scale: 2 }), shown = T.big(SIGN.text, SIGN_X * SIGN.k, SIGN_Y * SIGN.k, { lattice: SIGN.k * 2 })
  const signR = rasterize(letters, SG), glowR = bloom(signR, 4.5, { strength: 1, gap: 1 })
  // a lamp's halo falls off slower than a gaussian: lift the tail so the outer dots still read. The counters stay dark,
  // so the letters read as letters and the glow sits round them.
  const holes = counters(signR)
  for (let i = 0; i < glowR.data.length; i++) glowR.data[i] = holes[i] ? 0 : glowR.data[i] ** .7
  return { letters: shown, glow: sample(glowR), frame: signFrame() }
})
/** The sign's frame: a dotted rounded rectangle on the card pitch, in mid, a few cells clear of the bloom. */
function signFrame() {
  const x0 = 6, y0 = 34, w = 132, h = 62, r = 10, spacing = 3.3, pts: [number, number][] = []
  const straightW = w - 2 * r, straightH = h - 2 * r, per = 2 * (straightW + straightH) + 2 * Math.PI * r, n = Math.round(per / spacing), step = per / n
  for (let i = 0; i < n; i++) {
    let d = i * step
    const seg = (len: number) => { const hit = d < len; if (!hit) d -= len; return hit }
    if (seg(straightW)) { pts.push([x0 + r + d, y0]); continue }
    if (seg(Math.PI * r / 2)) { const a = d / r; pts.push([x0 + w - r + r * Math.sin(a), y0 + r - r * Math.cos(a)]); continue }
    if (seg(straightH)) { pts.push([x0 + w, y0 + r + d]); continue }
    if (seg(Math.PI * r / 2)) { const a = d / r; pts.push([x0 + w - r + r * Math.cos(a), y0 + h - r + r * Math.sin(a)]); continue }
    if (seg(straightW)) { pts.push([x0 + w - r - d, y0 + h]); continue }
    if (seg(Math.PI * r / 2)) { const a = d / r; pts.push([x0 + r - r * Math.sin(a), y0 + h - r + r * Math.cos(a)]); continue }
    if (seg(straightH)) { pts.push([x0, y0 + h - r - d]); continue }
    const a = d / r; pts.push([x0 + r - r * Math.cos(a), y0 + r - r * Math.sin(a)])
  }
  return T.dots(pts, 1.5)
}
export const lightOnAir: WidgetPreset = {
  // no label row: the sign says ON AIR (#699)
  id: 'light-on-air', name: 'On Air', label: '', group: 'composite', inset: 'dark', chrome: 'dots', animated: true, grid: TILE, style: tileStyle,
  layers: ({ t }) => {
    const { frame, glow, letters } = onAirAssets()
    return [
      layer(frame, 'mid'),
      layer(SIGN_LAT.at(dim(glow, .78 + .14 * Math.sin(t * 1.7))), 'activeDim'),
      layer(letters, 'active'),
      layer(T.big('STUDIO 2', 72, 116, { ...BODY, align: 'center' }), 'idle'),
    ]
  },
}

// ── MATERIALS ───────────────────────────────────────────────────────────────
// One ball, six dot vocabularies (src/engine/light/material.ts), all under the board's light: the sun
// of the wall-clock hour (`sunAt`), or the pointer as a torch while it is over the card.
const BALL = { cx: 35.75, cy: 36.5, r: 22 }
const BALL_SDF = sdfCircle(LG, BALL.cx, BALL.cy, BALL.r)
const ballNormals = lazy(() => normalRaster(heightRaster(BALL_SDF, { width: BALL.r }, LG)))
const AT = { lattice: K, origin: [0, 0] as [number, number] }
/**
 * The board light: the pointer as a torch over this card (or the torch control while it has keyboard
 * focus), else the sun of the current hour.
 */
function boardLight(ctx: WidgetContext): Light {
  const p = ctx.pointers?.find(q => q.inside && !q.up)
  if (p) return torch(toLat(p.x), toLat(p.y), 34, 150)
  // the keyboard's 0..1 values span the control's box, as the pointer's do (y up)
  if (ctx.focus === 'lx') { const [bx, by, bw, bh] = TORCH.box; return torch(toLat(bx + ctx.data.lx * bw), toLat(by + (1 - ctx.data.ly) * bh), 34, 150) }
  return boardSun()
}
const caption = (s: string) => layer(T.big(s, 72, 126, { lattice: 1, align: 'center' }), 'mid')
/** The torch: a control over the ball, so the pointer reaches the card (the host only tracks pointers on cards with controls). */
const TORCH: Control = { key: 'lx', keyY: 'ly', kind: 'xy', box: [16, 16, 112, 104], label: 'Torch position' }
/**
 * A lit material card follows the board sun (the wall clock, so `clock`) and the torch while it is in use (input keeps
 * the card live). None reads `t`, so none runs a frame loop. The emissive ball lights itself and is a plain still.
 */
function materialCard(id: string, name: string, note: string, body: (ctx: WidgetContext) => Layer[], lit = true): WidgetPreset {
  return {
    id, name, group: 'composite', inset: 'dark', chrome: 'dots', ...(lit ? { clock: true } : {}), grid: TILE, style: tileStyle,
    ...(lit ? { defaults: { lx: .3, ly: .7 }, controls: [TORCH] } : {}),
    layers: ctx => [...body(ctx), caption(note)],
  }
}
/** The lit bulb: full dots, one size step down on the outer ring (the limb of a glowing ball). */
const ballLight = lazy(() => rasterize((u, v) => { const d = BALL_SDF(u, v); return d > 0 ? 0 : d > -5 ? .75 : 1 }, LG))
/** The board light as a unit direction seen from the ball (a torch: from the ball's centre). */
function dirOf(light: Light): Vec3 {
  const v: Vec3 = Array.isArray(light) ? light as Vec3 : [(light as { at: Vec3 }).at[0] - BALL.cx, (light as { at: Vec3 }).at[1] - BALL.cy, (light as { at: Vec3 }).at[2]]
  const k = 1 / (Math.hypot(v[0], v[1], v[2]) || 1)
  return [v[0] * k, v[1] * k, v[2] * k]
}
/** Per-cell field over the ball's normals (mask ≥ .5), as a lattice-cell raster. */
function ballCells(fn: (nx: number, ny: number, nz: number) => number): Field {
  const n = ballNormals(), out = createRaster(n.grid, n.space, n.bounds), cols = n.grid.cols, b = n.bounds ?? [0, 0, cols - 1, n.grid.rows - 1]
  for (let r = b[1]; r <= b[3]; r++) for (let c = b[0]; c <= b[2]; c++) { const i = r * cols + c; if (n.mask[i] >= .5) out.data[i] = fn(n.x[i], n.y[i], n.z[i]) }
  return sample(out)
}
/** The lacquer ball's limb: the outer ring (nz below `LIMB`), held at one faint size where the body fades out on the dark side. */
const LIMB = .3, LIMB_VALUE = .5
const GLOSS_BODY: [number, number, Tone][] = [[.06, .26, 'faint'], [.26, .5, 'mid'], [.5, 2, 'idle']]
/**
 * Black lacquer: a dark Lambert body (void on the shadow side, never past idle), the window's
 * highlight as a hard two-step spot (one `value` dot in an `idle` ring) held out toward the lit limb (the highlight's light is the
 * board light dropped to a low 20°, so it never sits at the centre), and the floor's reflection as a thin
 * `mid` crescent on the shadow-side rim: the three reads that make a ball look lacquered.
 */
function lacquer(light: Light): Layer[] {
  const L = dirOf(light), h = Math.hypot(L[0], L[1]), hx = h > .15 ? L[0] / h : -.6, hy = h > .15 ? L[1] / h : -.8
  const e = 20 * Math.PI / 180, H = [hx * Math.cos(e), hy * Math.cos(e), Math.sin(e)]
  // half vector of the low light and the viewer: where the highlight lands
  const hn = Math.hypot(H[0], H[1], H[2] + 1), Hx = H[0] / hn, Hy = H[1] / hn, Hz = (H[2] + 1) / hn
  const spec = ballCells((nx, ny, nz) => { const s = Math.max(0, nx * Hx + ny * Hy + nz * Hz) ** 60; return s > .45 ? 1 : s > .1 ? .75 : 0 })
  const body = ballCells((nx, ny, nz) => {
    const d = Math.max(0, nx * L[0] + ny * L[1] + nz * L[2])
    if (Math.max(0, nx * Hx + ny * Hy + nz * Hz) ** 60 > .1) return 0 // the highlight replaces the body under it
    const rim = nz < .3 && nx * hx + ny * hy < -.25 ? .4 : 0 // floor bounce on the far rim
    const lit = .95 * d ** 1.25
    // the limb keeps one faint size where the body fades out, so the outline stays whole on the dark side (-1 marks it)
    return !rim && nz < LIMB && lit < .26 ? -1 : Math.max(rim, lit)
  })
  const rimOnly: Field = (u, v) => { const x = body(u, v); return x === .4 ? .5 : 0 }
  rimOnly.bounds = body.bounds
  const limb: Field = (u, v) => (body(u, v) === -1 ? LIMB_VALUE : 0)
  limb.bounds = body.bounds
  const lit: Field = (u, v) => { const x = body(u, v); return x === .4 || x < 0 ? 0 : x }
  lit.bounds = body.bounds
  // the spot's hard core is one white dot; the rest of the spot steps down to an idle ring round it
  const { dot, cut } = T.peak(K, [0, 0], spec, { from: .5 })
  const halo: Field = (u, v) => (spec(u, v) > 0 ? .7 : 0)
  halo.bounds = spec.bounds
  return [...banded(lit, GLOSS_BODY), layer(LAT.at(limb), 'faint'), layer(LAT.at(rimOnly), 'mid'), layer(LAT.at(cut(halo)), 'idle'), ...(dot ? [layer(dot, 'value')] : [])]
}
/**
 * Fabric's shadow side keeps its weave: a floor of light, the Bayer dither to one size step. The lit side climbs
 * the whole step range (in `idle`, never `value`), so the ball shows a lit side and a shadow side, as cloth does.
 */
const FABRIC_AMBIENT = .22, FABRIC_TOP = 4
/** Velvet sheen: cloth brightens where it turns away from the eye: a rim of `mid` round the shadow side, so the dark half keeps its edge. */
function velvet(light: Light): Layer[] {
  const L = dirOf(light)
  const sheen = ballCells((nx, ny, nz) => (nz < .34 && nx * L[0] + ny * L[1] < .1 ? .5 : 0))
  const cloth = fabric(ballNormals(), light, { ...AT, ambient: FABRIC_AMBIENT, top: FABRIC_TOP }).cloth
  const under: Field = (u, v) => (sheen(u, v) ? 0 : cloth(u, v))
  under.bounds = cloth.bounds
  return [...banded(under, [[.1, .3, 'faint'], [.3, .6, 'mid'], [.6, 2, 'idle']]), layer(LAT.at(sheen), 'mid')]
}
export const lightGloss = materialCard('light-gloss', 'Gloss', 'LACQUER', ctx => lacquer(boardLight(ctx)))
/** The halo stops at lattice row 61 (card row 122.5): a clear moat above the caption at row 126. */
const aboveCaption = (l: Layer): Layer => {
  const f = l.field, g: Field = (u, v) => (Math.round(v * (LG.rows - 1)) > 61 ? 0 : f(u, v))
  g.bounds = f.bounds
  return { ...l, field: g }
}
export const lightEmissive = materialCard('light-emissive', 'Emissive', 'BLOOM', () => emissive(ballLight(), { ...AT, radius: 4.5, lift: .7, coreTone: 'value', haloBands: [[.1, .45, 'faint'], [.45, 2, 'mid']] }).layers.map(aboveCaption), false)
/** The studio with a flatter horizon: a near-level line reads as the room's horizon, where a steep bend read as a frowning mouth. */
const METAL_STUDIO = { ...STUDIO, bend: .12 }
export const lightMetal = materialCard('light-metal', 'Metal', 'ENVIRONMENT', ctx => metal(ballNormals(), boardLight(ctx), { ...AT, studio: METAL_STUDIO }).layers)
export const lightFabric = materialCard('light-fabric', 'Fabric', 'BAYER 4', ctx => velvet(boardLight(ctx)))

export const lightBoard = [lightTorch, lightOrb, lightOnAir, lightGloss, lightEmissive, lightMetal, lightFabric, ...sectorCards]
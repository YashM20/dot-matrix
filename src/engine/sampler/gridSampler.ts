import type { DotInstance, DotStyle, Field, GridConfig, JointGeom, Layer, ThemeTokens, Tone } from '../types'
import { mulberry32 } from './jitter'
import { coverExponent, hides, squareLike } from './cover'
import { easedRoundness } from '../renderer/shapePath'
import { samplerExt, type JoinFrame } from './ext'
import { keepDots, keepInto, repeatDots, repeatInto } from './repeat'
import { acquireDotBuffer, paletteOf, pushDot, reserve, toneIndex, type DotBuffer } from '../buffer/dotBuffer'
/**
 * Canonical tone mapping — single source of truth for dot color by value.
 * Thresholds mirror DESIGN.md Dot Grey Scale:
 *   value ≤ 0.34  → dotFaint  (≈ bottom third)
 *   value ≤ 0.67  → dotMid    (≈ middle third)
 *   value ≤ 1     → dotIdle   (≈ top third, brightest static)
 * dotActive is never returned here — widgets opt into it via a layer tone.
 */
export function colorFor(value: number, theme: ThemeTokens): string {
  if (value <= 0.34) return theme.dotFaint ?? theme.dotIdle
  if (value <= 0.67) return theme.dotMid ?? theme.dotIdle
  return theme.dotIdle
}
export function toneColor(tone: Tone | undefined, value: number, theme: ThemeTokens): string {
  switch (tone) {
    case 'active': return theme.dotActive
    case 'activeDim': return theme.dotActiveDim ?? theme.dotActive
    case 'value': return theme.value ?? theme.dotIdle
    case 'idle': return theme.dotIdle
    case 'mid': return theme.dotMid ?? theme.dotIdle
    case 'faint': return theme.dotFaint ?? theme.dotIdle
    default: return colorFor(value, theme)
  }
}
export type ColorFor = (value: number, theme: ThemeTokens) => string

const safe = (x: number) => (x > 0 && x < Infinity ? (x < 1 ? x : 1) : 0)
/** u/v for a cell centre — the same mapping every generator and layout helper relies on. */
export const cellU = (col: number, cols: number) => (cols === 1 ? 0.5 : col / (cols - 1))
/** One cell in u (or v) on an `n`-wide grid: the footprint a `Field.footprint` field is called with. */
const step = (n: number) => 1 / Math.max(1, n - 1)
/** `f` as the sampler calls it: a `footprint` field gets the cell (du, dv) too; any other field is `f` itself, called with (u, v). */
const withCell = (f: Field, du: number, dv: number): Field => (f.footprint ? (u, v) => f(u, v, du, dv) : f)

/** The value a dot is drawn with — quantized for UI styles. Visibility and cover decisions use this, not the raw value. */
const qM = (steps?: number) => (steps !== undefined && Number.isFinite(steps) && steps >= 2 ? steps - 1 : 0)
const quant = (v: number, m: number) => (m ? Math.round(v * m) / m : v)
const shown = (value: number, style: DotStyle) => quant(value, qM(style.quantizeSteps))
/** A positive, finite lattice/size factor (bad input falls back to 1 instead of throwing or flipping radii). */
const factor = (k: number | undefined) => (k !== undefined && Number.isFinite(k) && k > 0 ? k : 1)
/** A layer's lattice factors per axis: `lattice` (square cells) or `[kx, ky]` (rect cells, squares Q2). */
export const factors = (k: Layer['lattice']): [number, number] => (Array.isArray(k) ? [factor(k[0]), factor(k[1])] : [factor(k), factor(k)])
/** A bar / line axis ('x' / 'y'), or undefined ('both', unset). */
const axisOf = (l: Layer) => (l.sizeAxis === 'both' ? undefined : l.sizeAxis)

/**
 * Where emitted dots go: a `DotInstance[]` (the classic API) or a struct-of-arrays `DotBuffer`.
 * One object shape for both (a branch, not a virtual call, keeps `emit` monomorphic). `tone` is a
 * `TONE` index; the array path resolves it through `palette`, or uses `fixed` when set.
 */
interface Sink {
  dots: DotInstance[] | null; buf: DotBuffer | null; palette: readonly string[]; fixed: string | undefined; shape: DotStyle['shape']; roundness: number | undefined
  /** Card pitch (px) and whether the style is square-like (the `{grid.gap}` clamp); the frame's joint table once a join pass ran. */
  pitch: number; square: boolean; joints: JointGeom[] | null
}
const sinkOf = (dots: DotInstance[] | null, buf: DotBuffer | null, palette: readonly string[], style: DotStyle, pitch: number): Sink =>
  ({ dots, buf, palette, fixed: undefined, shape: style.shape, roundness: style.cornerRoundness, pitch, square: squareLike(coverExponent(style.shape, style.cornerRoundness)), joints: null })
/** Packed join of a plain dot, and the form code of a dot drawn with the frame style (`DotBuffer.join` / `.form`). */
const NO_JOIN = 0xFFFF, NO_FORM = 15

/**
 * One dot. `scale` = the lattice factor (kx on a rect lattice); `ky` > 0 makes it a rect cell (squares Q2): its half
 * height and `aspect` come from the squares hook (`samplerExt.rect`); `axis` 'x' / 'y' (a bar / line) is solid.
 * `value` is the shown one (`shown`): every caller has it already, for its visibility test.
 */
function emit(out: Sink, value: number, tone: number, x: number, y: number, seed: number, style: DotStyle, scale = 1, join = NO_JOIN, form = NO_FORM, ky = 0, axis?: 'x' | 'y'): void {
  const eased = style.sizeCurve ? style.sizeCurve(value) : value
  let jx = x, jy = y
  // same arithmetic as `applyJitter`, without the tuple
  if (style.jitter) { const amount = style.jitter * scale, random = mulberry32(seed); jx = x + (random() - .5) * amount; jy = y + (random() - .5) * amount }
  let r = (style.sizeMin + (style.sizeMax - style.sizeMin) * eased) * scale, aspect = 1
  const opacity = style.opacityMode === 'constant' || axis ? 1 : value, f = form & 15, sq = style.gap !== undefined && (f === NO_FORM ? out.square : f >= 4)
  // {grid.gap}: a square-like dot keeps gap·P of grout to its neighbour (roundness step ≥ 4 ⇔ n ≥ 8)
  if (sq) r = Math.min(r, (1 - style.gap!) * scale * out.pitch / 2)
  // rect cells, and form dots (a shapeOf dot keeps the style's ink): the squares hook
  if ((ky || form !== NO_FORM) && samplerExt.rect) [r, aspect] = samplerExt.rect(r, scale, ky, axis, sq ? style.gap! : 0, out.pitch, form, out)
  // squares channels (only once `installSquares()` has run): the join / form / aspect hooks write them
  const ext = join !== NO_JOIN || form !== NO_FORM || aspect !== 1
  if (out.buf) {
    pushDot(out.buf, jx, jy, r, opacity, tone)
    if (ext) samplerExt.push?.(out.buf, out.buf.n - 1, join, form, aspect)
    return
  }
  // a squircle dot bigger than a pitch eases toward a circle (`easedRoundness`)
  const roundness = out.shape === 'squircle' && out.roundness && r > out.pitch && join === NO_JOIN ? easedRoundness(out.roundness, r, out.pitch) : out.roundness
  const d: DotInstance = { x: jx, y: jy, r, opacity, color: out.fixed ?? out.palette[tone], shape: out.shape, roundness }
  if (ext) samplerExt.stamp?.(d, join, form, out.joints, aspect)
  out.dots!.push(d)
}
/** The frame's joint table (created by the first join pass; a buffer frame keeps it on the buffer). */
const jointsOf = (out: Sink): JointGeom[] => (out.joints ??= out.buf ? (out.buf.joints = []) : [])

/** The cell grid a lattice layer is sampled on (see `Layer.lattice`; `[kx, ky]` floors each axis on its own). */
export function latticeGrid(grid: GridConfig, lattice: number | [number, number], origin: [number, number] = [0, 0]): GridConfig {
  const [kx, ky] = factors(lattice)
  return { cols: Math.max(1, Math.floor((grid.cols - origin[0]) / kx)), rows: Math.max(1, Math.floor((grid.rows - origin[1]) / ky)) }
}

export function sampleField(field: Field, grid: GridConfig, style: DotStyle, theme: ThemeTokens, colorForFn: ColorFor = colorFor): DotInstance[] {
  const pitch = grid.pitch ?? theme.gridPx, out = sinkOf([], null, [], style, pitch), f = withCell(field, step(grid.cols), step(grid.rows))
  for (let row = 0; row < grid.rows; row++) for (let col = 0; col < grid.cols; col++) {
    const value = safe(f(cellU(col, grid.cols), cellU(row, grid.rows)))
    out.fixed = colorForFn(value, theme)
    emit(out, shown(value, style), 0, (col + .5) * pitch, (row + .5) * pitch, row * grid.cols + col, style)
  }
  return out.dots!
}

/** Inclusive cell window [c0, r0, c1, r1] a field is visited in: its `bounds` clipped to the grid, else the whole grid. */
type Window = [number, number, number, number]
const windowOf = (f: Field, cols: number, rows: number): Window => {
  const b = f.bounds
  return b ? [Math.max(0, Math.floor(b[0])), Math.max(0, Math.floor(b[1])), Math.min(cols - 1, Math.ceil(b[2])), Math.min(rows - 1, Math.ceil(b[3]))] : [0, 0, cols - 1, rows - 1]
}
/** The smallest window holding every layer's window (cells outside it stay 0 in the composite). */
const unionWindow = (layers: Layer[], cols: number, rows: number): Window => {
  const w: Window = [cols, rows, -1, -1]
  for (const layer of layers) {
    const [c0, r0, c1, r1] = windowOf(layer.field, cols, rows)
    if (c0 > c1 || r0 > r1) continue
    w[0] = Math.min(w[0], c0); w[1] = Math.min(w[1], r0); w[2] = Math.max(w[2], c1); w[3] = Math.max(w[3], r1)
  }
  return w
}

/** Cell-centre u (or v) for every column of an `n`-wide grid, built once per width. */
const centreTables = new Map<number, Float64Array>()
const centres = (n: number): Float64Array => {
  let t = centreTables.get(n)
  if (!t) { t = new Float64Array(n); for (let c = 0; c < n; c++) t[c] = cellU(c, n); centreTables.set(n, t) }
  return t
}

/**
 * Zeroed per-call buffers. The outermost `sampleLayers` call reuses one set (each composite is
 * consumed before the next starts), so a board mount doesn't allocate ~200 KB of typed arrays per
 * card; a nested call (a field that samples) gets fresh arrays.
 */
const scratch = (() => {
  let depth = 0, best = new Float32Array(0), owner = new Uint32Array(0), covered = new Uint8Array(0), row = new Float64Array(0)
  return {
    enter() { depth++ }, leave() { depth-- }, top: () => depth === 1,
    best(n: number) { if (depth !== 1) return new Float32Array(n); if (best.length < n) best = new Float32Array(n); const a = best.subarray(0, n); a.fill(0); return a },
    owner(n: number) { if (depth !== 1) return new Uint32Array(n); if (owner.length < n) owner = new Uint32Array(n); const a = owner.subarray(0, n); a.fill(0); return a },
    covered(n: number) { if (depth !== 1) return new Uint8Array(n); if (covered.length < n) covered = new Uint8Array(n); const a = covered.subarray(0, n); a.fill(0); return a },
    row(n: number) { if (depth !== 1) return new Float64Array(n); if (row.length < n) row = new Float64Array(n); return row },
  }
})()

/**
 * Max-value composite of `layers` over a grid, in layer order (later layers win ties).
 * Layers whose field carries `bounds` only visit those cells. The result covers `win` only
 * (index `(r - win[1]) * width + (c - win[0])`); every cell outside it is 0. `owner` holds the
 * winning layer's index + 1 (0 = no layer lit the cell); `toneOf` reads its tone.
 */
function composite(layers: Layer[], grid: GridConfig, win: Window = [0, 0, grid.cols - 1, grid.rows - 1]): { best: Float32Array; owner: Uint32Array } {
  const { cols, rows } = grid, [wc0, wr0] = win, width = Math.max(0, win[2] - wc0 + 1), n = width * Math.max(0, win[3] - wr0 + 1)
  const best = scratch.best(n), owner = scratch.owner(n), us = centres(cols), vs = centres(rows)
  for (let l = 0; l < layers.length; l++) {
    const g = layers[l].field, f = withCell(g, step(cols), step(rows)), [c0, r0, c1, r1] = windowOf(g, cols, rows), cells = g.cells
    // a raster on this very grid (`Field.cells`): read its cells, the values the field would return
    if (cells && cells.cols === cols && cells.rows === rows) {
      const D = cells.data, M = cells.mask, id = l + 1
      for (let r = r0; r <= r1; r++) for (let c = c0, k = r * cols + c0, i = (r - wr0) * width + (c0 - wc0); c <= c1; c++, k++, i++) {
        const value = M && M[k] < 0 ? 0 : safe(D[k])
        if (value > 0 && value >= best[i]) { best[i] = value; owner[i] = id }
      }
      continue
    }
    if (!g.footprint && g.evalRow && c1 >= c0) {
      const len = c1 - c0 + 1, rowOut = scratch.row(len), id = l + 1
      for (let r = r0; r <= r1; r++) {
        g.evalRow(us, c0, c1, vs[r], rowOut)
        for (let k = 0, i = (r - wr0) * width + (c0 - wc0); k < len; k++, i++) {
          const value = safe(rowOut[k])
          if (value > 0 && value >= best[i]) { best[i] = value; owner[i] = id }
        }
      }
      continue
    }
    const id = l + 1
    for (let r = r0; r <= r1; r++) {
      const vr = vs[r]
      for (let c = c0, i = (r - wr0) * width + (c0 - wc0); c <= c1; c++, i++) {
        const value = safe(f(us[c], vr))
        if (value > 0 && value >= best[i]) { best[i] = value; owner[i] = id }
      }
    }
  }
  return { best, owner }
}
/** Tone index of the layer that won cell `(col, row)` (`owner` = index + 1); uses direct `Field.cells.tones` when present. */
const toneAt = (layers: Layer[], owner: number, value: number, col: number, row: number, cols: number, rows: number, u: number, v: number): number => {
  if (!owner) return toneIndex(undefined, value)
  const l = layers[owner - 1], c = l.field.cells
  if (c?.tones && c.cols === cols && c.rows === rows) { const t = c.tones[row * cols + col]; if (t >= 0) return t }
  return toneIndex(l.toneOf ? l.toneOf(value, u, v) : l.tone, value)
}

/**
 * Sample several layers onto one grid. Per cell the layer with the highest value wins
 * and decides the colour; later layers win ties so an accent layer can sit on top of a track.
 * Layers with a `lattice` are sampled first on their own coarser lattice (bigger dots); card
 * cells under a lit lattice dot are left empty so the two pitches never overlap.
 */
export function sampleLayers(layers: Layer[], grid: GridConfig, style: DotStyle, theme: ThemeTokens): DotInstance[] {
  // a card frame that did not change (repeat.ts): the dots it drew last time
  const again = repeatDots(layers, grid, style, theme)
  if (again) return again
  const out = sinkOf([], null, paletteOf(theme), style, grid.pitch ?? theme.gridPx)
  scratch.enter()
  try { sampleLayersOnce(out, layers, grid, style, theme) } finally { scratch.leave() }
  keepDots(layers, grid, style, theme, out.dots!)
  return out.dots!
}

/**
 * `sampleLayers` into a struct-of-arrays `DotBuffer` (reset, grown as needed; a pooled one when omitted):
 * the same dots in the same order, with no object per dot. `toDots(buf)` gives the `DotInstance[]` back
 * (float32-rounded). Shape, roundness and palette are stamped from `style` / `theme`.
 */
export function sampleLayersInto(layers: Layer[], grid: GridConfig, style: DotStyle, theme: ThemeTokens, buf: DotBuffer = acquireDotBuffer(grid.cols * grid.rows)): DotBuffer {
  buf.n = 0; buf.palette = paletteOf(theme); buf.shape = style.shape; buf.roundness = style.cornerRoundness; buf.pitch = grid.pitch ?? theme.gridPx; buf.joints = undefined
  // a buffer that carried squares channels before: back to "plain dot, frame style" for every slot
  if (buf.join) { buf.join.fill(NO_JOIN); buf.form!.fill(NO_FORM); buf.aspect!.fill(0) }
  if (repeatInto(layers, grid, style, theme, buf)) return buf
  scratch.enter()
  try { sampleLayersOnce(sinkOf(null, buf, buf.palette, style, grid.pitch ?? theme.gridPx), layers, grid, style, theme) } finally { scratch.leave() }
  keepInto(layers, grid, style, theme, buf)
  return buf
}

/**
 * One coordinate of a site's merge key: the integer behind `x.toFixed(2)`, negatives (incl. "-0.00") mapped below 0.
 * A site on an odd eighth of a cell (0.125, 0.375, …) is an exact rounding tie here and takes the slow `toFixed` path,
 * so a card with thousands of moving sites should put them on quarter cells (CROWD's heads, #513).
 */
function hundredths(x: number): number {
  const m = Math.abs(x) * 100
  let n = Math.round(m)
  // only a near-tie can round differently from toFixed's exact decimal rounding: ask toFixed then
  if (Math.abs(m - n) > .499) n = Math.round(+Math.abs(x).toFixed(2) * 100)
  return x < 0 ? -n - 1 : n
}
const KEY_SPAN = 2 ** 26

/**
 * The merged sites of one frame, in first-seen order. Sites merge when their positions agree to 2 dp, i.e. when
 * `${x.toFixed(2)},${y.toFixed(2)}` matches: the (hundredths(x), hundredths(y)) pair has exactly that equality and
 * goes in an open-addressing table (no string, no object per site); far-off sites fall back to the string in `far`.
 * A merge overwrites the site's slot, so the order is a Map's insertion order.
 */
interface SiteTable {
  n: number; mask: number
  /** hash slot → site index + 1 (0 = empty); the site's key pair */
  slot: Int32Array; kx: Int32Array; ky: Int32Array
  x: Float64Array; y: Float64Array; k: Float64Array; value: Float64Array; form: Int32Array; tone: (Tone | undefined)[]
  far: Map<string, number> | null
}
function siteTable(cap: number, into?: SiteTable): SiteTable {
  let size = 16
  while (size < cap * 2) size *= 2
  if (into && into.slot.length >= size && into.x.length >= cap) {
    into.slot.fill(0, 0, size); into.n = 0; into.mask = size - 1; into.far = null; into.tone.length = 0
    return into
  }
  return { n: 0, mask: size - 1, slot: new Int32Array(size), kx: new Int32Array(cap), ky: new Int32Array(cap),
    x: new Float64Array(cap), y: new Float64Array(cap), k: new Float64Array(cap), value: new Float64Array(cap), form: new Int32Array(cap), tone: [], far: null }
}
let pooledSites: SiteTable | undefined
/** Index of the site at (x, y) in `s`, or −1 (`add`: −1 − the index of a new slot). */
function siteIndex(s: SiteTable, x: number, y: number): number {
  const kx = hundredths(x), ky = hundredths(y)
  if (Math.abs(kx) >= KEY_SPAN || Math.abs(ky) >= KEY_SPAN) {
    const key = `${x.toFixed(2)},${y.toFixed(2)}`, far = (s.far ??= new Map()), at = far.get(key)
    if (at !== undefined) return at
    far.set(key, s.n)
    return -1 - s.n++
  }
  let h = (Math.imul(kx, 0x9e3779b1) ^ Math.imul(ky, 0x85ebca77)) >>> 0
  for (h = (h ^ (h >>> 15)) & s.mask; ; h = (h + 1) & s.mask) {
    const at = s.slot[h] - 1
    if (at < 0) { s.slot[h] = s.n + 1; s.kx[s.n] = kx; s.ky[s.n] = ky; return -1 - s.n++ }
    if (s.kx[at] === kx && s.ky[at] === ky) return at
  }
}

function sampleLayersOnce(dots: Sink, layers: Layer[], grid: GridConfig, style: DotStyle, theme: ThemeTokens): void {
  const pitch = grid.pitch ?? theme.gridPx
  const base: Layer[] = [], lattices = new Map<string, Layer[]>(), sited: Layer[] = []
  for (const layer of layers) {
    if (layer.sites) { sited.push(layer); continue }
    const [kx, ky] = factors(layer.lattice), axis = axisOf(layer)
    if (kx * ky === 1 && !layer.origin && !axis) { base.push(layer); continue }
    // a rect lattice (or a bar / line axis) is its own group: one cell geometry per composite
    const key = `${kx},${ky},${axis}|${layer.origin ?? '0,0'}`
    const group = lattices.get(key)
    if (group) group.push(layer); else lattices.set(key, [layer])
  }
  const covered = lattices.size || sited.length ? scratch.covered(grid.cols * grid.rows) : null
  const area = (l: Layer[]) => factors(l[0].lattice).reduce((a, b) => a * b)
  const groups = [...lattices.values()].sort((a, b) => area(b) - area(a))
  const qM1 = qM(style.quantizeSteps)
  for (const group of groups) {
    const [k, ky] = factors(group[0].lattice), [ox, oy] = group[0].origin ?? [0, 0], sub = latticeGrid(grid, [k, ky], [ox, oy])
    const axis = axisOf(group[0]), rect = k !== ky || axis ? ky : 0
    // only the cells the group's fields can light are composited and scanned (a caption's lattice spans the card)
    const win = unionWindow(group, sub.cols, sub.rows), [wc0, wr0, wc1, wr1] = win, width = wc1 - wc0 + 1
    if (wc0 > wc1 || wr0 > wr1) continue
    const { best, owner } = composite(group, sub, win), us = centres(sub.cols), vs = centres(sub.rows)
    const J = joinPass(dots, group, best, owner, win, us, vs, null, style, k * pitch / 2, ox * pitch, oy * pitch, ky * pitch / 2)
    const cols = grid.cols, rows = grid.rows, subCols = sub.cols, subRows = sub.rows
    if (dots.buf) reserve(dots.buf, dots.buf.n + width * (wr1 - wr0 + 1))
    for (let row = wr0; row <= wr1; row++) {
      const py = (oy + (row + .5) * ky) * pitch, ra = Math.max(0, Math.ceil(oy + row * ky - .5)), rb = Math.min(rows, Math.ceil(oy + (row + 1) * ky - .5))
      for (let col = wc0, j = (row - wr0) * width; col <= wc1; col++, j++) {
        const value = best[j]
        // a dot that quantizes to nothing is not drawn, so it must not punch a hole in the card either
        const sv = value > 0 ? quant(value, qM1) : 0
        if (sv <= 0) continue
        emit(dots, sv, J ? J.tone[j] : toneAt(group, owner[j], value, col, row, subCols, subRows, us[col], vs[row]), (ox + (col + .5) * k) * pitch, py, 1e6 + row * subCols + col, style, k,
          J ? J.join[j] : NO_JOIN, J ? J.form[j] : NO_FORM, rect, axis)
        // card cells whose centre falls inside this lattice cell (per axis on a rect lattice)
        const ca = Math.max(0, Math.ceil(ox + col * k - .5)), cb = Math.min(cols, Math.ceil(ox + (col + 1) * k - .5))
        for (let r = ra; r < rb; r++) for (let c = ca; c < cb; c++) covered![r * cols + c] = 1
      }
    }
  }
  // explicit sites: merge coincident sites (a later one wins ties), then emit and clear the card cells under each dot
  let count = 0
  for (const layer of sited) count += layer.sites!.length
  // the outermost call reuses one table (a field that samples gets its own)
  const S = count ? (scratch.top() ? (pooledSites = siteTable(count, pooledSites)) : siteTable(count)) : null
  for (const layer of sited) {
    // a site dot's footprint is its size, k card cells
    const k = factor(layer.size ?? (layer.lattice as number)), f = withCell(layer.field, k * step(grid.cols), k * step(grid.rows)), list = layer.sites!
    const invX = 1 / Math.max(1, grid.cols - 1), invY = 1 / Math.max(1, grid.rows - 1)
    const hasForm = !!samplerExt.form && !!(layer.shapeOf || layer.rotation || layer.motif)
    for (let s = 0; s < list.length; s++) {
      const x = list[s][0], y = list[s][1]
      if (!Number.isFinite(x) || !Number.isFinite(y)) continue
      const u = x * invX, v = y * invY, value = safe(f(u, v))
      if (quant(value, qM1) <= 0) continue
      let at = siteIndex(S!, x, y)
      if (at < 0) at = -1 - at
      else if (!(value >= S!.value[at])) continue
      S!.x[at] = x; S!.y[at] = y; S!.k[at] = k; S!.value[at] = value
      S!.tone[at] = layer.toneOf ? layer.toneOf(value, u, v) : layer.tone
      S!.form[at] = hasForm ? samplerExt.form!(layer, value, u, v) : NO_FORM
    }
  }
  // the card cells a site dot hides follow its drawn shape (cover.ts): n from the style, or the site's own `shapeOf` form;
  // a diamond (rotation π/4, form bit 4) reaches √2 further along the axes
  let seed = 2e6
  const n = coverExponent(style.shape, style.cornerRoundness), gCols = grid.cols, gRows = grid.rows
  for (let s = 0; s < (S ? S.n : 0); s++) {
    const x = S!.x[s], y = S!.y[s], k = S!.k[s], value = S!.value[s], tone = S!.tone[s], form = S!.form[s]
    emit(dots, quant(value, qM1), toneIndex(tone, value), (x + .5) * pitch, (y + .5) * pitch, seed++, style, k, NO_JOIN, form)
    // the cover follows the drawn shape, a big squircle site eased toward a circle like its dot
    const big = style.shape === 'squircle' && style.cornerRoundness && style.sizeMax * k > pitch
    const reach = k / 2 + .25, f = form & 15, nf = f !== NO_FORM ? coverExponent('squircle', f / 8) : big ? coverExponent('squircle', easedRoundness(style.cornerRoundness!, style.sizeMax * k, pitch)) : n, rot = (form & 16) * Math.PI / 64, box = rot ? reach * Math.SQRT2 : reach
    const ra = Math.max(0, Math.ceil(y - box)), rb = Math.min(gRows - 1, Math.floor(y + box)), ca = Math.max(0, Math.ceil(x - box)), cb = Math.min(gCols - 1, Math.floor(x + box))
    for (let r = ra; r <= rb; r++) for (let c = ca; c <= cb; c++) if (hides(c - x, r - y, reach, nf, rot)) covered![r * gCols + c] = 1
  }
  const background = style.opacityMode === 'constant'
  if (!base.length && !background) return
  const bWin: Window = background ? [0, 0, gCols - 1, gRows - 1] : unionWindow(base, gCols, gRows), [bwc0, bwr0, bwc1, bwr1] = bWin, bWidth = bwc1 - bwc0 + 1
  if (bwc0 > bwc1 || bwr0 > bwr1) return
  const { best, owner } = composite(base, grid, bWin), us = centres(gCols), vs = centres(gRows)
  const J = joinPass(dots, base, best, owner, bWin, us, vs, covered, style, pitch / 2, 0, 0)
  if (dots.buf) reserve(dots.buf, dots.buf.n + bWidth * (bwr1 - bwr0 + 1))
  for (let row = bwr0; row <= bwr1; row++) {
    const py = (row + .5) * pitch, rowBase = row * gCols
    for (let col = bwc0, j = (row - bwr0) * bWidth; col <= bwc1; col++, j++) {
      const i = rowBase + col, value = best[j]
      if (covered?.[i] || (value <= 0 && !background)) continue
      const sv = quant(value, qM1)
      if (sv <= 0 && !background) continue
      emit(dots, sv, J ? J.tone[j] : toneAt(base, owner[j], value, col, row, gCols, gRows, us[col], vs[row]), (col + .5) * pitch, py, i, style, 1,
        J ? J.join[j] : NO_JOIN, J ? J.form[j] : NO_FORM)
    }
  }
}

/** The join / form pass for one composite (`samplerExt.join`, installed by src/engine/squares), or null: no join or form layer, or not installed. */
function joinPass(out: Sink, layers: Layer[], best: Float32Array, owner: Uint32Array, win: [number, number, number, number], us: Float64Array, vs: Float64Array,
  covered: Uint8Array | null, style: DotStyle, h: number, ox: number, oy: number, hy = h): JoinFrame | null {
  const pass = samplerExt.join
  return pass && layers.some(l => l.join || l.shapeOf || l.rotation || l.motif) ? pass({ layers, best, owner, win, us, vs, covered, style, h, hy, ox, oy, joints: jointsOf(out) }) : null
}

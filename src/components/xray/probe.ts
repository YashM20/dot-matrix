/**
 * X-ray probes: answer "why is this dot this size?" for one point on a card, by asking the same
 * fields the sampler asked, in the same order it asks them (lattice groups → explicit sites → the
 * card lattice; max value wins, later layers win ties). Read-only: nothing here feeds the renderer.
 */
import { cellU, factors, latticeGrid } from '../../engine/sampler/gridSampler'
import { coverExponent, squareLike } from '../../engine/sampler/cover'
import { samplerExt } from '../../engine/sampler/ext'
import { quantize } from '../../engine/sampler/quantize'
import { dot480 } from '../../engine/theme/tokens'
import type { DotStyle, GridConfig, Layer, Tone } from '../../engine'

const safe = (x: number) => (Number.isFinite(x) ? Math.max(0, Math.min(1, x)) : 0)
/** A site's size factor, read like the sampler's (a rect `lattice` on a site layer falls back to 1). */
const factor = (k: number | number[] | undefined) => (typeof k == 'number' && Number.isFinite(k) && k > 0 ? k : 1)
/** A bar / line axis ('x' / 'y'), or undefined ('both', unset): the sampler's `axisOf`. */
const axisOf = (l: Layer) => (l.sizeAxis === 'both' ? undefined : l.sizeAxis)
/** On the card lattice: square 1× cells, no origin, no bar / line axis (else the sampler samples it as its own group). */
const onCard = (l: Layer) => { const [kx, ky] = factors(l.lattice); return kx * ky === 1 && !l.origin && !axisOf(l) }
const shown = (v: number, style: DotStyle) => (style.quantizeSteps ? quantize(v, style.quantizeSteps) : v)

/** A short human name for a layer: its text, its layout generator, `ir`, or its tone. */
export function layerName(l: Layer): string {
  const f = l.field
  if (f.text) return `"${f.text.length > 18 ? f.text.slice(0, 17) + '…' : f.text}"`
  const from = f.from
  if (from && 'ir' in from) return 'ir program'
  if (from && 'gen' in from) {
    const inner = from.inner?.from
    return inner && 'ir' in inner ? `${from.gen}(ir)` : inner && 'gen' in inner ? `${from.gen}(${inner.gen})` : from.gen
  }
  return l.toneOf ? 'multi-tone' : l.tone && l.tone !== 'auto' ? `${l.tone} field` : 'field'
}
/** Where the layer samples: the card lattice, a coarser lattice, or explicit sites. */
export function layerKind(l: Layer): string {
  if (l.sites) return `sites ×${l.sites.length}${l.size ? ` · size ${l.size}` : ''}`
  if (onCard(l)) return 'card lattice'
  const [kx, ky] = factors(l.lattice), axis = axisOf(l)
  return `lattice ${kx === ky ? `${kx}×` : `${kx}×${ky}`}${axis ? ` ${axis === 'y' ? 'lines' : 'bars'}` : ''}${l.origin ? ` @${l.origin.join(',')}` : ''}`
}
/** IR source behind a layer (directly or wrapped by a layout generator), if any. */
export function layerIR(l: Layer): string | undefined {
  const from = l.field.from
  if (from && 'ir' in from) return from.ir
  const inner = from && 'gen' in from ? from.inner?.from : undefined
  return inner && 'ir' in inner ? inner.ir : undefined
}

export const bandOf = (v: number) => (v <= .34 ? 'faint' : v <= .67 ? 'mid' : 'idle')

export interface DotProbe {
  /** Card cell under the pointer. */
  col: number; row: number
  /** Raw field value of the winning layer, and the value after quantizing. */
  value: number; shown: number
  /** Size step (0-based) and step count, when the style quantizes. */
  step?: number; steps?: number
  /** Drawn radius in grid px (a rect cell: its half width). */
  r: number
  /** Drawn half height in grid px: `r` unless the dot is a rect cell (squares Q2). */
  ry: number
  tone: string
  /** Index of the winning layer in the card's full layer list (-1: nothing lit). */
  layer: number
  name: string
  kind: 'card' | 'lattice' | 'site' | 'empty'
  /** The winning dot's box in card cells: [x, y, w, h] (a site is a circle of diameter w). */
  box: [number, number, number, number]
  u: number; v: number
}

/**
 * Probe card-cell point (fx, fy) (fractional cells, 0..cols). `skip(i)` hides layers (mute/solo),
 * keeping indexes of the full list. `pitch`: the card pitch in px (the sampler's `grid.pitch ?? theme.gridPx`).
 */
export function probeDot(layers: Layer[], grid: GridConfig, style: DotStyle, fx: number, fy: number, skip: (i: number) => boolean = () => false, pitch = grid.pitch ?? dot480.gridPx): DotProbe {
  const { cols, rows } = grid
  const col = Math.max(0, Math.min(cols - 1, Math.floor(fx))), row = Math.max(0, Math.min(rows - 1, Math.floor(fy)))
  const styleSquare = squareLike(coverExponent(style.shape, style.cornerRoundness))
  // the sampler's radius (gridSampler `emit`): size ramp × lattice, then the {grid.gap} clamp on square-like dots, then
  // the squares hook for a form dot (`shapeOf` / rotation / motif keep the style's ink). A dot's form comes from the
  // squares hooks once installed (15 = a plain dot); a joined cell keeps the clamped r (the join only reshapes its outline).
  // A rect cell (`ky` > 0, squares Q2) takes its half sides from the same hook; without it the sampler drops the aspect
  // and draws a plain dot of half side r, so the probe does too. Returns [r, ry].
  const radius = (l: Layer | undefined, v: number, k: number, u: number, w: number, ky = 0, axis?: 'x' | 'y'): [number, number] => {
    const s = shown(v, style), e = style.sizeCurve ? style.sizeCurve(s) : s
    let r = (style.sizeMin + (style.sizeMax - style.sizeMin) * e) * k, aspect = 1
    const form = l && samplerExt.form ? samplerExt.form(l, v, u, w) : 15
    const sq = style.gap !== undefined && ((form & 15) === 15 ? styleSquare : (form & 15) >= 4)
    if (sq) r = Math.min(r, (1 - style.gap!) * k * pitch / 2)
    if ((ky || form !== 15) && samplerExt.rect) [r, aspect] = samplerExt.rect(r, k, ky, axis, sq ? style.gap! : 0, pitch, form, { shape: style.shape, roundness: style.cornerRoundness })
    return [r, r * aspect]
  }
  const toneName = (l: Layer, v: number, u: number, w: number): string => {
    const t: Tone | undefined = l.toneOf ? l.toneOf(v, u, w) : l.tone
    return !t || t === 'auto' ? `auto → ${bandOf(v)}` : t
  }
  const result = (i: number, value: number, kind: DotProbe['kind'], box: DotProbe['box'], k: number, u: number, v: number, ky = 0, axis?: 'x' | 'y'): DotProbe => {
    const s = shown(value, style), steps = style.quantizeSteps && style.quantizeSteps >= 2 ? style.quantizeSteps : undefined, [r, ry] = radius(layers[i], value, k, u, v, ky, axis)
    return {
      col, row, value, shown: s, step: steps ? Math.round(s * (steps - 1)) : undefined, steps, r, ry,
      tone: i < 0 ? '—' : toneName(layers[i], value, u, v), layer: i, name: i < 0 ? '—' : layerName(layers[i]), kind, box, u, v,
    }
  }
  // 1. explicit sites: the nearest lit site whose dot covers the point (drawn after lattices, before the card lattice)
  let site: DotProbe | null = null, siteD = Infinity, siteValue = 0
  // 2. lattice groups: one dot per lattice cell (bigger cells first; a later, finer one draws on top). Grouped like the
  // sampler: a rect lattice [kx, ky] or a bar / line axis is its own group, one cell geometry per group
  let lattice: DotProbe | null = null
  const groups = new Map<string, number[]>()
  for (let i = 0; i < layers.length; i++) {
    const l = layers[i]
    if (skip(i)) continue
    if (l.sites) {
      const k = factor(l.size ?? l.lattice), reach = k / 2 + .25
      for (const [x, y] of l.sites) {
        const d = Math.hypot(fx - .5 - x, fy - .5 - y)
        if (d > reach || d > siteD + 1e-9) continue
        const u = x / Math.max(1, cols - 1), v = y / Math.max(1, rows - 1), value = safe(l.field(u, v))
        if (shown(value, style) <= 0) continue
        // coincident sites merge like the sampler's: the higher value wins, a later layer wins ties
        if (Math.abs(d - siteD) <= 1e-9 && value < siteValue) continue
        siteD = d; siteValue = value; site = result(i, value, 'site', [x + .5 - k / 2, y + .5 - k / 2, k, k], k, u, v)
      }
      continue
    }
    if (onCard(l)) continue
    const [kx, ky] = factors(l.lattice), key = `${kx},${ky},${axisOf(l)}|${l.origin ?? '0,0'}`
    groups.set(key, [...(groups.get(key) ?? []), i])
  }
  const area = (i: number) => factors(layers[i].lattice).reduce((a, b) => a * b)
  const sorted = [...groups.values()].sort((a, b) => area(b[0]) - area(a[0]))
  for (const group of sorted) {
    const first = layers[group[0]], [k, ky] = factors(first.lattice), [ox, oy] = first.origin ?? [0, 0], sub = latticeGrid(grid, [k, ky], [ox, oy])
    const axis = axisOf(first), rect = k !== ky || axis ? ky : 0
    const lc = Math.floor((fx - ox) / k), lr = Math.floor((fy - oy) / ky)
    if (lc < 0 || lr < 0 || lc >= sub.cols || lr >= sub.rows) continue
    const u = cellU(lc, sub.cols), v = cellU(lr, sub.rows)
    let best = 0, win = -1
    for (const i of group) {
      // the sampler only visits a field inside its `bounds` (in this lattice's cells)
      const b = layers[i].field.bounds
      if (b && (lc < Math.floor(b[0]) || lc > Math.ceil(b[2]) || lr < Math.floor(b[1]) || lr > Math.ceil(b[3]))) continue
      const value = safe(layers[i].field(u, v)); if (value > 0 && value >= best) { best = value; win = i }
    }
    if (win >= 0 && shown(best, style) > 0) lattice = result(win, best, 'lattice', [ox + lc * k, oy + lr * ky, k, ky], k, u, v, rect, axis)
  }
  // 3. the card lattice, unless a lattice / site dot covers this cell
  if (site) return site
  if (lattice) return lattice
  const u = cellU(col, cols), v = cellU(row, rows)
  let best = 0, win = -1
  for (let i = 0; i < layers.length; i++) {
    const l = layers[i]
    if (skip(i) || l.sites || !onCard(l)) continue
    const b = l.field.bounds
    if (b && (col < Math.floor(b[0]) || col > Math.ceil(b[2]) || row < Math.floor(b[1]) || row > Math.ceil(b[3]))) continue
    const value = safe(l.field(u, v))
    if (value > 0 && value >= best) { best = value; win = i }
  }
  return result(win, best, win < 0 ? 'empty' : 'card', [col, row, 1, 1], 1, u, v)
}

/** Format a 0..1 value the way the tooltip reads it: `.62`, `1`, `0`. */
export const fmt = (x: number, dp = 2) => (x === 0 || x === 1 ? String(x) : x.toFixed(dp).replace(/^0\./, '.').replace(/^-0\./, '-.'))

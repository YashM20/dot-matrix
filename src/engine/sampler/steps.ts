/** One frame's sample as passes over row bands (gridSampler.ts): lattice groups biggest first, the sites, then the base cells. */
import type { DotStyle, GridConfig, Layer, ThemeTokens } from '../types'
import { coverExponent, hides } from './cover'
import { easedRoundness } from '../renderer/shapePath'
import { samplerExt } from './ext'
import { copyDotRange, firstRowAt } from './dirty'
import { toneIndex, type DotBuffer } from '../buffer/dotBuffer'
import { safe, step, withCell, shown, levelsOf, factor, factors, axisOf, latticeGrid, type Window, unionWindow, centres } from './cells'
import { type Sink, NO_JOIN, NO_FORM, emit, joinPass } from './emit'
import { scratch, composite, type Inks, toneAt } from './composite'
import { siteTable, pooledSiteTable, siteIndex } from './sites'

/** Does a composite of `layers` need its join / form pass (neighbours: never in bands)? */
const joins = (layers: Layer[]) => layers.some(l => l.join || l.shapeOf || l.rotation || l.motif)

/**
 * The sample of one frame as passes over row bands, in the order the dots come: each lattice group (biggest cells
 * first), the explicit sites, then the base cells. `step(rows)` runs the next band of at most `rows` rows of the
 * current pass (a site pass, a composite with a join or form pass, and a dirty-window base pass run whole) and is
 * true while passes remain. A cell's value and its dot depend on that cell only, and the bands run in row order, so
 * any band size gives the dots one `step(Infinity)` loop gives, in the same order (#794). `own`: the covered-cell
 * mask is this stepper's own (its steps may run in separate tasks, between other cards' samples); every other scratch
 * array is used inside one step. Each step must run inside `scratch.enter()` / `scratch.leave()`.
 */
export function sampleSteps(dots: Sink, layers: Layer[], grid: GridConfig, style: DotStyle, theme: ThemeTokens, inks: Inks, partial: { prev: DotBuffer; dwin: Window } | undefined, own: boolean): (rows: number) => boolean {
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
  const n = grid.cols * grid.rows, covered = lattices.size || sited.length ? (own ? new Uint8Array(n) : scratch.covered(n)) : null
  const area = (l: Layer[]) => factors(l[0].lattice).reduce((a, b) => a * b)
  const groups = [...lattices.values()].sort((a, b) => area(b) - area(a))
  // the pass running (a group's index, then `groups.length` the sites, then the base) and its next row (null: not begun)
  let pass = 0, next: number | null = null

  // `shown(value, style)` for a composite value, as `q ? Math.round(value * q) / q : value` in the cell loops (cells.ts)
  const q = levelsOf(style)
  /** The geometry of lattice group `group`'s pass, worked out once when the pass begins (not again per band). */
  const geometry = (group: Layer[]) => {
    const [k, ky] = factors(group[0].lattice), [ox, oy] = group[0].origin ?? [0, 0], sub = latticeGrid(grid, [k, ky], [ox, oy]), axis = axisOf(group[0])
    // only the cells the group's fields can light are composited and scanned (a caption's lattice spans the card)
    return { group, k, ky, ox, oy, sub, axis, rect: k !== ky || axis ? ky : 0, win: unionWindow(group, sub.cols, sub.rows), whole: joins(group), us: centres(sub.cols), vs: centres(sub.rows) }
  }
  let geo: ReturnType<typeof geometry> | null = null
  /** Rows [r0, r1] of the lattice group pass `G`. */
  const groupBand = (G: ReturnType<typeof geometry>, r0: number, r1: number) => {
    const { group, k, ky, ox, oy, sub, axis, rect, win, us, vs } = G, [wc0, , wc1] = win, width = wc1 - wc0 + 1, band: Window = [wc0, r0, wc1, r1]
    const { best, owner } = composite(group, sub, band)
    const J = joinPass(dots, group, best, owner, band, us, vs, null, style, k * pitch / 2, ox * pitch, oy * pitch, ky * pitch / 2)
    for (let row = r0; row <= r1; row++) for (let col = wc0; col <= wc1; col++) {
      const j = (row - r0) * width + (col - wc0), value = best[j]
      // a dot that quantizes to nothing is not drawn, so it must not punch a hole in the card either
      if (!(value > 0)) continue
      const sv = q ? Math.round(value * q) / q : value
      if (sv <= 0) continue
      emit(dots, sv, J ? J.tone[j] : toneAt(group, owner[j], value, us[col], vs[row], inks, row * sub.cols + col, sub.cols, sub.rows), (ox + (col + .5) * k) * pitch, (oy + (row + .5) * ky) * pitch, 1e6 + row * sub.cols + col, style, k,
        J ? J.join[j] : NO_JOIN, J ? J.form[j] : NO_FORM, rect, axis)
      // card cells whose centre falls inside this lattice cell (per axis on a rect lattice)
      const c0 = Math.ceil(ox + col * k - .5), c1 = Math.ceil(ox + (col + 1) * k - .5), rr0 = Math.ceil(oy + row * ky - .5), rr1 = Math.ceil(oy + (row + 1) * ky - .5)
      const ra = Math.max(0, rr0), rb = Math.min(grid.rows, rr1), ca = Math.max(0, c0), cb = Math.min(grid.cols, c1), cols = grid.cols
      for (let r = ra; r < rb; r++) for (let c = ca; c < cb; c++) covered![r * cols + c] = 1
    }
  }

  // explicit sites: merge coincident sites (a later one wins ties), then emit and clear the card cells under each dot
  const sitePass = () => {
    let count = 0
    for (const layer of sited) count += layer.sites!.length
    // the outermost call reuses one table (a field that samples gets its own)
    const S = count ? (scratch.top() ? pooledSiteTable(count) : siteTable(count)) : null
    for (const layer of sited) {
      // a site dot's footprint is its size, k card cells
      const k = factor(layer.size ?? (layer.lattice as number)), f = withCell(layer.field, k * step(grid.cols), k * step(grid.rows)), list = layer.sites!
      for (let s = 0; s < list.length; s++) {
        const x = list[s][0], y = list[s][1]
        if (!Number.isFinite(x) || !Number.isFinite(y)) continue
        const u = x / Math.max(1, grid.cols - 1), v = y / Math.max(1, grid.rows - 1), value = safe(f(u, v))
        if (shown(value, style) <= 0) continue
        let at = siteIndex(S!, x, y)
        if (at < 0) at = -1 - at
        else if (!(value >= S!.value[at])) continue
        S!.x[at] = x; S!.y[at] = y; S!.k[at] = k; S!.value[at] = value
        S!.tone[at] = layer.toneOf ? layer.toneOf(value, u, v) : layer.tone
        S!.form[at] = samplerExt.form ? samplerExt.form(layer, value, u, v) : NO_FORM
      }
    }
    // the card cells a site dot hides follow its drawn shape (cover.ts): n from the style, or the site's own `shapeOf` form;
    // a diamond (rotation π/4, form bit 4) reaches √2 further along the axes
    let seed = 2e6
    const ns = coverExponent(style.shape, style.cornerRoundness)
    for (let s = 0; s < (S ? S.n : 0); s++) {
      const x = S!.x[s], y = S!.y[s], k = S!.k[s], value = S!.value[s], tone = S!.tone[s], form = S!.form[s]
      emit(dots, shown(value, style), toneIndex(tone, value), (x + .5) * pitch, (y + .5) * pitch, seed++, style, k, NO_JOIN, form)
      // the cover follows the drawn shape, a big squircle site eased toward a circle like its dot
      const big = style.shape === 'squircle' && style.cornerRoundness && style.sizeMax * k > pitch
      const reach = k / 2 + .25, f = form & 15, nf = f !== NO_FORM ? coverExponent('squircle', f / 8) : big ? coverExponent('squircle', easedRoundness(style.cornerRoundness!, style.sizeMax * k, pitch)) : ns, rot = (form & 16) * Math.PI / 64, box = rot ? reach * Math.SQRT2 : reach
      for (let r = Math.max(0, Math.ceil(y - box)); r <= Math.min(grid.rows - 1, Math.floor(y + box)); r++)
        for (let c = Math.max(0, Math.ceil(x - box)); c <= Math.min(grid.cols - 1, Math.floor(x + box)); c++)
          if (hides(c - x, r - y, reach, nf, rot)) covered![r * grid.cols + c] = 1
    }
    if (dots.buf && !style.jitter) dots.buf.baseStart = dots.buf.n
  }

  // a sparse card composites only the window its fields can light, unless the style draws every dot (constant opacity)
  const background = style.opacityMode === 'constant', us = centres(grid.cols), vs = centres(grid.rows)
  const dirtyPass = !!(partial && dots.buf && !joins(base))
  const baseWin: Window = background || dirtyPass ? [0, 0, grid.cols - 1, grid.rows - 1] : unionWindow(base, grid.cols, grid.rows)
  /** Rows [r0, r1] of the base cells (window `baseWin`). */
  const baseBand = (r0: number, r1: number) => {
    const [wc0, , wc1] = baseWin, width = wc1 - wc0 + 1, band: Window = [wc0, r0, wc1, r1]
    const { best, owner } = composite(base, grid, band), J = joinPass(dots, base, best, owner, band, us, vs, covered, style, pitch / 2, 0, 0)
    for (let row = r0; row <= r1; row++) for (let col = wc0; col <= wc1; col++) {
      const i = row * grid.cols + col, j = (row - r0) * width + (col - wc0), value = best[j]
      // empty cells are invisible unless the style draws every dot (constant opacity); 0 always shows as 0
      if (covered?.[i]) continue
      // an empty cell is skipped before it is quantized (most of a sparse card)
      if (value <= 0 && !background) continue
      const sv = q ? Math.round(value * q) / q : value
      if (sv <= 0 && !background) continue
      emit(dots, sv, J ? J.tone[j] : toneAt(base, owner[j], value, us[col], vs[row], inks, i, grid.cols, grid.rows), (col + .5) * pitch, (row + .5) * pitch, i, style, 1,
        J ? J.join[j] : NO_JOIN, J ? J.form[j] : NO_FORM)
    }
  }
  const dirtyBase = () => {
    const { prev, dwin } = partial!, [dc0, dr0, dc1, dr1] = dwin, width = dc1 - dc0 + 1
    const { best, owner } = composite(base, grid, dwin)
    const half = 0.25 * pitch, pStart = prev.baseStart!, pTop = firstRowAt(prev, pStart, (dr0 + .5) * pitch - half)
    copyDotRange(prev, pStart, pTop, dots.buf!)
    let p = pTop
    const px = prev.x, py = prev.y, pn = prev.n, leftX = (dc0 + .5) * pitch - half, rightX = (dc1 + .5) * pitch + half
    for (let row = dr0; row <= dr1; row++) {
      const rowY = (row + .5) * pitch, rowMax = rowY + half
      const l0 = p
      while (p < pn && py[p] <= rowMax && px[p] < leftX) p++
      if (p > l0) copyDotRange(prev, l0, p, dots.buf!)
      while (p < pn && py[p] <= rowMax && px[p] <= rightX) p++
      for (let col = dc0; col <= dc1; col++) {
        const i = row * grid.cols + col, j = (row - dr0) * width + (col - dc0), value = best[j]
        if (covered?.[i]) continue
        if (value <= 0 && !background) continue
        const sv = q ? Math.round(value * q) / q : value
        if (sv <= 0 && !background) continue
        emit(dots, sv, toneAt(base, owner[j], value, us[col], vs[row], inks, i, grid.cols, grid.rows), (col + .5) * pitch, rowY, i, style, 1, NO_JOIN, NO_FORM)
      }
      const r0 = p
      while (p < pn && py[p] <= rowMax) p++
      if (p > r0) copyDotRange(prev, r0, p, dots.buf!)
    }
    copyDotRange(prev, p, pn, dots.buf!)
  }

  return rows => {
    if (pass < groups.length) {
      const G = next === null || !geo ? (geo = geometry(groups[pass])) : geo, win = G.win
      const r0 = next ?? win[1], r1 = G.whole ? win[3] : Math.min(win[3], r0 + Math.max(1, rows) - 1)
      // an empty window still runs its pass, as the one-shot loop did (a join pass leaves the frame's joint table)
      groupBand(G, r0, r1)
      if (r1 >= win[3]) { pass++; next = null; geo = null } else next = r1 + 1
      return true
    }
    if (pass === groups.length) { sitePass(); pass++; return true }
    if (dirtyPass) { dirtyBase(); pass++; return false }
    const r0 = next ?? baseWin[1], r1 = joins(base) ? baseWin[3] : Math.min(baseWin[3], r0 + Math.max(1, rows) - 1)
    baseBand(r0, r1)
    if (r1 >= baseWin[3]) { pass++; return false }
    next = r1 + 1
    return true
  }
}

import type { DotInstance } from '../types'
import { circlePath, squarePath, squirclePath } from './shapePath'
import { shapeExt } from './ext'
const escape = (value: string) => value.replace(/[&<>"']/g, char => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[char]!)
/** Two decimals is sub-pixel at any pitch we render; trailing zeros dropped ("12.50" → "12.5"). */
const r2 = (n: number) => { const r = Math.round(n * 100) / 100; return String(r === 0 ? 0 : r) }
const round2 = (d: string) => d.replace(/-?\d+\.\d+/g, n => r2(+n))
/** Path numbers, packed: no leading zero ("0.5" → ".5") and a minus sign separates itself ("1 -2" → "1-2"). */
const nums = (...ns: number[]) => ns.map(n => r2(n).replace(/^(-?)0\./, '$1.')).join(' ').replace(/ -/g, '-')

/**
 * A dot outline drawn at the origin, split into its start point and a tail of relative commands, so one dot at (x, y)
 * is `M x+mx y+my` + tail. The outline is rounded to 2 dp first and the tail's steps come from those rounded points,
 * so every dot lands on the same coordinates a `<use x y>` of the rounded outline did. A cubic whose first handle
 * mirrors the last one (the squircle's four arcs) is written as `s`. Every outline ends where it starts.
 */
interface Outline { mx: number; my: number; tail: string }
function outline(d: string): Outline {
  const cmds = [...round2(d).matchAll(/([MmCcAaHhVvZz])([^MmCcAaHhVvZz]*)/g)].map(m => [m[1], m[2].trim().split(/[\s,]+/).filter(Boolean).map(Number)] as const)
  const [, [mx, my]] = cmds[0]
  let cx = mx, cy = my, hx = NaN, hy = NaN, tail = ''
  for (const [c, a] of cmds.slice(1)) {
    // the shapes (shapePath.ts) write either relative commands or absolute cubics after their M; nothing else
    if (c === 'C') {
      const mirrored = Math.abs(2 * cx - hx - a[0]) < 1e-9 && Math.abs(2 * cy - hy - a[1]) < 1e-9
      tail += mirrored ? `s${nums(a[2] - cx, a[3] - cy, a[4] - cx, a[5] - cy)}` : `c${nums(a[0] - cx, a[1] - cy, a[2] - cx, a[3] - cy, a[4] - cx, a[5] - cy)}`
      hx = a[2]; hy = a[3]; cx = a[4]; cy = a[5]
    } else tail += c + nums(...a)
  }
  return { mx, my, tail }
}

/** Two boxes overlap with real area (dots that only touch stay in one path). */
type Box = [number, number, number, number]
const EPS = 1e-3, CELL = 8
const hits = (a: Box, b: Box) => a[0] < b[2] - EPS && b[0] < a[2] - EPS && a[1] < b[3] - EPS && b[1] < a[3] - EPS
/** One `<path>`'s dots with an 8 px bucket index, to find a translucent dot that would overlap one already in it. */
interface Run { d: string; x: number; y: number; cells: Map<number, Box[]> }
const newRun = (): Run => ({ d: '', x: NaN, y: NaN, cells: new Map() })
/** Adds a dot to a path: its first dot starts with `M`, the next ones with `m` from the dot before (outlines close where they start). */
function place(run: Run, x: number, y: number, tail: string) {
  run.d += (run.d ? `m${nums(x - run.x, y - run.y)}` : `M${nums(x, y)}`) + tail
  run.x = x; run.y = y
}
function cellsOf(b: Box, each: (k: number) => boolean | void): boolean {
  for (let i = Math.floor(b[0] / CELL); i <= Math.floor(b[2] / CELL); i++)
    for (let j = Math.floor(b[1] / CELL); j <= Math.floor(b[3] / CELL); j++) if (each(i * 65536 + j)) return true
  return false
}

/**
 * Dots → one compact SVG string with one `<path>` per colour and opacity: each dot is a subpath (`M` + its outline's
 * relative tail, built once per shape × radius, radius rounded to 0.05px; each `m` is relative to the dot before). A page of SVG cards then holds a few
 * elements per card instead of one `<use>` (and its shadow copy) per dot, which keeps style recalc cheap when the
 * theme changes. Pixels match the old one-element-per-dot output: dots of one colour that overlap would merge in a
 * single path, which only shows when they are translucent (`fill-opacity` would no longer stack), so a translucent
 * dot that overlaps one already in the path starts another path of the same colour on top.
 */
export function renderSVG(dots: DotInstance[], width: number, height: number): string {
  // joined squares and rect cells (src/engine/squares): their own renderer (defs per mask / aspect, seam bleed, group opacity)
  if (shapeExt.svg && dots.some(d => d.join !== undefined || d.aspect)) return shapeExt.svg(dots, width, height)
  const shapes = new Map<string, Outline>(), groups = new Map<string, Run[]>()
  for (const d of dots) {
    if (!(d.r > 0) || !(d.opacity > 0)) continue
    const r = Math.round(d.r * 20) / 20
    const shapeKey = `${d.shape}|${d.shape === 'squircle' ? d.roundness ?? 0 : ''}|${r}`
    let shape = shapes.get(shapeKey)
    if (!shape) {
      shape = outline(d.shape === 'square' ? squarePath(0, 0, r) : d.shape === 'squircle' ? squirclePath(0, 0, r, d.roundness) : circlePath(0, 0, r))
      shapes.set(shapeKey, shape)
    }
    const opacity = Math.round(Math.min(1, d.opacity) * 1000) / 1000
    const key = `${d.color}|${opacity}`
    let runs = groups.get(key)
    if (!runs) groups.set(key, (runs = [newRun()]))
    const x = +r2(d.x), y = +r2(d.y), sx = +r2(x + shape.mx), sy = +r2(y + shape.my)
    if (opacity === 1) { place(runs[0], sx, sy, shape.tail); continue }
    const box: Box = [x - r, y - r, x + r, y + r]
    let run = runs.find(u => !cellsOf(box, k => u.cells.get(k)?.some(b => hits(b, box))))
    if (!run) runs.push((run = newRun()))
    place(run, sx, sy, shape.tail)
    cellsOf(box, k => { const list = run.cells.get(k); if (list) list.push(box); else run.cells.set(k, [box]) })
  }
  let body = ''
  for (const [key, runs] of groups) {
    const cut = key.lastIndexOf('|'), color = key.slice(0, cut), opacity = key.slice(cut + 1)
    for (const run of runs) body += `<path fill="${escape(color)}"${opacity === '1' ? '' : ` fill-opacity="${opacity}"`} d="${run.d}"/>`
  }
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${width} ${height}" width="${width}" height="${height}">${body}</svg>`
}

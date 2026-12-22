import type { DotInstance } from '../types'
import { BEZIER_MAX_N, bezierHandle, cornerFraction, squircleExponent } from './shapePath'
import { shapeExt } from './ext'

export type PathSink = Pick<CanvasPath, 'moveTo' | 'lineTo' | 'arcTo' | 'bezierCurveTo' | 'arc' | 'rect' | 'closePath'>

/** Append one dot outline as a sub-path, left open for `fill` (squircles: same curve as the SVG renderer; joined and rect cells: `shapeExt.canvas`). */
export function addDot(p: PathSink, dot: DotInstance): void {
  if ((dot.join === undefined && dot.aspect === undefined) || !shapeExt.canvas?.(p, dot)) addDotShape(p, dot.x, dot.y, dot.r, dot.shape, dot.shape === 'squircle' ? squircleExponent(dot.roundness ?? 0) : 2, false)
}
/**
 * One dot outline from plain numbers; `n` = the squircle exponent (read only for `shape: 'squircle'`).
 * `close: false` leaves the sub-paths open: `fill()` closes them implicitly (same pixels), and Chrome's
 * `closePath` is a large share of path building for thousands of dots.
 */
let lastBN = -1, lastBF = 0, lastCN = -1, lastCF = 0
export function addDotShape(p: PathSink, x: number, y: number, r: number, shape: DotInstance['shape'], n: number, close = true): void {
  if (shape === 'square') { p.rect(x - r, y - r, r * 2, r * 2); return }
  if (shape !== 'squircle') { p.moveTo(x + r, y); p.arc(x, y, r, 0, Math.PI * 2); if (close) p.closePath(); return }
  if (n > BEZIER_MAX_N) {
    if (n !== lastCN) { lastCN = n; lastCF = cornerFraction(n) }
    const c = r * lastCF, s = r - c
    p.moveTo(x - s, y - r); p.lineTo(x + s, y - r); p.arcTo(x + r, y - r, x + r, y - s, c)
    p.lineTo(x + r, y + s); p.arcTo(x + r, y + r, x + s, y + r, c)
    p.lineTo(x - s, y + r); p.arcTo(x - r, y + r, x - r, y + s, c)
    p.lineTo(x - r, y - s); p.arcTo(x - r, y - r, x - s, y - r, c)
  } else {
    if (n !== lastBN) { lastBN = n; lastBF = bezierHandle(n) }
    const k = r * lastBF
    p.moveTo(x, y - r); p.bezierCurveTo(x + k, y - r, x + r, y - k, x + r, y)
    p.bezierCurveTo(x + r, y + k, x + k, y + r, x, y + r)
    p.bezierCurveTo(x - k, y + r, x - r, y + k, x - r, y)
    p.bezierCurveTo(x - r, y - k, x - k, y - r, x, y - r)
  }
  if (close) p.closePath()
}

/**
 * Draw dots, batched: dots sharing a colour and opacity become one `Path2D` and one `fill()`.
 * A UI card is a handful of fills instead of thousands; photo cards (continuous opacity) still
 * collapse to at most ~1000 groups because opacity is bucketed to 1/1000. Groups fill in the order their first dot came.
 * The lookup is by colour, then opacity step: a text key built for every dot was most of a photo card's draw (#771).
 */
export function renderCanvas(ctx: CanvasRenderingContext2D, dots: DotInstance[]): void {
  const byColor = new Map<string, (Path2D | undefined)[]>(), groups: { color: string; step: number; path: Path2D }[] = []
  for (const dot of dots) {
    if (!(dot.r > 0) || !(dot.opacity > 0)) continue
    const step = Math.round(Math.min(1, dot.opacity) * 1000)
    let steps = byColor.get(dot.color)
    if (!steps) byColor.set(dot.color, (steps = []))
    let path = steps[step]
    if (!path) groups.push({ color: dot.color, step, path: (path = steps[step] = new Path2D()) })
    addDot(path, dot)
  }
  for (const { color, step, path } of groups) {
    ctx.globalAlpha = step / 1000
    ctx.fillStyle = color
    ctx.fill(path)
  }
  ctx.globalAlpha = 1
}

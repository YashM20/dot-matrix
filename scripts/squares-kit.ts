/**
 * Shared helpers for the squares checks (scripts/squares.ts): timing, the fuzz PRNG, dot keys, card ink, the outline
 * recorder and path sinks, and connected components on a lattice.
 */
import { dot480 } from '../src/engine/theme/tokens'
import type { DotInstance } from '../src/engine/types'
import type { OutlineSink } from '../src/engine/squares'
import type { WidgetPreset } from '../src/widgets'
import { renderCardFull } from './lib/cards'

export type Assert = (name: string, cond: boolean, detail?: string) => void
export const median = (xs: number[]) => { const s = [...xs].sort((a, b) => a - b); return s[s.length >> 1] }
export const time = <T>(f: () => T): [number, T] => { const a = performance.now(), r = f(); return [performance.now() - a, r] }
export function loadFactor(): number {
  const run = () => { let s = 0; for (let i = 0; i < 1e7; i++) s += (i & 7) * .5; return s }
  run()
  return Math.max(1, median([0, 1, 2].map(() => time(run)[0])) / 12)
}
/** Deterministic PRNG for the fuzzers (mulberry32). */
export const rng = (seed: number) => () => { seed = (seed + 0x6D2B79F5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296 }
export const key = (d: DotInstance) => `${d.x},${d.y},${d.r},${d.opacity},${d.color},${d.shape},${d.roundness},${d.join},${d.joint ? JSON.stringify(d.joint) : ''},${d.aspect},${d.rot},${d.motif}`
export const lumaOf = (c: string) => { const m = /^#([0-9a-f]{6})$/i.exec(c); if (!m) return .5; const v = [0, 2, 4].map(i => parseInt(m[1].slice(i, i + 2), 16) / 255); return .2126 * v[0] + .7152 * v[1] + .0722 * v[2] }
/** Ink of a card: mean luma above the card surface over the snap raster (px 1, dot480; joined cells through `insideJoined`). */
export function inkOf(p: WidgetPreset, t = 0): number {
  const { raster } = renderCardFull(p, { px: 1, t }), d = raster.data, surf = lumaOf(dot480.surface)
  let s = 0
  for (let i = 0; i < d.length; i += 3) s += Math.max(0, (.2126 * d[i] + .7152 * d[i + 1] + .0722 * d[i + 2]) / 255 - surf)
  return s / (d.length / 3)
}
/** Records the outline commands (and rasterizes them with a nonzero even-odd-free scanline test). */
export class Recorder implements OutlineSink {
  cmds: (['M' | 'L', number, number] | ['A', number, number, number, number, number, boolean] | ['R', number, number, number, number] | ['Z'])[] = []
  moveTo(x: number, y: number) { this.cmds.push(['M', x, y]) }
  lineTo(x: number, y: number) { this.cmds.push(['L', x, y]) }
  arc(cx: number, cy: number, r: number, a0: number, a1: number, ccw: boolean) { this.cmds.push(['A', cx, cy, r, a0, a1, ccw]) }
  rect(x: number, y: number, w: number, h: number) { this.cmds.push(['R', x, y, w, h]) }
  closePath() { this.cmds.push(['Z']) }
  /** The outline as polygons (arcs flattened to 32 segments). */
  polys(): [number, number][][] {
    const out: [number, number][][] = []
    let cur: [number, number][] = []
    for (const c of this.cmds) {
      if (c[0] === 'M') { if (cur.length) out.push(cur); cur = [[c[1], c[2]]] }
      else if (c[0] === 'L') cur.push([c[1], c[2]])
      else if (c[0] === 'A') { const [, cx, cy, r, a0, a1] = c; for (let i = 1; i <= 32; i++) { const a = a0 + (a1 - a0) * i / 32; cur.push([cx + r * Math.cos(a), cy + r * Math.sin(a)]) } }
      else if (c[0] === 'R') { if (cur.length) out.push(cur); out.push([[c[1], c[2]], [c[1] + c[3], c[2]], [c[1] + c[3], c[2] + c[4]], [c[1], c[2] + c[4]]]); cur = [] }
    }
    if (cur.length) out.push(cur)
    return out
  }
  /** Signed area (shoelace, y down: clockwise on screen > 0). */
  area(): number { let a = 0; for (const p of this.polys()) for (let i = 0; i < p.length; i++) { const [x0, y0] = p[i], [x1, y1] = p[(i + 1) % p.length]; a += x0 * y1 - x1 * y0 } return a / 2 }
  inside(x: number, y: number): boolean {
    let wind = 0
    for (const p of this.polys()) for (let i = 0; i < p.length; i++) {
      const [x0, y0] = p[i], [x1, y1] = p[(i + 1) % p.length]
      if (y0 <= y ? y1 > y && (x1 - x0) * (y - y0) - (x - x0) * (y1 - y0) > 0 : y1 <= y && (x1 - x0) * (y - y0) - (x - x0) * (y1 - y0) < 0) wind += y0 <= y ? 1 : -1
    }
    return wind !== 0
  }
}

/** Cards with no join layer at all (spaced squares, rotated sites, motifs). */
export const UNJOINED = new Set(['sq-gameboy', 'sq-schotter', 'sq-stitch'])
/** A cubic Bézier flattened to 16 line segments into a recorder (the rect outline's soft shapes). */
export function flatten(rec: { cmds: unknown[]; lineTo(x: number, y: number): void }, ax: number, ay: number, bx: number, by: number, x: number, y: number) {
  const last = rec.cmds[rec.cmds.length - 1] as [string, number, number] | undefined, ord = rec.cmds.slice().reverse().find(c => (c as string[])[0] === 'M' || (c as string[])[0] === 'L') as [string, number, number]
  const [x0, y0] = last && (last[0] === 'M' || last[0] === 'L') ? [last[1], last[2]] : [ord[1], ord[2]]
  for (let i = 1; i <= 16; i++) {
    const t = i / 16, m = 1 - t
    rec.lineTo(m * m * m * x0 + 3 * m * m * t * ax + 3 * m * t * t * bx + t * t * t * x, m * m * m * y0 + 3 * m * m * t * ay + 3 * m * t * t * by + t * t * t * y)
  }
}
/** Path sink that only counts commands (headless Canvas path). */
export class NullPath {
  count = () => {}
  moveTo() { this.count() } lineTo() { this.count() } arc() { this.count() } rect() { this.count() } closePath() { this.count() } arcTo() { this.count() } bezierCurveTo() { this.count() }
}
/** 4-connected components among dots on a lattice of pitch `P` (centres one pitch apart are neighbours). */
export function components(dots: DotInstance[], P: number): number {
  const at = new Map(dots.map((d, i) => [`${Math.round(d.x / P * 2)},${Math.round(d.y / P * 2)}`, i])), seen = new Set<number>()
  let n = 0
  for (let i = 0; i < dots.length; i++) {
    if (seen.has(i)) continue
    n++
    const stack = [i]; seen.add(i)
    while (stack.length) {
      const d = dots[stack.pop()!], x = Math.round(d.x / P * 2), y = Math.round(d.y / P * 2)
      for (const [dx, dy] of [[2, 0], [-2, 0], [0, 2], [0, -2]]) { const j = at.get(`${x + dx},${y + dy}`); if (j !== undefined && !seen.has(j)) { seen.add(j); stack.push(j) } }
    }
  }
  return n
}

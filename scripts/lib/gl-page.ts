/**
 * Browser side of the GPU draw measure (#707 item 14), bundled into scripts/lib/squares-page.ts: a card's live frames
 * drawn through the WebGL2 dot renderer (`renderWebGL`, the squares GL hook for joined and turned cells) instead of the
 * Canvas buffer fill, timed the way `SQ.time` times the Canvas draw, and its pixels against the Canvas fill and the
 * exact CPU reference.
 */
import { sampleLayersInto } from '../../src/engine/sampler/gridSampler'
import { renderCanvasBuffer } from '../../src/engine/renderer/canvasBuffer'
import { renderWebGL, sharedDotGL, type RenderOptions } from '../../src/engine/renderer/webgl/dotgl'
import { squircleExponent } from '../../src/engine/renderer/shapePath'
import { createDotBuffer, toDots } from '../../src/engine/buffer/dotBuffer'
import { dot480 as theme } from '../../src/engine/theme/tokens'
import type { DotInstance } from '../../src/engine/types'
import { widgetById, withChrome } from '../../src/widgets'

function canvas(w: number, h: number, scale: number) {
  const c = document.createElement('canvas'); c.width = Math.round(w * scale); c.height = Math.round(h * scale)
  const ctx = c.getContext('2d', { willReadFrequently: true })!
  return { c, ctx }
}
const clear = (S: ReturnType<typeof canvas>, scale: number) => {
  S.ctx.setTransform(1, 0, 0, 1, 0, 0); S.ctx.fillStyle = theme.surface; S.ctx.fillRect(0, 0, S.c.width, S.c.height); S.ctx.setTransform(scale, 0, 0, scale, 0, 0)
}
const size = (id: string) => { const p = widgetById(id)!, pitch = p.grid.pitch ?? theme.gridPx; return { p, w: p.grid.cols * pitch, h: p.grid.rows * pitch } }
const q = (xs: number[], f: number) => { const s = [...xs].sort((x, y) => x - y); return s.length ? +s[Math.min(s.length - 1, Math.floor(f * s.length))].toFixed(2) : NaN }

/**
 * `SQ.time`'s frames drawn on WebGL2: `toDots` (the GL path reads a dot list) and the GL draw with its copy into the
 * card's 2D canvas, each timed apart, through a 1 px read of the 2D canvas. Where the GL time goes: the draw alone
 * (waited for with a 1 px read of the GL canvas), the copy, and the draw of the plain dots alone and of the squares
 * hook's dots alone (joined and turned cells). `fell`: frames the GL renderer refused. `warmFrames`: draw only the last
 * this many warm-up frames (the timed frames still start at `warm` s); `every`: time the split-out parts on every
 * `every`-th timed frame only (each costs about two more full draws), the GL draw on all of them.
 */
export function glTime(id: string, frames: number, warm: number, css: number, dpr: number, warmFrames = Infinity, every = 1) {
  const { p, w, h } = size(id), grid = p.grid, lf = withChrome(p), fps = p.fps ?? 12
  const scale = Math.min(3, Math.max(1, Math.round(css / w * dpr * 4) / 4)), S = canvas(w, h, scale), gl = sharedDotGL()!, px = new Uint8Array(4)
  const buf = createDotBuffer(grid.cols * grid.rows), conv: number[] = [], draw: number[] = [], render: number[] = [], copy: number[] = [], plain: number[] = [], hook: number[] = []
  let fell = 0, nPlain = 0, nHook = 0
  const o = (dots: DotInstance[]): RenderOptions => ({ width: w, height: h, scale, dots, passes: [], theme })
  const timed = (dots: DotInstance[]) => { const a = performance.now(); if (!gl.render(o(dots))) fell++; gl.gl!.readPixels(0, 0, 1, 1, gl.gl!.RGBA, gl.gl!.UNSIGNED_BYTE, px); return performance.now() - a }
  const frame = (t: number, keep: boolean, apart: boolean) => {
    sampleLayersInto(lf({ t, data: { ...p.defaults } }), grid, p.style, theme, buf)
    const a = performance.now(), dots = toDots(buf), b = performance.now()
    clear(S, scale)
    if (!renderWebGL(S.ctx, dots, [], theme)) fell++
    S.ctx.getImageData(0, 0, 1, 1)
    const c = performance.now()
    if (keep) { conv.push(b - a); draw.push(c - b) }
    if (!apart) return
    // the same frame again, its draw and its copy apart, then each kind of dot alone
    const r = timed(dots), d = performance.now()
    gl.blit(S.ctx); S.ctx.getImageData(0, 0, 1, 1)
    const e = performance.now(), sq = dots.filter(x => x.join !== undefined || x.aspect), pl = dots.filter(x => !(x.join !== undefined || x.aspect))
    nPlain = pl.length; nHook = sq.length
    const tp = timed(pl), th = timed(sq)
    if (keep) { render.push(r); copy.push(e - d); plain.push(tp); hook.push(th) }
  }
  const n0 = Math.round(warm * fps)
  for (let n = Math.max(1, n0 - warmFrames + 1); n <= n0; n++) frame(n / fps, false, true)
  for (let n = 1; n <= frames; n++) frame((n0 + n) / fps, true, n % every === 0)
  return { id, scale, dots: buf.n, conv: q(conv, .5), conv95: q(conv, .95), gl: q(draw, .5), gl95: q(draw, .95), render: q(render, .5), copy: q(copy, .5), plain: q(plain, .5), nPlain, hook: q(hook, .5), nHook, fell }
}

interface Diff { changed: number; over3: number; over16: number; max: number; mean: number }
function diff(a: Uint8ClampedArray, b: Uint8ClampedArray): Diff {
  let changed = 0, over3 = 0, over16 = 0, max = 0, sum = 0
  for (let i = 0; i < a.length; i += 4) {
    const m = Math.max(Math.abs(a[i] - b[i]), Math.abs(a[i + 1] - b[i + 1]), Math.abs(a[i + 2] - b[i + 2]))
    sum += m
    if (m) { changed++; if (m > 3) over3++; if (m > 16) over16++; if (m > max) max = m }
  }
  const n = a.length / 4
  return { changed, over3, over16, max, mean: +(sum / n).toFixed(3) }
}
type Reference = (dots: DotInstance[], w: number, h: number, scale: number, n: number) => ImageData

/**
 * Card `id` at each time in `ts`, at canvas `scale`: the Canvas buffer fill (what the site draws), the WebGL2 draw and
 * the CPU reference (exact coverage, 4×4 supersampled). Pixels of GL against Canvas, and of each against the reference,
 * summed over the frames; the last frame's three pictures and the GL−Canvas difference (×4) as PNG data URLs.
 */
export function glPixels(id: string, ts: number[], scale: number, reference: Reference) {
  const { p, w, h } = size(id), A = canvas(w, h, scale), G = canvas(w, h, scale), n = squircleExponent(p.style.cornerRoundness ?? 0)
  const sum = (x: Diff, y: Diff): Diff => ({ changed: x.changed + y.changed, over3: x.over3 + y.over3, over16: x.over16 + y.over16, max: Math.max(x.max, y.max), mean: +((x.mean + y.mean)).toFixed(3) })
  const zero: Diff = { changed: 0, over3: 0, over16: 0, max: 0, mean: 0 }
  let glCanvas = zero, canvasRef = zero, glRef = zero, drawn = true, png: Record<string, string> = {}
  for (const t of ts) {
    const buf = sampleLayersInto(withChrome(p)({ t, data: { ...p.defaults } }), p.grid, p.style, theme), dots = toDots(buf)
    clear(A, scale); clear(G, scale)
    renderCanvasBuffer(A.ctx, buf)
    drawn &&= renderWebGL(G.ctx, dots, [], theme)
    const a = A.ctx.getImageData(0, 0, A.c.width, A.c.height), g = G.ctx.getImageData(0, 0, G.c.width, G.c.height), r = reference(dots, w, h, scale, n)
    glCanvas = sum(glCanvas, diff(g.data, a.data)); canvasRef = sum(canvasRef, diff(a.data, r.data)); glRef = sum(glRef, diff(g.data, r.data))
    const d = new ImageData(a.width, a.height)
    for (let i = 0; i < a.data.length; i += 4) { const m = Math.min(255, 4 * Math.max(Math.abs(a.data[i] - g.data[i]), Math.abs(a.data[i + 1] - g.data[i + 1]), Math.abs(a.data[i + 2] - g.data[i + 2]))); d.data[i] = d.data[i + 1] = d.data[i + 2] = m; d.data[i + 3] = 255 }
    const D = canvas(a.width, a.height, 1); D.ctx.putImageData(d, 0, 0)
    png = { canvas: A.c.toDataURL('image/png'), webgl: G.c.toDataURL('image/png'), diff: D.c.toDataURL('image/png') }
  }
  const k = ts.length, mean = (x: Diff) => ({ ...x, mean: +(x.mean / k).toFixed(3) })
  return { id, scale, px: A.c.width * A.c.height * k, drawn, glCanvas: mean(glCanvas), canvasRef: mean(canvasRef), glRef: mean(glRef), png }
}

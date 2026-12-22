/**
 * A heavy live card's first frame in slices (#794). A card page mounts its card with no entrance, and DotCanvas drew
 * the first live frame in the mount task: pond-maple's 17,000 dots and mirror-camera's 12,000 were that page's long
 * task on a phone. Now a heavy card samples that frame in row bands and traces its paths in slices, a few ms a task,
 * and fills it once at the end.
 *
 * Checks (dots, draw calls and counts, no wall clock):
 *  - the rule (`bandFirstFrame`): a heavy card with no local state and no transient goes in bands; a light card, local
 *    state, a running transient or a remounted blank canvas draws in one go, and a failed cheap test skips the estimate;
 *  - the estimate never reads a card that lights more dots than the bar as light, over every animated card;
 *  - the estimate evaluates at most 1 in 16 cells of a field that has no cells of its own (a call count);
 *  - banded sampling (`sampleLayersSteps`) gives the one-shot frame dot for dot, with another card sampled between
 *    every two bands, over every heavy card and a spread of others (lattices, sites, squares joins);
 *  - the sliced trace (`renderBufferSteps`) issues the one-shot render's fills with the same sub-paths, so the same pixels;
 *  - pond-maple's and mirror-camera's first frames take many short steps (a step count);
 *  - DotCanvas wires the bands on the first live frame, holds live frames until they finish, and samples live frames
 *    with the card's size curve; the worker, sent the style's plain fields, draws a size-curve card as the main thread does.
 *
 *   tsx scripts/verify/first-frame.ts
 */
import { readFileSync } from 'node:fs'
import type { Assert } from '../lib/check'
import type { DotStyle, Layer } from '../../src/engine/types'
import type { DotBuffer } from '../../src/engine/buffer/dotBuffer'
import type { SampleReply } from '../../src/workers/protocol'

/** A first frame's time (the clock quantizes it) and frame number. */
const FIRST = { t: 1.25, frame: 15 }

/** The style as DotCanvas sends it to the worker: its plain fields only (a function, `sizeCurve`, can't be posted). */
const posted = ({ shape, sizeMin, sizeMax, cornerRoundness, opacityMode, jitter, quantizeSteps, gap }: DotStyle): DotStyle => ({ shape, sizeMin, sizeMax, cornerRoundness, opacityMode, jitter, quantizeSteps, gap })

/** Every channel of a frame the renderer reads, as one string (joins, forms and aspects too when the frame has them). */
function bufferKey(b: DotBuffer): string {
  const parts = [`${b.n}|${b.shape}|${b.roundness}|${b.pitch}|${b.baseStart}|${b.palette.join(',')}|${JSON.stringify(b.joints ?? null)}`]
  for (let i = 0; i < b.n; i++) parts.push(`${b.x[i]},${b.y[i]},${b.r[i]},${b.opacity[i]},${b.tone[i]}${b.join ? `,${b.join[i]},${b.form![i]},${b.aspect![i]}` : ''}`)
  return parts.join(';')
}
/** A worker reply's dots, read over its transferred bytes (the layout `dotBufferOver` lays down). */
function replyKey(reply: SampleReply): string {
  if (reply.kind !== 'frame') return reply.kind
  const c = reply.capacity, b = reply.bytes, x = new Float32Array(b, 0, c), y = new Float32Array(b, 4 * c, c), r = new Float32Array(b, 8 * c, c), o = new Float32Array(b, 12 * c, c), t = new Uint8Array(b, 16 * c, c)
  const parts = [`${reply.n}`]
  for (let i = 0; i < reply.n; i++) parts.push(`${x[i]},${y[i]},${r[i]},${o[i]},${reply.palette[t[i]]}`)
  return parts.join(';')
}
const plainKey = (b: DotBuffer) => { const parts = [`${b.n}`]; for (let i = 0; i < b.n; i++) parts.push(`${b.x[i]},${b.y[i]},${b.r[i]},${b.opacity[i]},${b.palette[b.tone[i]]}`); return parts.join(';') }

/** A recording canvas: every fill with its alpha, colour and the path's calls, in order. */
function recorder() {
  const log: string[] = []
  const makePath = () => {
    const ops: string[] = []
    return new Proxy({ ops } as Record<string, unknown>, { get: (o, k) => (k === 'ops' ? o.ops : (...a: number[]) => { ops.push(`${String(k)}(${a.join(',')})`) }) })
  }
  const ctx = { globalAlpha: 1, fillStyle: '' as unknown, fill(p: { ops: string[] }) { log.push(`${this.globalAlpha}|${String(this.fillStyle)}|${p.ops.join(' ')}`) } }
  return { log, ctx, makePath }
}

export async function firstFrameChecks(assert: Assert) {
  const { bandFirstFrame, bandSteps, estimateDots, BAND_FIRST_DOTS } = await import('../../src/components/firstFrame')
  const { widgetPresets } = await import('../../src/widgets')
  const { withChrome } = await import('../../src/widgets/chrome')
  const { handleSample } = await import('../../src/workers/protocol')
  const { sampleLayersInto, sampleLayersSteps } = await import('../../src/engine/sampler/gridSampler')
  const { renderCanvasBuffer, renderBufferSteps } = await import('../../src/engine/renderer/canvasBuffer')
  const { createDotBuffer } = await import('../../src/engine/buffer/dotBuffer')
  const { forgetFrames } = await import('../../src/engine/sampler/repeat')
  const { installSquares } = await import('../../src/engine/squares')
  const { dot480 } = await import('../../src/engine/theme/tokens')
  installSquares()
  const byId = (id: string) => widgetPresets.find(p => p.id === id)!
  const frameOf = (id: string, at = FIRST, pure = false) => {
    const p = byId(id)
    return withChrome(p)({ t: at.t, frame: at.frame, data: { ...p.defaults }, grid: p.grid, ...(pure ? { pure } : {}) })
  }
  const bufFor = (p: { grid: { cols: number; rows: number } }) => createDotBuffer(p.grid.cols * p.grid.rows)

  // 1) the rule
  const maple = estimateDots(frameOf('pond-maple'), byId('pond-maple').grid), camera = estimateDots(frameOf('mirror-camera'), byId('mirror-camera').grid)
  const clock = byId('station-clock'), light = estimateDots(frameOf(clock.id), clock.grid)
  let asked = 0
  const est = (n: number) => () => { asked++; return n }
  const go = { local: false, transient: undefined, remounted: false }
  const rule = [
    bandFirstFrame(go, est(maple)), bandFirstFrame(go, est(camera)), !bandFirstFrame(go, est(light)),
    !bandFirstFrame({ ...go, local: true }, est(maple)), !bandFirstFrame({ ...go, transient: 'enter' }, est(maple)),
    !bandFirstFrame({ ...go, transient: 'burst' }, est(maple)), !bandFirstFrame({ ...go, remounted: true }, est(maple)),
  ]
  assert('first frame: a heavy card\'s first live frame goes in bands; a light card, local state, a transient or a remounted blank canvas draws in one go (#794)',
    rule.every(Boolean) && asked === 3, `pond-maple ~${maple}, mirror-camera ~${camera}, ${clock.id} ~${light} dots (bar ${BAND_FIRST_DOTS}); rule ${rule.map(r => (r ? 1 : 0)).join('')}; estimated ${asked} times for 7 asks`)

  // 2) no heavy card reads as light: a card only needs sampling when the estimate says light
  const missed: string[] = [], heavy: string[] = []
  let checked = 0
  for (const p of widgetPresets) {
    if (!p.animated) continue
    let layers: Layer[]
    try { layers = withChrome(p)({ t: FIRST.t, frame: FIRST.frame, data: { ...p.defaults }, grid: p.grid, pure: true }) } catch { continue }
    if (estimateDots(layers, p.grid) > BAND_FIRST_DOTS) { heavy.push(p.id); continue }
    checked++
    const buf = sampleLayersInto(layers, p.grid, p.style, dot480, bufFor(p))
    let lit = 0
    for (let i = 0; i < buf.n; i++) if (buf.r[i] > 0 && buf.opacity[i] > 0) lit++
    if (lit > BAND_FIRST_DOTS) missed.push(`${p.id} lights ${lit}`)
  }
  assert('first frame: no animated card that lights more dots than the bar reads as light (#794)', !missed.length && checked > 50, missed.slice(0, 4).join('; ') || `${checked} cards read light, all are`)

  // 3) the probe: about 1 in 16 cells of a field with no cells
  let calls = 0
  const full: Layer = { field: Object.assign(() => { calls++; return 1 }, {}) }
  const tile = byId('pond-maple').grid, n = estimateDots([full], tile), cells = tile.cols * tile.rows
  assert('first frame: the estimate evaluates at most 1 in 16 cells of a field without cells (#794)', calls > 0 && calls <= Math.ceil(tile.cols / 4) * Math.ceil(tile.rows / 4) && n === cells, `${calls} calls for ${cells} cells, estimate ${n}`)

  // 4) banded sampling ≡ one shot, and the sliced trace ≡ the one-shot render: every 3rd heavy card, every 4th other card
  //    (static ones too: lattices, sites, squares joins), with a small card sampled and traced between steps (every step
  //    early on, every 5th after: the pass changes come early, and a card every step would make this check minutes long)
  // the card in between: a small one with a lattice label (it takes the pooled scratch arrays, the covered mask too)
  const small = byId('station-clock'), other = withChrome(small)({ ...FIRST, data: { ...small.defaults }, grid: small.grid, pure: true }), otherBuf = bufFor(small)
  const disturb = () => { forgetFrames(); sampleLayersInto(other, small.grid, small.style, dot480, otherBuf); const r = recorder(); renderCanvasBuffer(r.ctx as never, otherBuf, r.makePath as never) }
  const differ: string[] = [], traced: string[] = []
  let compared = 0, joined = 0
  const often = (s: number) => s < 12 || s % 5 === 0
  for (const [k, p] of widgetPresets.entries()) {
    const h = heavy.indexOf(p.id)
    if (h >= 0 ? h % 3 : k % 4) continue
    let layers: Layer[]
    try { layers = withChrome(p)({ t: FIRST.t, frame: FIRST.frame, data: { ...p.defaults }, grid: p.grid, pure: true }) } catch { continue }
    forgetFrames()
    const one = sampleLayersInto(layers, p.grid, p.style, dot480, bufFor(p)), want = bufferKey(one)
    forgetFrames()
    const banded = bufFor(p), step = sampleLayersSteps(layers, p.grid, p.style, dot480, banded)
    for (let s = 0; step(3) && s < 1e5; s++) if (often(s)) disturb()
    compared++
    if (one.join) joined++
    if (bufferKey(banded) !== want) { differ.push(`${p.id}: ${banded.n} vs ${one.n} dots`); continue }
    const a = recorder(), b = recorder()
    renderCanvasBuffer(a.ctx as never, one, a.makePath as never)
    const t = renderBufferSteps(banded, b.makePath as never)
    for (let s = 0; t.trace(97); s++) if (often(s)) disturb()
    t.fill(b.ctx as never)
    if (a.log.join('\n') !== b.log.join('\n')) traced.push(`${p.id}: ${b.log.length} vs ${a.log.length} fills`)
  }
  assert('first frame: banded sampling gives the one-shot frame dot for dot, another card sampled between bands (#794)', !differ.length && compared > 60 && joined > 0, differ.slice(0, 4).join('; ') || `${compared} cards (${heavy.length} heavy, ${joined} with squares joins)`)
  assert('first frame: the sliced trace fills the one-shot render\'s paths, fill for fill (#794)', !traced.length, traced.slice(0, 4).join('; ') || `${compared} cards`)

  // 5) a heavy first frame is many short steps, not one (Node has no Path2D: a path that takes every call and keeps nothing)
  const g = globalThis as { Path2D?: unknown }
  g.Path2D ??= function Path2D() { return new Proxy({}, { get: () => () => {} }) }
  const counts = ['pond-maple', 'mirror-camera'].map(id => {
    const p = byId(id), job = bandSteps(frameOf(id, FIRST, true), p.grid, p.style, dot480, 0)
    forgetFrames()
    while (job.step());
    return job.frame.steps
  })
  assert('first frame: pond-maple\'s and mirror-camera\'s first frames take over 30 steps of 4 rows or 512 dots (#794)', counts.every(c => c > 30), `${counts.join(', ')} steps`)

  // 5b) the draw-speed probe keeps its slowest read: one short read came in fast in about one 4x load in four on CI,
  //     and pond-maple then drew 17,000 colour dots in one 100 to 150 ms task, pond-waterfall skipped its warm-up.
  //     A fast read needs a second; a slow one ends it; a later ask adds a third, then no more (#794)
  const { drawMsPer1k, fastDraw, seedDrawSpeed } = await import('../../src/widgets/drawSpeed')
  const { willBand } = await import('../../src/components/bandsLoader')
  const gp = globalThis as Record<string, unknown>, saved = [gp.OffscreenCanvas, gp.Path2D] as const, realNow = performance.now
  let probeClock = 1000, costs: number[] = []
  // each read builds two paths, the warm-up's and the timed one: a path costs the next listed ms on the clock
  gp.OffscreenCanvas = class { transferToImageBitmap() {} }
  gp.Path2D = function Path2D() { probeClock += costs.shift() ?? 0; return new Proxy({}, { get: () => () => {} }) }
  Object.defineProperty(performance, 'now', { value: () => probeClock, configurable: true, writable: true })
  let fastThenSlow: number[] = [], threeFast: number[] = [], leftover = -1, fastOk = false, slowOk = true
  try {
    seedDrawSpeed(null); costs = [0, .3, 0, 2.4]
    fastThenSlow = [drawMsPer1k(), costs.length]
    slowOk = willBand(17000) && !fastDraw()
    seedDrawSpeed(null); costs = [0, .3, 0, .3, 0, .3, 0, 3]
    threeFast = [drawMsPer1k(), costs.length]
    probeClock += 10; threeFast.push(drawMsPer1k(), costs.length)
    probeClock += 10; threeFast.push(drawMsPer1k()); leftover = costs.length
    fastOk = fastDraw() && !willBand(17000)
  } finally {
    gp.OffscreenCanvas = saved[0]; gp.Path2D = saved[1]
    Object.defineProperty(performance, 'now', { value: realNow, configurable: true, writable: true })
    seedDrawSpeed(null)
  }
  const r = (v: number) => Math.round(v * 100) / 100
  const probeOk = fastThenSlow[0] > 3 && fastThenSlow[1] === 0 && slowOk
    && threeFast[0] < 1 && threeFast[1] === 4 && threeFast[3] === 2 && threeFast[4] < 1 && leftover === 2 && fastOk
  assert('first frame: the draw-speed probe keeps its slowest read, takes two before it trusts a fast one and three at most (#794)', probeOk,
    `fast then slow: ${r(fastThenSlow[0])} ms/1k (bands ${slowOk}); three fast: ${threeFast.map(r).join(', ')}, ${leftover} paths left`)

  // 6) DotCanvas: bands on the first live frame, live frames held until they land, the size curve on live frames
  //    (its live frames, src/components/useLiveFrames.ts)
  const src = readFileSync(new URL('../../src/components/useLiveFrames.ts', import.meta.url), 'utf8')
  // the hook's body bands the first frame, and DotCanvas still calls the hook (nothing here mounts DotCanvas)
  const called = /\buseLiveFrames\(\{/.test(readFileSync(new URL('../../src/components/DotCanvas.tsx', import.meta.url), 'utf8'))
  const wired = called && /if \(!useGL && bandFirstFrame\(\{ local: liveLocal\(\), transient: tr\?\.kind, remounted: paintedRef\.current !== null && paintedRef\.current !== canvas \}, \(\) => estimateDots\(all, g\)\)\) \{\s*stopBand\(\)\s*bandRef\.current = \{ canvas, cancel: runBands\(bandSteps\(all, g, ls, theme, splitChunk\(\)(?:, [^)]+)?\)/.test(src)
  const held = /if \(bandRef\.current && !sync\) return/.test(src) && src.indexOf('if (bandRef.current && !sync) return') < src.indexOf('const all = layers({ t, frame, data: d')
  // the main-thread CPU frame samples in ./liveCpu.ts with the style it is handed (#794)
  const cpu = readFileSync(new URL('../../src/components/liveCpu.ts', import.meta.url), 'utf8')
  const curve = /ls = sizeCurve \? \{ \.\.\.s, sizeCurve \} : s/.test(src) && /kept\.frame\(all, g, ls, theme,/.test(src) && /next = sampleLayersInto\(all, grid, style, theme, local, from\)/.test(cpu)
  assert('first frame: DotCanvas samples a heavy first live frame in bands, holds live frames until it lands, and keeps the size curve on live frames (#794)', wired && held && curve, `bands ${wired}, held ${held}, curve ${curve}`)

  // 7) the worker, sent the style's plain fields, draws what the main thread draws (pond-maple; mirror-camera's size curve)
  const same: string[] = []
  for (const id of ['pond-maple', 'mirror-camera']) {
    const p = byId(id), data = { ...p.defaults }
    forgetFrames()
    const main = plainKey(sampleLayersInto(withChrome(p)({ ...FIRST, data, grid: p.grid }), p.grid, p.style, dot480, bufFor(p)))
    forgetFrames()
    if (replyKey(handleSample({ kind: 'sample', card: 1, seq: 1, preset: id, ...FIRST, data, grid: p.grid, style: posted(p.style), theme: dot480 })) !== main) same.push(`${id} differs`)
  }
  assert('first frame: the worker draws a card as the main thread does, size curve included (#794)', !same.length, same.join('; ') || 'pond-maple, mirror-camera')
}

if (/verify[\\/]first-frame\.ts$/.test(process.argv[1] ?? '')) {
  const { checker } = await import('../lib/check')
  const { assert, done } = checker('first frame')
  await firstFrameChecks(assert)
  done('first frame checks passed')
}

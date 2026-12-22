/**
 * Strip-banded Canvas first-draw checks (#794):
 *  - `bandStaticDraw`: dense CPU static stills band across tasks; WebGL, direct edits and light stills draw at once.
 *  - `stripBounds`: disjoint integer device-pixel bands partition `[0, bh)` with no gaps and no overlap.
 *  - Strips sized by cost: each strip takes as many bands as fit `STRIP_MS` at the cost per dot the strips before it
 *    took, so pond-maple's colour picture (four times a grey card's cost per dot) never makes a strip over the 50 ms
 *    line; the rows left are drawn in the blit, clipped to whole device rows.
 *  - `createDotsBandDrawer`: preserves global first-seen `(color, opacity)` fill order (even when a strip reverses
 *    local first-seen order), includes ±1 px boundary dots, emits exact `renderCanvas` path ops on `vision-camera`,
 *    `level-03` and `silhouette`, blits each strip at `(0, py0)` and closes every bitmap.
 *  - `createBufferBandDrawer`: matches `renderCanvasBuffer` path ops and global fill order on `sq-ammann` (joined and
 *    turned squares) and `pond-maple`, and `dispose()` closes every pending bitmap on cancel.
 *  - `useStaticFrames.ts`, `useLiveFrames.ts` and `canvasDraw.ts` wire strip-banded first draws and size-change fallback.
 *
 *   tsx scripts/verify/canvas-bands.ts
 */
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import type { Assert } from '../lib/check'
import type { DotInstance } from '../../src/engine/types'
import type { PathSink } from '../../src/engine/renderer/canvasRenderer'
import { createBufferBandDrawer, createDotsBandDrawer, FINE_BANDS, stripBounds, type BandFactories, type BandOptions, type BlitCtx, type StripSurface } from '../../src/engine/renderer/canvasBands'
import { BAND_DRAW_DOTS, BAND_DRAW_MS, isSlowDraw, MIN_SLOW_MS_PER_1K } from '../../src/components/bandsLoader'
import { runSteps } from '../../src/components/firstFrame'
import { bandStaticDraw } from '../../src/components/staticFrame'

interface FakeBitmap { id: number; w: number; h: number; ty: number; fills: { alpha: number; color: string; ops: string }[]; closed: boolean; cost: number }

/**
 * A recording 2D surface and a clock that moves `perDot` ms for every dot traced (each dot's path starts with a
 * moveTo, a square's with a rect), so a strip's "time" is its dots times a card's cost per dot. The blit's own fills (the rows no strip took)
 * are recorded as one more bitmap, `direct`, with `ty` the clip's top.
 */
function makeMockEnv(perDot = 0) {
  let nextId = 1
  const created: FakeBitmap[] = []
  let active: FakeBitmap['fills'] = [], curTy = 0, curW = 0, curH = 0, clock = 0, mark = 0
  const makePath = (): PathSink & Path2D => {
    const ops: string[] = []
    const p: PathSink = {
      moveTo(x, y) { ops.push(`M${x},${y}`); clock += perDot }, lineTo(x, y) { ops.push(`L${x},${y}`) },
      arcTo(a, b, c, d, r) { ops.push(`T${a},${b},${c},${d},${r}`) }, bezierCurveTo(a, b, c, d, x, y) { ops.push(`C${a},${b},${c},${d},${x},${y}`) },
      arc(x, y, r, a0, a1) { ops.push(`A${x},${y},${r},${a0},${a1}`) }, rect(x, y, w, h) { ops.push(`R${x},${y},${w},${h}`); clock += perDot },
      closePath() { ops.push('Z') },
    }
    return Object.assign(p, { ops }) as unknown as PathSink & Path2D
  }
  const record = { globalAlpha: 1, fillStyle: '' as string | CanvasGradient | CanvasPattern, fill(p: Path2D) { active.push({ alpha: this.globalAlpha, color: String(this.fillStyle), ops: (p as unknown as { ops: string[] }).ops.join(' ') }) } }
  const makeSurface = (w: number, h: number): StripSurface<FakeBitmap> => {
    curW = w; curH = h
    const ctx = { ...record, setTransform(_a: number, _b: number, _c: number, _d: number, _e: number, f: number) { curTy = f } }
    return {
      get width() { return curW }, set width(v: number) { curW = v },
      get height() { return curH }, set height(v: number) { curH = v },
      getContext: () => ctx,
      transferToImageBitmap() {
        const bmp: FakeBitmap = { id: nextId++, w: curW, h: curH, ty: curTy, fills: active, closed: false, cost: clock - mark }
        active = []; mark = clock
        created.push(bmp)
        return bmp
      },
    }
  }
  const factories: BandFactories<FakeBitmap> = {
    makeSurface, makePath, closeBitmap: b => { b.closed = true }, now: () => clock,
  }
  const blits: { bmp: FakeBitmap; dx: number; dy: number }[] = []
  const direct: FakeBitmap[] = []
  let clipTop = 0
  const blitCtx: BlitCtx<FakeBitmap> = {
    ...record, setTransform() {}, clearRect() {}, save() {}, restore() {}, beginPath() {}, clip() {},
    rect(_x, y) { clipTop = y },
    drawImage(b, dx, dy) { blits.push({ bmp: b, dx, dy }) },
  }
  /** Blit `drawer` and file the blit's own fills as the `direct` bitmap. */
  const blit = (drawer: { blit(ctx: BlitCtx<FakeBitmap>): number }) => {
    active = []; mark = clock; clipTop = 0
    drawer.blit(blitCtx)
    if (active.length) direct.push({ id: nextId++, w: curW, h: 0, ty: -clipTop, fills: active, closed: true, cost: clock - mark })
    active = []
  }
  const opts = (msPer1k?: number): BandOptions<FakeBitmap> => ({ msPer1k, factories })
  return { factories, created, blits, direct, blit, opts, makePath }
}

/** The Path2D probe on a 4x-class runner (ms per 1,000 dots): the first strip guesses `PRIOR_X` times it. */
const PROBE_4X = 3

export async function canvasBandChecks(assert: Assert) {
  const { renderCanvas } = await import('../../src/engine/renderer/canvasRenderer')
  const { renderCanvasBuffer } = await import('../../src/engine/renderer/canvasBuffer')
  const { sampleLayers, sampleLayersInto } = await import('../../src/engine/sampler/gridSampler')
  const { createDotBuffer } = await import('../../src/engine/buffer/dotBuffer')
  const { installSquares } = await import('../../src/engine/squares')
  const { dot480 } = await import('../../src/engine/theme/tokens')
  const { withChrome } = await import('../../src/widgets/chrome')
  const { mosaicBoard } = await import('../../src/widgets/boards/mosaic')
  const { audioBoard } = await import('../../src/widgets/boards/audio')
  const { henry3Board } = await import('../../src/widgets/boards/henry3')
  const { sqAmmann } = await import('../../src/widgets/boards/squaresAmmann')
  const { pondBoard } = await import('../../src/widgets/boards/pond')
  installSquares()

  // 1) Rule + speed gate + stripBounds partition
  {
    const ruleOk = bandStaticDraw({ webgl: false, direct: false, slow: true, dots: BAND_DRAW_DOTS + 1 })
      && !bandStaticDraw({ webgl: false, direct: false, slow: false, dots: 15000 })
      && !bandStaticDraw({ webgl: false, direct: false, slow: true, dots: BAND_DRAW_DOTS })
      && !bandStaticDraw({ webgl: true, direct: false, slow: true, dots: 15000 })
      && !bandStaticDraw({ webgl: false, direct: true, slow: true, dots: 15000 })
    // 1x-class (~0.8 ms/1k dots) skips banding even at 20k dots; 4x-class (~2.8 ms/1k) bands dense cards (>= 6k) and skips sparse ones
    const speedOk = !isSlowDraw(0.8, 20000) && !isSlowDraw(1.2, 13000) && isSlowDraw(2.8, 7000) && isSlowDraw(2.8, 20000)
      && !isSlowDraw(2.8, 3000) && !isSlowDraw(2.8, 2000) && MIN_SLOW_MS_PER_1K >= 1.2 && BAND_DRAW_MS >= 10
    let partOk = true
    for (const bh of [2, 17, 576, 864, 1001]) {
      const k = Math.min(FINE_BANDS, bh), ys = stripBounds(bh, k), base = Math.floor(bh / k)
      if (ys[0] !== 0 || ys[k] !== bh) partOk = false
      for (let s = 0; s < k; s++) {
        if (ys[s + 1] <= ys[s]) partOk = false
        if (s < k - 1 && ys[s + 1] - ys[s] !== base) partOk = false
      }
    }
    assert('canvas bands: bandStaticDraw rule, 1x vs 4x draw-speed gate and uniform disjoint band partition (#794)', ruleOk && speedOk && partOk, `rule=${ruleOk} speed=${speedOk} part=${partOk}`)
  }

  // 2) Global first-seen fill order preserved even when a lower strip sees groups in reversed order
  {
    const dots: DotInstance[] = [
      // strip 0: red first, then blue
      { x: 10, y: 10, r: 2, opacity: 1, color: '#ff0000', shape: 'circle' },
      { x: 20, y: 10, r: 2, opacity: 1, color: '#0000ff', shape: 'circle' },
      // strip 1: blue appears before red in array order, but global fill order must still be red then blue
      { x: 10, y: 90, r: 2, opacity: 1, color: '#0000ff', shape: 'circle' },
      { x: 10, y: 90, r: 2, opacity: 1, color: '#ff0000', shape: 'circle' },
    ]
    // every dot costs more than a strip's budget, so each band with dots is a strip of its own and the lower pair's band
    // comes after the upper pair's: in every strip (and the blit's own rows) red still fills before blue
    const env = makeMockEnv(4e4)
    const d = createDotsBandDrawer(dots, 100, 100, 1, env.opts(1e4))!
    while (d.step());
    env.blit(d)
    const outs = [...env.created, ...env.direct], pairs = outs.filter(b => b.fills.length === 2)
    const orders = pairs.map(b => b.fills.map(f => f.color).join(','))
    const lower = outs.some(b => b.ty <= -84 && b.fills.length === 2)
    const closed = env.created.every(b => b.closed)
    assert('canvas bands: lower strip preserves global first-seen fill order and closes bitmaps (#794)',
      env.created.length >= 2 && lower && orders.every(o => o === '#ff0000,#0000ff') && closed && env.blits.length === env.created.length,
      `strips=${env.created.length} orders=${orders.join(' ')} closed=${closed}`)
  }

  /**
   * Drive `drawer` to the end and check what it drew: every strip blitted at its own top and closed, strips in order
   * with no overlap and the blit's own rows under them, every fill sequence a subsequence of the one-shot draw's
   * (`full`), and no strip, nor the blit, costing `limit` ms or more at the env's cost per dot.
   */
  const checkStrips = (id: string, drawer: { step(): boolean; blit(ctx: BlitCtx<FakeBitmap>): number; readonly strips: number }, env: ReturnType<typeof makeMockEnv>, full: string[], bh: number, limit: number, bad: string[]) => {
    let steps = 1
    while (drawer.step()) steps++
    const strips = drawer.strips
    env.blit(drawer)
    // a step a strip, and one more that hands the rows left to the blit (in a task of its own)
    if (steps !== strips + (env.direct.length ? 1 : 0)) bad.push(`${id}: steps=${steps} vs strips=${strips}`)
    for (const b of env.blits) if (b.dx !== 0 || b.dy !== -b.bmp.ty || !b.bmp.closed) { bad.push(`${id}: bad blit dx=${b.dx} dy=${b.dy} ty=${b.bmp.ty} closed=${b.bmp.closed}`); break }
    let bottom = 0
    for (const b of [...env.created, ...env.direct]) {
      if (-b.ty < bottom || -b.ty + b.h > bh) bad.push(`${id}: strip at ${-b.ty} (${b.h} tall) overlaps ${bottom} or passes ${bh}`)
      bottom = -b.ty + b.h
      if (b.cost >= limit) bad.push(`${id}: a strip cost ${b.cost.toFixed(1)} ms`)
      let pos = 0
      for (const f of b.fills) {
        const k = `${f.alpha}|${f.color}`
        while (pos < full.length && full[pos] !== k) pos++
        if (pos >= full.length) { bad.push(`${id}: fill order diverged at ${k}`); break }
        pos++
      }
    }
    if (!env.created.every(b => b.closed)) bad.push(`${id}: unclosed bitmap after blit`)
    return { strips, costs: [...env.created, ...env.direct].map(b => Math.round(b.cost)) }
  }

  // 3) Static dense cards (vision-camera, level-03, silhouette) at a 4x-class cost (3 ms per 1,000 dots, a quarter of
  // the first strip's guess): several strips, exact fill order, blit bounds and the rows left drawn in the blit
  {
    const vision = mosaicBoard.find(p => p.id === 'vision-camera')!
    const level03 = audioBoard.find(p => p.id === 'level-03')!
    const sil = henry3Board.find(p => p.id === 'silhouette')!
    const bad: string[] = [], said: string[] = []
    for (const p of [vision, level03, sil]) {
      const layers = withChrome(p)({ t: 0, frame: 0, data: { ...p.defaults }, grid: p.grid, pure: true })
      const dots = sampleLayers(layers, p.grid, p.style, dot480)
      const pitch = (p.grid.pitch ?? dot480.gridPx) * 2
      const bw = p.grid.cols * pitch, bh = p.grid.rows * pitch
      const env = makeMockEnv(3 / 1000), free = makeMockEnv()
      const drawer = createDotsBandDrawer(dots, bw, bh, 1, env.opts(PROBE_4X))
      if (!drawer) { bad.push(`${p.id}: no drawer`); continue }
      const fullKeys: string[] = []
      const origPath = globalThis.Path2D
      globalThis.Path2D = function MockPath() { return free.makePath() } as unknown as typeof Path2D
      try {
        const rec = { globalAlpha: 1, fillStyle: '', fill() { fullKeys.push(`${rec.globalAlpha}|${rec.fillStyle}`) } }
        renderCanvas(rec as unknown as CanvasRenderingContext2D, dots)
      } finally { globalThis.Path2D = origPath }
      const { strips, costs } = checkStrips(p.id, drawer, env, fullKeys, bh, 50, bad)
      if (strips < 1 || !env.direct.length) bad.push(`${p.id}: ${strips} strips, ${env.direct.length} blit rows`)
      said.push(`${p.id} ${costs.join('+')} ms`)
    }
    assert('canvas bands: vision-camera, level-03 and silhouette split cleanly across strips with exact fill order and blit bounds (#794)',
      !bad.length, bad.slice(0, 4).join('; ') || said.join(', '))
  }

  // 4) Live heavy cards (sq-ammann with joined/turned squares, pond-maple): buffer strips match renderCanvasBuffer's fill
  // order, dispose cleanly, and pond-maple's strips stay under the long-task line at the cost a slow runner measured
  // for it (13 ms per 1,000 dots, against the probe's 3): 4 strips of ~4,300 dots by count came to 56 ms
  {
    const maple = pondBoard.find(p => p.id === 'pond-maple')!
    const bad: string[] = [], said: string[] = []
    for (const [p, perDot] of [[sqAmmann, 3 / 1000], [maple, 13 / 1000]] as const) {
      const layers = withChrome(p)({ t: 1.25, frame: 15, data: { ...p.defaults }, grid: p.grid, pure: true })
      const buf = sampleLayersInto(layers, p.grid, p.style, dot480, createDotBuffer(p.grid.cols * p.grid.rows))
      // the card page's canvas on a phone: 1.75x
      const bw = Math.round(p.grid.cols * (p.grid.pitch ?? dot480.gridPx) * 1.75), bh = Math.round(p.grid.rows * (p.grid.pitch ?? dot480.gridPx) * 1.75)
      const env = makeMockEnv(perDot)
      const drawer = createBufferBandDrawer(buf, bw, bh, 1.75, env.opts(PROBE_4X))
      if (!drawer) { bad.push(`${p.id}: no drawer`); continue }
      // cancel mid-way test on a second drawer
      const cancelEnv = makeMockEnv(perDot)
      const cancelDrawer = createBufferBandDrawer(buf, bw, bh, 1.75, cancelEnv.opts(PROBE_4X))!
      cancelDrawer.step(); cancelDrawer.step(); cancelDrawer.dispose()
      if (cancelEnv.created.length === 0 || !cancelEnv.created.every(b => b.closed)) bad.push(`${p.id}: dispose leaked bitmap`)
      const fullKeys: string[] = []
      renderCanvasBuffer({ globalAlpha: 1, fillStyle: '', fill() { fullKeys.push(`${this.globalAlpha}|${this.fillStyle}`) } }, buf, makeMockEnv().makePath)
      const { strips, costs } = checkStrips(p.id, drawer, env, fullKeys, bh, 50, bad)
      // and in few tasks: its ~220 ms of drawing in strips near `STRIP_MS` each
      if (strips < 1 || (p === maple && (strips < 4 || costs.length > 9))) bad.push(`${p.id}: ${strips} strips (${costs.join('+')} ms)`)
      said.push(`${p.id} ${costs.join('+')} ms`)
    }
    assert('canvas bands: sq-ammann and pond-maple buffer strips match renderCanvasBuffer fill order, stay under the long-task line and dispose cleanly (#794)',
      !bad.length, bad.slice(0, 4).join('; ') || said.join(', '))
  }

  // 5) Wiring + lazy chunk + early canvas mount check
  {
    const staticSrc = readFileSync(new URL('../../src/components/useStaticFrames.ts', import.meta.url), 'utf8')
    const liveSrc = readFileSync(new URL('../../src/components/useLiveFrames.ts', import.meta.url), 'utf8')
    const drawSrc = readFileSync(new URL('../../src/components/canvasDraw.ts', import.meta.url), 'utf8')
    const firstSrc = readFileSync(new URL('../../src/components/firstFrame.ts', import.meta.url), 'utf8')
    const loaderSrc = readFileSync(new URL('../../src/components/bandsLoader.ts', import.meta.url), 'utf8')
    const bandDrawSrc = readFileSync(new URL('../../src/components/bandDraw.ts', import.meta.url), 'utf8')
    const dotCanvasSrc = readFileSync(new URL('../../src/components/DotCanvas.tsx', import.meta.url), 'utf8')
    const fieldSrc = readFileSync(new URL('../../src/hooks/useDotField.ts', import.meta.url), 'utf8')
    // the strip chunk (bandDraw.ts: canvasBands and the static blit) is only ever imported lazily
    const noStaticImport = [staticSrc, liveSrc, drawSrc, firstSrc, dotCanvasSrc, fieldSrc, loaderSrc].every(s => !/^import\s+(?!type\b).*(renderer\/canvasBands|\/bandDraw)/m.test(s))
    const lazyLoad = /import\(['"]\.\/bandDraw['"]\)/.test(loaderSrc) && /from '\.\.\/engine\/renderer\/canvasBands'/.test(bandDrawSrc)
      && /postTask\(\(\) => \{ if \(alive\) maybeLoadCanvasBands\(/.test(fieldSrc)
      && /postTask\(\(\) => \{ if \(alive\) maybeLoadCanvasBands\(/.test(dotCanvasSrc)
      && /frame\.steps === 0 && getPx/.test(firstSrc)
    const earlyCanvas = /onCanvas\?\.\(layers\)/.test(fieldSrc) && /denseCanvas\?\.layers === layers/.test(dotCanvasSrc)
    const directBuf = /onBufferRef\.current = paintStaticBuffer/.test(staticSrc) && /onBufferRef\?\.current/.test(fieldSrc)
    const paintGuardedAhead = /!enterSpec && pagePaintedRef\.current/.test(liveSrc) && /!gated && pagePaintedRef\.current/.test(staticSrc) && /id2 = requestAnimationFrame\(\(\) => \{ if \(on\) pagePaintedRef\.current = true \}\)/.test(dotCanvasSrc)
    const ok = /bandStaticDraw\(/.test(staticSrc) && /createBufferBandDrawer\(/.test(staticSrc) && /drawStaticBuffer\(/.test(staticSrc)
      && /currentPx/.test(liveSrc) && /drawer\.bw === s\.bw && drawer\.bh === s\.bh && drawer\.scale === s\.scale/.test(bandDrawSrc)
      && noStaticImport && lazyLoad && earlyCanvas && directBuf && paintGuardedAhead
    assert('canvas bands: lazy chunk, early dense canvas mount, pre-toDots direct DotBuffer draw and post-paint ahead guard (#794)',
      ok, `noStaticImport=${noStaticImport} lazyLoad=${lazyLoad} earlyCanvas=${earlyCanvas} directBuf=${directBuf} paintGuardedAhead=${paintGuardedAhead}`)
  }

  // 6) Regression check for runSteps async chunk wait (takeWait must consume the promise once and finish without looping)
  {
    let stepCalls = 0, waitChecks = 0, finished = false
    let pending: Promise<void> | null = null
    let release!: () => void
    const gate = new Promise<void>(r => { release = r })
    await new Promise<void>((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error('runSteps hung on async wait')), 2000)
      runSteps(
        () => {
          stepCalls++
          if (stepCalls === 1) { pending = gate; return true }
          return stepCalls < 3
        },
        () => { finished = true; clearTimeout(timer); resolve() },
        false,
        0,
        () => { waitChecks++; const w = pending; pending = null; return w },
      )
      setTimeout(() => release(), 10)
    })
    assert('canvas bands: runSteps consumes pending chunk wait once and finishes cleanly (#794)',
      finished && stepCalls === 3 && waitChecks >= 3, `finished=${finished} steps=${stepCalls} waits=${waitChecks}`)
  }
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const { checker } = await import('../lib/check')
  const { assert, done } = checker('canvas-bands')
  await canvasBandChecks(assert)
  done('canvas-bands checks passed')
  process.exit(0)
}

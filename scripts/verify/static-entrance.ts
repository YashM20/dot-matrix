/**
 * Grid card first-draw and static entrance regression checks (#794):
 *  - Dense static cards (above `WORKER_ENTER_DOTS`) start the sample worker for their 420 ms entrance and `p = 1`
 *    settled frame, and any registered static card on a page already running the worker reuses it; light static
 *    pages like /components/ stay below `WORKER_ENTER_DOTS` and never fetch the 26 kB worker chunk.
 *  - While a cold worker boots on the first dense card, the main thread races a banded sample (`needMainSample`)
 *    and draws low-p preview frames (`<= PREVIEW_MAX_DOTS`, capped by `PREVIEW_MAX_MS`) until the worker replies.
 *  - The worker caches each static card's sampled `DotBuffer` once per entrance (`StaticRevealCache`), serves
 *    subsequent reveal frames from that cached buffer bit-identically (plain and squares `ext` frames), refreshes
 *    on data/theme change, never caches animated cards, and evicts on `p = 1`.
 *  - Static card first draws defer out of React render (`deferStaticSample`, `useDotField.ts`), heavy non-worker
 *    draws band into row slices (`BAND_STATIC_DOTS`), and `DotCanvas` never calls `gpuLayers` in render.
 *  - Entering animated cards skip the main-thread `layers()` call on frame 0 (`p === 0`), and `handleSample`
 *    reports `gpu: true` when a preset's layers carry GPU passes.
 *
 *   tsx scripts/verify/static-entrance.ts
 */
import { readFileSync } from 'node:fs'
import { createDotBuffer, toDots } from '../../src/engine/buffer/dotBuffer'
import { sampleLayersInto, sampleLayersSteps } from '../../src/engine/sampler/gridSampler'
import { installSquares } from '../../src/engine/squares'
import { deerflowMosaic, dot480 } from '../../src/engine/theme/tokens'
import type { DotInstance } from '../../src/engine/types'
import { estimateDots } from '../../src/components/firstFrame'
import { BAND_STATIC_DOTS, PREVIEW_MAX_DOTS, PREVIEW_MAX_MS, SYNC_CELLS, WORKER_ENTER_DOTS, deferStaticSample, needMainSample, usesWorkerEnter } from '../../src/components/staticFrame'
import { withChrome } from '../../src/widgets/chrome'
import { registerPresets } from '../../src/widgets/registry'
import { handleSample, type SampleReply, type StaticRevealCache } from '../../src/workers/protocol'
import { checker, type Assert } from '../lib/check'

const sameDots = (a: DotInstance[], b: DotInstance[]): boolean => {
  if (a.length !== b.length) return false
  for (let i = 0; i < a.length; i++) {
    const p = a[i], q = b[i]
    if (p.x !== q.x || p.y !== q.y || p.r !== q.r || Math.abs(p.opacity - q.opacity) > 1e-6 || p.color !== q.color || p.join !== q.join || p.aspect !== q.aspect || p.rot !== q.rot) return false
  }
  return true
}

const replyDots = (reply: Extract<SampleReply, { kind: 'frame' }>) => {
  const c = reply.capacity, b = reply.bytes
  const buf = {
    x: new Float32Array(b, 0, c), y: new Float32Array(b, 4 * c, c), r: new Float32Array(b, 8 * c, c),
    opacity: new Float32Array(b, 12 * c, c), tone: new Uint8Array(b, 16 * c, c),
    n: reply.n, capacity: c, bytes: b, palette: reply.palette, shape: reply.shape, roundness: reply.roundness, pitch: reply.pitch,
    ext: reply.ext, joints: reply.joints,
    ...(reply.ext ? { aspect: new Float32Array(reply.ext, 0, c), join: new Uint16Array(reply.ext, 4 * c, c), form: new Uint8Array(reply.ext, 6 * c, c) } : {}),
  }
  return toDots(buf)
}

export async function staticEntranceChecks(assert: Assert) {
  installSquares()
  const [{ mosaicBoard }, { componentsBoard }, { squaresBoard }, { cinemaBoard }, { gpuStarfield }] = await Promise.all([
    import('../../src/widgets/boards/mosaic'),
    import('../../src/widgets/boards/components'),
    import('../../src/widgets/boards/squares'),
    import('../../src/widgets/boards/cinema'),
    import('../../src/widgets/boards/gpu'),
  ])

  // 1) Worker entrance rule: dense static cards start the worker, pages already running it reuse it, light pages stay off it
  {
    const base = { ready: true, live: false, transient: 'enter', webgl: false, svg: false, workerPreset: true, workerOk: true, workerActive: false, dense: true, failed: false }
    const ok = usesWorkerEnter(base)
      && usesWorkerEnter({ ...base, dense: false, workerActive: true })
      && !usesWorkerEnter({ ...base, dense: false, workerActive: false })
      && !usesWorkerEnter({ ...base, ready: false })
      && !usesWorkerEnter({ ...base, live: true })
      && !usesWorkerEnter({ ...base, transient: 'change' })
      && !usesWorkerEnter({ ...base, transient: null })
      && !usesWorkerEnter({ ...base, webgl: true })
      && !usesWorkerEnter({ ...base, svg: true })
      && !usesWorkerEnter({ ...base, workerPreset: false })
      && !usesWorkerEnter({ ...base, workerOk: false })
      && !usesWorkerEnter({ ...base, failed: true })
    const mainOk = needMainSample({ ready: true, live: false, workerEnter: false, bootRace: false })
      && !needMainSample({ ready: true, live: false, workerEnter: true, bootRace: false })
      && needMainSample({ ready: true, live: false, workerEnter: true, bootRace: true })
      && !needMainSample({ ready: false, live: false, workerEnter: false, bootRace: true })
      && !needMainSample({ ready: true, live: true, workerEnter: false, bootRace: true })
    const staticSrc = readFileSync(new URL('../../src/components/useStaticFrames.ts', import.meta.url), 'utf8')
    const canvasSrc = readFileSync(new URL('../../src/components/DotCanvas.tsx', import.meta.url), 'utf8')
    const workerSrc = readFileSync(new URL('../../src/workers/sampleWorker.ts', import.meta.url), 'utf8')
    const settles = /\{ p: 1, mask: enterSpec\?\.mask, edge: \.06 \}/.test(staticSrc)
      && /if \(settled && settled\.key === fieldKey && settled\.canvas === canvas && settled\.bw === bw && settled\.bh === bh\) return/.test(staticSrc)
    const bootRace = /const mainReady = workerEnter \|\| dotsReady/.test(staticSrc)
      && /preview\.length <= PREVIEW_MAX_DOTS/.test(staticSrc)
      && /PREVIEW_MAX_MS/.test(staticSrc)
      && /if \(req\.kind === 'warm'\)/.test(workerSrc)
      && /warmWorker\(found\)/.test(canvasSrc)
      && /needMainSample\(/.test(canvasSrc)
    const wired = /usesWorkerEnter\(/.test(canvasSrc) && /workerActive: ready && workerRunning\(\)/.test(canvasSrc)
    // /components/ static cards all stay below WORKER_ENTER_DOTS (zero worker chunk fetch on light UI pages);
    // /dashboards/ (mosaic) top static cards all exceed WORKER_ENTER_DOTS
    const bad: string[] = []
    for (const p of componentsBoard.filter(x => !x.animated && !x.clock && !x.media)) {
      const est = estimateDots(withChrome(p)({ t: 0, frame: 0, data: { ...p.defaults }, grid: p.grid, pure: true }), p.grid)
      if (est > WORKER_ENTER_DOTS) bad.push(`components/${p.id}: est ${est} > ${WORKER_ENTER_DOTS}`)
    }
    for (const id of ['thermal-monitor', 'ev-charge', 'codex-usage', 'fitness-rings', 'henry-sleep', 'ai-assistant']) {
      const p = mosaicBoard.find(x => x.id === id)!
      const est = estimateDots(withChrome(p)({ t: 0, frame: 0, data: { ...p.defaults }, grid: p.grid, pure: true }), p.grid)
      if (est <= WORKER_ENTER_DOTS) bad.push(`mosaic/${id}: est ${est} <= ${WORKER_ENTER_DOTS}`)
    }
    assert('static entrance: dense cards start the worker and race a preview on cold boot; /components/ stays off the worker (#794)',
      ok && mainOk && settles && bootRace && wired && !bad.length && PREVIEW_MAX_DOTS > 0 && PREVIEW_MAX_MS > 0,
      bad.join('; ') || `rule=${ok} main=${mainOk} settles=${settles} bootRace=${bootRace} wired=${wired}`)
  }

  // 2) Worker static reveal cache: samples once per entrance, matches uncached dot-for-dot (plain and squares), evicts on p=1
  {
    const codex = mosaicBoard.find(p => p.id === 'codex-usage')!
    const thermal = mosaicBoard.find(p => p.id === 'thermal-monitor')!
    const miniGame = mosaicBoard.find(p => p.id === 'mini-game')!
    const sqStack = squaresBoard.find(p => p.id === 'sq-stack')!
    const sqStatic = { ...sqStack, id: 'sq-stack-static', animated: false }
    const cinemaSignal = cinemaBoard[0]!
    registerPresets([codex, thermal, sqStatic, miniGame, cinemaSignal, gpuStarfield])

    const cache: StaticRevealCache = new Map()
    const bad: string[] = []
    for (const [card, p] of [[1, codex], [2, thermal], [3, sqStatic]] as const) {
      const data = { ...p.defaults }
      const r0 = handleSample({ kind: 'sample', card, seq: 1, preset: p.id, t: 0, frame: 0, data, grid: p.grid, style: p.style, theme: dot480, reveal: { p: 0, mask: 'bayer', edge: .06 } }, undefined, cache)
      if (r0.kind !== 'frame' || r0.n !== 0 || cache.has(card)) bad.push(`${p.id}: p=0 cached`)
      const r1 = handleSample({ kind: 'sample', card, seq: 2, preset: p.id, t: 0, frame: 0, data, grid: p.grid, style: p.style, theme: dot480, reveal: { p: .25, mask: 'bayer', edge: .06 } }, undefined, cache)
      const entry = cache.get(card)
      if (!entry) { bad.push(`${p.id}: not cached after p=0.25`); continue }
      const r2 = handleSample({ kind: 'sample', card, seq: 3, preset: p.id, t: 0, frame: 0, data, grid: p.grid, style: p.style, theme: dot480, reveal: { p: .6, mask: 'bayer', edge: .06 } }, undefined, cache)
      if (cache.get(card) !== entry) bad.push(`${p.id}: re-sampled on p=0.6`)
      const u2 = handleSample({ kind: 'sample', card: card + 100, seq: 3, preset: p.id, t: 0, frame: 0, data, grid: p.grid, style: p.style, theme: dot480, reveal: { p: .6, mask: 'bayer', edge: .06 } })
      if (r1.kind !== 'frame' || r2.kind !== 'frame' || u2.kind !== 'frame' || !sameDots(replyDots(r2), replyDots(u2))) bad.push(`${p.id}: p=0.6 mismatch`)
      // theme change mid-entrance refreshes the cached buffer
      const rTheme = handleSample({ kind: 'sample', card, seq: 4, preset: p.id, t: 0, frame: 0, data, grid: p.grid, style: p.style, theme: deerflowMosaic, reveal: { p: .7, mask: 'bayer', edge: .06 } }, undefined, cache)
      const uTheme = handleSample({ kind: 'sample', card: card + 100, seq: 4, preset: p.id, t: 0, frame: 0, data, grid: p.grid, style: p.style, theme: deerflowMosaic, reveal: { p: .7, mask: 'bayer', edge: .06 } })
      if (cache.get(card) === entry || rTheme.kind !== 'frame' || uTheme.kind !== 'frame' || !sameDots(replyDots(rTheme), replyDots(uTheme))) bad.push(`${p.id}: theme refresh failed`)
      // p=1 returns full frame matching sampleLayersInto and evicts cache entry
      const rEnd = handleSample({ kind: 'sample', card, seq: 5, preset: p.id, t: 0, frame: 0, data, grid: p.grid, style: p.style, theme: deerflowMosaic, reveal: { p: 1, mask: 'bayer', edge: .06 } }, undefined, cache)
      const ref = toDots(sampleLayersInto(withChrome(p)({ t: 0, frame: 0, data, grid: p.grid }), p.grid, p.style, deerflowMosaic))
      if (rEnd.kind !== 'frame' || !sameDots(replyDots(rEnd), ref) || cache.has(card)) bad.push(`${p.id}: p=1 mismatch or not evicted`)
    }
    // animated card is never cached in staticCache
    handleSample({ kind: 'sample', card: 50, seq: 1, preset: miniGame.id, t: .2, frame: 2, data: { ...miniGame.defaults }, grid: miniGame.grid, style: miniGame.style, theme: dot480, reveal: { p: .5, mask: 'bayer', edge: .06 } }, undefined, cache)
    const animSkipped = !cache.has(50)
    assert('static entrance: worker reveal cache samples once per static card, matches uncached dot-for-dot, refreshes on theme change, evicts on p=1 (#794)',
      !bad.length && animSkipped, bad.join('; ') || 'codex-usage, thermal-monitor, sq-stack (ext); animated skipped')
  }

  // 3) Static first draws defer out of React render, heavy ones band in row slices, no gpuLayers in render
  {
    const ruleOk = deferStaticSample({ enabled: true, cached: false, cells: 144 * 144 })
      && !deferStaticSample({ enabled: false, cached: false, cells: 144 * 144 })
      && !deferStaticSample({ enabled: true, cached: true, cells: 144 * 144 })
      && !deferStaticSample({ enabled: true, cached: false, cells: SYNC_CELLS })
      && !deferStaticSample({ enabled: true, cached: false, cells: 40 * 10 })
    const canvasSrc = readFileSync(new URL('../../src/components/DotCanvas.tsx', import.meta.url), 'utf8')
    const hookSrc = readFileSync(new URL('../../src/hooks/useDotField.ts', import.meta.url), 'utf8')
    const noRenderGpu = !/\bgpuLayers\(/.test(canvasSrc)
    const defers = /deferStaticSample\(/.test(hookSrc) && /estimateDots\(all, g\)/.test(hookSrc) && /onDense && est > WORKER_ENTER_DOTS/.test(hookSrc) && /sampleLayersSteps\(all, g, ls, theme, buf\)/.test(hookSrc)
    const layoutGuard = /layoutRanRef\.current === reqKey/.test(hookSrc) && /!directNow && est > BAND_STATIC_DOTS/.test(hookSrc)
    // dashboards' top static cards exceed BAND_STATIC_DOTS and band to exact sampleLayersInto parity
    const bad: string[] = []
    for (const id of ['thermal-monitor', 'ev-charge', 'codex-usage', 'fitness-rings']) {
      const p = mosaicBoard.find(x => x.id === id)!
      const all = withChrome(p)({ t: 0, frame: 0, data: { ...p.defaults }, grid: p.grid, pure: true })
      const est = estimateDots(all, p.grid)
      if (est <= BAND_STATIC_DOTS) bad.push(`${id}: est ${est} <= ${BAND_STATIC_DOTS}`)
      const buf = createDotBuffer(p.grid.cols * p.grid.rows), step = sampleLayersSteps(all, p.grid, p.style, dot480, buf)
      while (step(4));
      const one = sampleLayersInto(all, p.grid, p.style, dot480)
      if (!sameDots(toDots(buf), toDots(one))) bad.push(`${id}: banded mismatch`)
    }
    assert('static entrance: static first draws defer out of render, band heavy cards in slices, and skip gpuLayers in render (#794)',
      ruleOk && noRenderGpu && defers && layoutGuard && !bad.length, bad.join('; ') || `rule=${ruleOk} noRenderGpu=${noRenderGpu} defers=${defers} layoutGuard=${layoutGuard}`)
  }

  // 4) Live entering card skips main-thread layers() on p === 0; worker reports gpu tag
  {
    const liveSrc = readFileSync(new URL('../../src/components/useLiveFrames.ts', import.meta.url), 'utf8')
    const skipP0 = /if \(sync && p === 0 && !useGL && remote && !remote\.failed && !liveLocal\(\)\)/.test(liveSrc)
      && liveSrc.indexOf('if (sync && p === 0') < liveSrc.indexOf('const all = layers({ t, frame, data: d')
    const gpuReply = handleSample({ kind: 'sample', card: 60, seq: 1, preset: gpuStarfield.id, t: 0, frame: 0, data: { ...gpuStarfield.defaults }, grid: gpuStarfield.grid, style: gpuStarfield.style, theme: dot480 })
    const cpuReply = handleSample({ kind: 'sample', card: 61, seq: 1, preset: cinemaBoard[0]!.id, t: 0, frame: 0, data: { ...cinemaBoard[0]!.defaults }, grid: cinemaBoard[0]!.grid, style: cinemaBoard[0]!.style, theme: dot480 })
    const gpuTagOk = gpuReply.kind === 'frame' && gpuReply.gpu === true && cpuReply.kind === 'frame' && !cpuReply.gpu
    assert('static entrance: live entering frame 0 skips main-thread layers() and worker reports GPU passes (#794)',
      skipP0 && gpuTagOk, `skipP0=${skipP0} gpuTagOk=${gpuTagOk}`)
  }
}

if (/verify[\\/]static-entrance\.ts$/.test(process.argv[1] ?? '')) {
  const { assert, done } = checker('static entrance')
  await staticEntranceChecks(assert)
  done('static entrance checks passed')
}

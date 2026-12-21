/**
 * Live camera frames in the sampling worker (#794), headless Chrome over CDP with Chrome's fake camera
 * (`--use-fake-device-for-media-stream` and `--use-fake-ui-for-media-stream`).
 *
 *   npx tsx scripts/camera-worker-browser.ts [$BASE] [--windows 3] [--rates 1,4]
 *   npx tsx scripts/camera-worker-browser.ts --ab <baseUrl> <headUrl> [--windows 3] [--rates 1,4]
 *
 * Checks and reports:
 *  1. Fake-camera live benchmark on `/widget/mirror-camera/` and `/widget/mirror-shadow/` (1x and 4x CPU):
 *     worker path vs main-thread path (or base vs head in `--ab` mode), interleaved on the same runner.
 *     Reports main-thread rAF ms/frame, main-thread TaskDuration ms/frame, painted card fps and transferred frames.
 *  2. Fallback checks on Chrome's fake camera:
 *     - Tier 2 (no VideoFrame): transfers `ImageBitmap` to the worker and paints live frames;
 *     - Tier 3 (no VideoFrame or createImageBitmap): stays on the main thread with zero worker camera traffic
 *       and paints live frames.
 *  3. Still-frame pixel parity (`__dotTestCamera`, 320x240 asymmetric still): compares canvas pixels across
 *     Tier 1 (`VideoFrame`), Tier 2 (`ImageBitmap`) and main thread for `mirror-camera` and `mirror-shadow`.
 */
import { appendFileSync, mkdirSync, writeFileSync } from 'node:fs'
import { findChrome, launch, serveDist, sleep, type Page } from './lib/cdp'
import { checker } from './lib/check'

if (!findChrome()) { console.log('camera-worker-browser: no Chrome found: skipped'); process.exit(0) }

// Add Chrome's fake camera switches before launch() reads CHROME_FLAGS
const FAKE_CAM = ['--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream', '--autoplay-policy=no-user-gesture-required']
const curFlags = (process.env.CHROME_FLAGS ?? '').split(/\s+/).filter(Boolean)
process.env.CHROME_FLAGS = [...new Set([...curFlags, ...FAKE_CAM])].join(' ')

const argv = process.argv.slice(2)
const opt = (name: string, def: string) => { const i = argv.indexOf(`--${name}`); return i >= 0 ? argv[i + 1] : def }
const abAt = argv.indexOf('--ab')
const AB = abAt >= 0 ? [argv[abAt + 1], argv[abAt + 2]] : null
const URL_ARG = argv.find(a => /^https?:/.test(a))?.replace(/\/?$/, '/')
const WINDOWS = Math.max(1, Number(opt('windows', '3')) || 3)
const RATES = opt('rates', '1,4').split(',').map(Number).filter(r => Number.isFinite(r) && r >= 1)
if (!RATES.length) throw new Error('camera-worker-browser: --rates must list at least one CPU rate >= 1')
const WIN_MS = 2000

const DISABLE_VF = `Object.defineProperty(window, 'VideoFrame', { value: undefined, configurable: true, writable: true });`
const DISABLE_BOTH = `${DISABLE_VF} Object.defineProperty(window, 'createImageBitmap', { value: undefined, configurable: true, writable: true });`

/** In-page instrumentation: rAF timing, distinct card canvas paints, and worker camera frame transfers. */
const INSTRUMENT = `(() => {
  const cw = globalThis.__cw = { on: false, frames: [], raf: [], paints: 0, camReqs: 0, vf: 0, bmp: 0, replies: 0, camCards: new Set() }
  cw.reset = () => { cw.frames = []; cw.raf = []; cw.paints = 0; cw.camReqs = 0; cw.vf = 0; cw.bmp = 0; cw.replies = 0 }
  const raf = window.requestAnimationFrame.bind(window)
  const tick = ts => { if (cw.on) cw.frames.push(ts); raf(tick) }
  raf(tick)
  window.requestAnimationFrame = cb => raf(ts => {
    if (!cw.on) return cb(ts)
    const a = performance.now()
    try { return cb(ts) } finally { cw.raf.push(performance.now() - a) }
  })
  // Count at most one paint per synchronous turn on the card stage canvas (whether drawImage or multiple fills)
  let painted = false
  const mark = canvas => {
    if (!cw.on || painted || !canvas || !canvas.closest || !canvas.closest('.wp-stage')) return
    painted = true; cw.paints++
    queueMicrotask(() => { painted = false })
  }
  const proto = CanvasRenderingContext2D.prototype
  for (const name of ['drawImage', 'fill']) {
    const orig = proto[name]
    proto[name] = function () { mark(this.canvas); return orig.apply(this, arguments) }
  }
  if (typeof Worker === 'undefined') return
  const post = Worker.prototype.postMessage, add = Worker.prototype.addEventListener
  Worker.prototype.postMessage = function (m, t) {
    if (m && m.kind === 'sample' && m.camera) {
      cw.camCards.add(m.card)
      if (cw.on) {
        cw.camReqs++
        const list = Array.isArray(t) ? t : (t && Array.isArray(t.transfer) ? t.transfer : [])
        for (const x of list) {
          if (typeof VideoFrame === 'function' && x instanceof VideoFrame) cw.vf++
          else if (typeof ImageBitmap === 'function' && x instanceof ImageBitmap) cw.bmp++
        }
      }
    }
    return post.call(this, m, t)
  }
  Worker.prototype.addEventListener = function (type, fn, o) {
    if (type !== 'message' || typeof fn !== 'function') return add.call(this, type, fn, o)
    return add.call(this, type, function (e) {
      if (cw.on && e.data && e.data.kind === 'frame' && cw.camCards.has(e.data.card)) cw.replies++
      return fn.call(this, e)
    }, o)
  }
})()`

/** Deterministic 320x240 synthetic camera stream for pixel parity (4:3 cover-crop aligned to 5 px; L-shape checks mirror). */
const stillCamScript = (kind: 'camera' | 'shadow') => `
window.__dotTestCamera = async () => {
  const W = 320, H = 240, c = document.createElement('canvas'); c.width = W; c.height = H
  const g = c.getContext('2d')
  let n = 0
  const draw = () => {
    if (${JSON.stringify(kind)} === 'camera') {
      g.fillStyle = '#000'; g.fillRect(0, 0, W, H)
      g.fillStyle = '#fff'
      g.fillRect(70, 30, 45, 165)
      g.fillRect(70, 155, 115, 40)
      g.fillRect(190, 50, 55, 55)
      g.fillStyle = '#000'; g.fillRect(80, 165, 25, 15)
    } else {
      g.fillStyle = '#606060'; g.fillRect(0, 0, W, H)
      // Hold background for 45 ticks (~1.5 s) so both 20 fps main-thread and 30 fps worker clear the 15-frame settle
      if (n >= 45) {
        g.fillStyle = '#f2f2f2'
        g.fillRect(70, 40, 45, 150)
        g.fillRect(70, 145, 115, 45)
      }
    }
    n++
    if (n < 220) setTimeout(draw, 33)
  }
  draw()
  return c.captureStream(30)
}
`

interface Sample { rafMs: number; taskMs: number; fps: number; camReqs: number; vf: number; bmp: number; replies: number; errors: string[] }
const med = (xs: number[]) => { if (!xs.length) return 0; const s = [...xs].sort((a, b) => a - b); return s[s.length >> 1] }
const r2 = (n: number) => Math.round(n * 100) / 100
const taskSecs = async (p: Page) => ((await p.cdp('Performance.getMetrics')).result.metrics as { name: string; value: number }[]).find(m => m.name === 'TaskDuration')?.value ?? 0

async function openCard(url: string, id: string, opts: { worker: boolean; rate?: number; init?: string }) {
  const p = await launch(1280, 800, { flags: { worker: opts.worker }, mouse: true })
  await p.cdp('Performance.enable')
  await p.cdp('Page.addScriptToEvaluateOnNewDocument', { source: INSTRUMENT })
  if (opts.init) await p.cdp('Page.addScriptToEvaluateOnNewDocument', { source: opts.init })
  if (opts.rate && opts.rate > 1) await p.cdp('Emulation.setCPUThrottlingRate', { rate: opts.rate })
  await p.cdp('Page.navigate', { url: `${url}widget/${id}/` })
  const ready = await p.waitFor(`(() => { const c = document.querySelector('.wp-stage canvas'); return !!c && c.width > 0 && document.readyState === 'complete' })()`, 25_000)
  if (!ready) throw new Error(`${id}: card canvas did not load`)
  await sleep(800)
  const rect = await p.js<{ x: number; y: number }>(`(() => { const r = document.querySelector('.wp-stage canvas').getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 } })()`)
  // Click and leave cursor over the card (verifies hover/focus stays in the worker while live)
  await p.mouse('mouseMoved', rect.x, rect.y, 0)
  await p.mouse('mousePressed', rect.x, rect.y, 1)
  await p.mouse('mouseReleased', rect.x, rect.y, 0)
  const switched = await p.waitFor(`document.querySelector('.wp-stage [role="switch"]')?.getAttribute('aria-checked') === 'true'`, 10_000)
  if (!switched) throw new Error(`${id}: camera switch did not turn on`)
  await sleep(1000)
  return p
}

async function measureWindow(p: Page, ms = WIN_MS): Promise<Sample> {
  await p.js(`(__cw.reset(), __cw.on = true, 1)`)
  const t0 = await taskSecs(p)
  await sleep(ms)
  await p.js(`(__cw.on = false, 1)`)
  const t1 = await taskSecs(p)
  const d = await p.js<{ frames: number[]; raf: number[]; paints: number; camReqs: number; vf: number; bmp: number; replies: number }>(`({ frames: __cw.frames, raf: __cw.raf, paints: __cw.paints, camReqs: __cw.camReqs, vf: __cw.vf, bmp: __cw.bmp, replies: __cw.replies })`)
  const span = d.frames.length > 1 ? (d.frames[d.frames.length - 1] - d.frames[0]) / 1000 : ms / 1000
  return {
    rafMs: r2(med(d.raf)),
    taskMs: r2(((t1 - t0) * 1000) / Math.max(1, d.frames.length - 1)),
    fps: r2(d.paints / Math.max(.1, span)),
    camReqs: d.camReqs, vf: d.vf, bmp: d.bmp, replies: d.replies,
    errors: [...p.logs],
  }
}

async function capturePixels(url: string, id: 'mirror-camera' | 'mirror-shadow', opts: { worker: boolean; init?: string }): Promise<{ w: number; h: number; rgba: number[] }> {
  const kind = id === 'mirror-camera' ? 'camera' : 'shadow'
  const init = `${stillCamScript(kind)}\n${opts.init ?? ''}`
  const p = await openCard(url, id, { worker: opts.worker, init })
  try {
    await sleep(kind === 'shadow' ? 1900 : 700)
    return await p.js<{ w: number; h: number; rgba: number[] }>(`(() => {
      const c = document.querySelector('.wp-stage canvas'), g = c.getContext('2d')
      const img = g.getImageData(0, 0, c.width, c.height)
      return { w: c.width, h: c.height, rgba: Array.from(img.data) }
    })()`)
  } finally { await p.close() }
}

function diffPixels(a: { w: number; h: number; rgba: number[] }, b: { w: number; h: number; rgba: number[] }): { diff: number; total: number; maxDelta: number } {
  const total = a.w * a.h
  if (a.w !== b.w || a.h !== b.h || a.rgba.length !== b.rgba.length) return { diff: total, total, maxDelta: 255 }
  let diff = 0, maxDelta = 0
  for (let i = 0; i < a.rgba.length; i += 4) {
    const d = Math.max(Math.abs(a.rgba[i] - b.rgba[i]), Math.abs(a.rgba[i + 1] - b.rgba[i + 1]), Math.abs(a.rgba[i + 2] - b.rgba[i + 2]), Math.abs(a.rgba[i + 3] - b.rgba[i + 3]))
    if (d > maxDelta) maxDelta = d
    if (d > 0) diff++
  }
  return { diff, total, maxDelta }
}

const { assert, done } = checker('camera worker browser')
const servers: { url: string; stop: () => void }[] = []
try {
  let baseUrl = URL_ARG ?? ''
  if (!AB && !baseUrl) { const s = await serveDist(0); servers.push(s); baseUrl = s.url }
  const modeSides = AB
    ? [{ label: 'base', url: AB[0].replace(/\/?$/, '/'), worker: true }, { label: 'head', url: AB[1].replace(/\/?$/, '/'), worker: true }]
    : [{ label: 'main', url: baseUrl, worker: false }, { label: 'worker', url: baseUrl, worker: true }]

  // 1) Fake-camera live benchmark: mirror-camera and mirror-shadow, interleaved
  const CARDS = ['mirror-camera', 'mirror-shadow'] as const
  const results: Record<string, Sample[]> = {}
  for (const [ci, card] of CARDS.entries()) for (const rate of RATES) {
    const pair = ci % 2 ? [...modeSides].reverse() : modeSides
    for (const s of pair) {
      const p = await openCard(s.url, card, { worker: s.worker, rate })
      try {
        for (let w = 0; w < WINDOWS; w++) {
          const sample = await measureWindow(p)
          const key = `${card}|${rate}|${s.label}`
          ;(results[key] ??= []).push(sample)
        }
      } finally { await p.close() }
    }
  }

  const lines = [
    '| card | CPU | mode | rAF ms/frame | task ms/frame | card fps | VideoFrame transfers | worker replies |',
    '| --- | --- | --- | --- | --- | --- | --- | --- |',
  ]
  for (const card of CARDS) for (const rate of RATES) for (const s of modeSides) {
    const xs = results[`${card}|${rate}|${s.label}`] ?? []
    lines.push(`| ${card} | ${rate}x | ${s.label} | ${med(xs.map(x => x.rafMs)).toFixed(2)} | ${med(xs.map(x => x.taskMs)).toFixed(2)} | ${med(xs.map(x => x.fps)).toFixed(1)} | ${Math.round(med(xs.map(x => x.vf)))} | ${Math.round(med(xs.map(x => x.replies)))} |`)
  }
  console.log(`\n${lines.join('\n')}\n`)

  for (const card of CARDS) for (const rate of RATES) {
    const wk = results[`${card}|${rate}|${modeSides[1].label}`] ?? []
    const mn = results[`${card}|${rate}|${modeSides[0].label}`] ?? []
    const errs = [...wk, ...mn].flatMap(x => x.errors)
    assert(`camera-worker: ${card} at ${rate}x CPU runs live on Chrome fake camera in the worker with VideoFrame transfers and no errors`,
      wk.length > 0 && med(wk.map(x => x.vf)) > 0 && med(wk.map(x => x.replies)) > 0 && med(wk.map(x => x.fps)) >= 5 && !errs.length,
      `vf=${Math.round(med(wk.map(x => x.vf)))}, replies=${Math.round(med(wk.map(x => x.replies)))}, fps=${med(wk.map(x => x.fps)).toFixed(1)}, errors=${errs.length}`)
  }

  // 2) Fallback checks on Chrome's fake camera
  const headUrl = modeSides[1].url
  const pBmp = await openCard(headUrl, 'mirror-camera', { worker: true, init: DISABLE_VF })
  let bmpSample: Sample
  try { bmpSample = await measureWindow(pBmp, 1800) } finally { await pBmp.close() }
  assert('camera-worker: Tier 2 fallback (no VideoFrame) transfers ImageBitmap to the worker and paints live frames',
    bmpSample.bmp > 0 && bmpSample.vf === 0 && bmpSample.replies > 0 && bmpSample.fps >= 5 && !bmpSample.errors.length,
    `bmp=${bmpSample.bmp}, vf=${bmpSample.vf}, replies=${bmpSample.replies}, fps=${bmpSample.fps}, errors=${bmpSample.errors.length}`)

  for (const card of CARDS) {
    const pFb = await openCard(headUrl, card, { worker: true, init: DISABLE_BOTH })
    let fbSample: Sample
    try { fbSample = await measureWindow(pFb, 1800) } finally { await pFb.close() }
    assert(`camera-worker: Tier 3 fallback (no VideoFrame or createImageBitmap) keeps ${card} live on the main thread with zero worker camera traffic`,
      fbSample.camReqs === 0 && fbSample.fps >= 5 && !fbSample.errors.length,
      `camReqs=${fbSample.camReqs}, fps=${fbSample.fps}, errors=${fbSample.errors.length}`)
  }

  // 3) Still-frame pixel parity: VideoFrame worker, ImageBitmap worker, and main-thread path
  const shdMain = await capturePixels(headUrl, 'mirror-shadow', { worker: false })
  const shdVf = await capturePixels(headUrl, 'mirror-shadow', { worker: true })
  const shdBmp = await capturePixels(headUrl, 'mirror-shadow', { worker: true, init: DISABLE_VF })
  const shdDiffVf = diffPixels(shdMain, shdVf), shdDiffBmp = diffPixels(shdMain, shdBmp)
  assert('camera-worker: mirror-shadow still frame matches main-thread pixels identically (VideoFrame and ImageBitmap)',
    shdDiffVf.diff === 0 && shdDiffBmp.diff === 0 && shdMain.rgba.some(v => v > 0),
    `VideoFrame diff ${shdDiffVf.diff}/${shdDiffVf.total} (max ${shdDiffVf.maxDelta}), ImageBitmap diff ${shdDiffBmp.diff}/${shdDiffBmp.total} (max ${shdDiffBmp.maxDelta})`)

  const camMain = await capturePixels(headUrl, 'mirror-camera', { worker: false })
  const camVf = await capturePixels(headUrl, 'mirror-camera', { worker: true })
  const camBmp = await capturePixels(headUrl, 'mirror-camera', { worker: true, init: DISABLE_VF })
  const camDiffVf = diffPixels(camMain, camVf), camDiffBmp = diffPixels(camMain, camBmp)
  const shareVf = camDiffVf.diff / Math.max(1, camDiffVf.total), shareBmp = camDiffBmp.diff / Math.max(1, camDiffBmp.total)
  assert('camera-worker: mirror-camera still frame matches main-thread pixels (VideoFrame and ImageBitmap)',
    shareVf <= 0.005 && shareBmp <= 0.005 && camMain.rgba.some(v => v > 0),
    `VideoFrame diff ${camDiffVf.diff}/${camDiffVf.total} (${(shareVf * 100).toFixed(3)}%), ImageBitmap diff ${camDiffBmp.diff}/${camDiffBmp.total} (${(shareBmp * 100).toFixed(3)}%)`)

  mkdirSync('.snapshots/camera-worker', { recursive: true })
  writeFileSync('.snapshots/camera-worker/report.json', JSON.stringify({ windows: WINDOWS, rates: RATES, results, bmpSample, shdDiffVf, shdDiffBmp, camDiffVf, camDiffBmp }, null, 1))
  if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, `\n### Live camera worker (#794)\n\n${lines.join('\n')}\n`)
} finally {
  for (const s of servers) s.stop()
}
done('camera-worker browser probe passed')

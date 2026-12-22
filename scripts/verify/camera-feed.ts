/**
 * Camera cards' live frames (#794).
 *  - Camera off (#845, #794): a camera card's layers function stays the same from mount until its camera goes live (or mic
 *    turns on); mirror-shadow and mirror-camera run in the worker (repeated idle frames skip rasterization as `same`).
 *  - Camera live (lane 4): mirror-camera and mirror-shadow transfer `VideoFrame` (sync, zero pixel copy) or
 *    `ImageBitmap` (async fallback) to the sampling worker, which runs the same auto-exposure luma, silhouette and
 *    halftone stream off the main thread, dropping frames instead of queueing when busy, and falling back to the main
 *    thread when the browser or worker lacks what is needed. Hand Pond (`mirror-pond`) stays on the main thread.
 *
 *   tsx scripts/verify/camera-feed.ts
 */
import { readFileSync } from 'node:fs'
import type { Assert } from '../lib/check'
import type { DotBuffer } from '../../src/engine/buffer/dotBuffer'
import type { DotStyle } from '../../src/engine/types'
import type { SampleReply } from '../../src/workers/protocol'
import type { CameraRead } from '../../src/media/cameraCore'

const plainKey = (b: DotBuffer) => { const parts = [`${b.n}`]; for (let i = 0; i < b.n; i++) parts.push(`${b.x[i]},${b.y[i]},${b.r[i]},${b.opacity[i]},${b.palette[b.tone[i]]}`); return parts.join(';') }
function replyKey(reply: SampleReply): string {
  if (reply.kind !== 'frame') return reply.kind
  const c = reply.capacity, b = reply.bytes, x = new Float32Array(b, 0, c), y = new Float32Array(b, 4 * c, c), r = new Float32Array(b, 8 * c, c), o = new Float32Array(b, 12 * c, c), t = new Uint8Array(b, 16 * c, c)
  const parts = [`${reply.n}`]
  for (let i = 0; i < reply.n; i++) parts.push(`${x[i]},${y[i]},${r[i]},${o[i]},${reply.palette[t[i]]}`)
  return parts.join(';')
}
const postedStyle = ({ shape, sizeMin, sizeMax, cornerRoundness, opacityMode, jitter, quantizeSteps, gap }: DotStyle): DotStyle => ({ shape, sizeMin, sizeMax, cornerRoundness, opacityMode, jitter, quantizeSteps, gap })

/** Deterministic 144×144 RGBA camera frame: gentle room gradient, plus an asymmetric bright subject from frame 16 on. */
function fakeRgba(w: number, h: number, f: number): Uint8ClampedArray {
  const px = new Uint8ClampedArray(w * h * 4)
  const fg = f >= 16, sx = 54 + (f - 16) * 5, sy = 76
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const i = (y * w + x) * 4
    let v = Math.round(40 + 70 * (x / w) + 40 * (y / h) + ((x * 13 + y * 7 + f) & 7))
    if (fg && Math.hypot(x - sx, y - sy) < 28) v = 230
    px[i] = v; px[i + 1] = Math.min(255, v + 5); px[i + 2] = Math.max(0, v - 8); px[i + 3] = 255
  }
  return px
}

export async function cameraFeedChecks(assert: Assert) {
  const { cardLayers, usedFeed, workerCameraFeeds } = await import('../../src/components/cardFeed')
  const { mirrorBoard, mirrorCamera, mirrorShadow, mirrorPortrait } = await import('../../src/widgets/boards/mirror')
  const { mirrorPond } = await import('../../src/widgets/boards/mirror-pond')
  const { withChrome } = await import('../../src/widgets/chrome')
  const { registerPresets, workerIds } = await import('../../src/widgets/registry')
  const { handleSample } = await import('../../src/workers/protocol')
  const { cameraMedia, dropCameraSession } = await import('../../src/workers/cameraFrames')
  const { createLumaExtractor } = await import('../../src/media/luma')
  const { createSilhouette } = await import('../../src/vision/silhouette')
  const { sampleLayersInto } = await import('../../src/engine/sampler/gridSampler')
  const { createDotBuffer } = await import('../../src/engine/buffer/dotBuffer')
  const { forgetFrames } = await import('../../src/engine/sampler/repeat')
  const { dot480 } = await import('../../src/engine/theme/tokens')
  registerPresets(mirrorBoard)

  // 1) the feed is in use only while the camera is live or the mic is on
  const readA: CameraRead = () => undefined, readB: CameraRead = () => undefined
  const feedRule = [
    usedFeed(null, false) === undefined,
    usedFeed({ status: 'idle', read: readA }, false) === undefined,
    usedFeed({ status: 'starting', read: readA }, false) === undefined,
    usedFeed({ status: 'denied', read: readA }, false) === undefined,
    usedFeed({ status: 'live', read: readA }, false) === readA,
    usedFeed({ status: 'idle', read: readA }, true) === readA,
    usedFeed({ status: 'live', read: undefined }, false) === undefined,
  ]
  assert('camera feed: a card reads its feed only while the camera is live or the mic is on (#794)', feedRule.every(Boolean), feedRule.map(Number).join(''))

  // 2) the media hooks' reports before live (none yet, the lazy chunk's, the capture code's) keep one layers function
  const cards = [mirrorCamera, mirrorShadow, mirrorPond]
  const reports = [null, { status: 'idle' as const, read: readA }, { status: 'idle' as const, read: readB }, { status: 'starting' as const, read: readB }]
  const swaps = cards.filter(p => new Set(reports.map(m => cardLayers(p, usedFeed(m, false)))).size !== 1 || cardLayers(p, undefined) !== withChrome(p)).map(p => p.id)
  assert('camera feed: a camera card keeps its plain layers function from mount until its camera is live, so the media hooks arriving never redraw it (#794)', !swaps.length, swaps.join(', ') || cards.map(p => p.id).join(', '))

  const cam = mirrorPortrait(1, .05), live: CameraRead = () => ({ camera: cam })
  const fedOnce = cardLayers(mirrorCamera, live), fedAgain = cardLayers(mirrorCamera, live)
  const words = (ls: { field: { text?: string } }[]) => ls.map(l => l.field.text).filter(Boolean).join(' ')
  const liveWords = words(fedOnce({ t: 1, frame: 30, data: { ...mirrorCamera.defaults, cam: 1, camState: 2 }, grid: mirrorCamera.grid }))
  const plainWords = words(withChrome(mirrorCamera)({ t: 1, frame: 30, data: { ...mirrorCamera.defaults }, grid: mirrorCamera.grid }))
  const fedOk = fedOnce === fedAgain && fedOnce !== withChrome(mirrorCamera) && liveWords.includes('REC') && !plainWords.includes('REC')
  assert('camera feed: a live feed gets one layers function per feed, and its frames reach ctx.media (#794)', fedOk, `live "${liveWords}", camera off "${plainWords}"`)

  // 3) camera-off worker rule: mirror-shadow and mirror-camera's plain layers (a fed function is never in workerIds; mirror-pond stays main-thread)
  const inWorker = (f: object) => workerIds.has(f)
  const workerOk = workerIds.get(withChrome(mirrorShadow)) === mirrorShadow.id && workerIds.get(withChrome(mirrorCamera)) === mirrorCamera.id
    && !inWorker(cardLayers(mirrorShadow, live)) && !inWorker(fedOnce) && !inWorker(withChrome(mirrorPond))
  assert('camera feed: the worker draws mirror-shadow and mirror-camera with their camera off, never a fed card in workerIds, and not mirror-pond (#794)', workerOk,
    `shadow ${inWorker(withChrome(mirrorShadow))}, camera ${inWorker(withChrome(mirrorCamera))}, pond ${inWorker(withChrome(mirrorPond))}, fed ${inWorker(fedOnce)}`)

  // 4) camera-off parity: worker mirror-shadow ≡ main thread
  const p = mirrorShadow, differ: string[] = []
  for (const [t, frame] of [[0, 0], [.7, 21], [1.3, 39], [2.7, 81], [4.4, 132]]) {
    const data = { ...p.defaults }
    forgetFrames()
    const main = plainKey(sampleLayersInto(withChrome(p)({ t, frame, data, grid: p.grid }), p.grid, p.style, dot480, createDotBuffer(p.grid.cols * p.grid.rows)))
    forgetFrames()
    const reply = handleSample({ kind: 'sample', card: 1, seq: 1, preset: p.id, t, frame, data, grid: p.grid, style: p.style, theme: dot480 })
    if (replyKey(reply) !== main) differ.push(`t ${t}`)
  }
  assert('camera feed: the worker draws mirror-shadow\'s camera-off frames as the main thread does (#794)', !differ.length, differ.join(', ') || '5 frames match')

  // 5) DotWidget picks the card's layers through cardLayers and usedFeed
  const src = readFileSync(new URL('../../src/components/DotWidget.tsx', import.meta.url), 'utf8')
  const wired = /const feed = usedFeed\(media, !!merged\.mic\)/.test(src) && /const layers = useMemo\(\(\) => preset && cardLayers\(preset, feed\), \[preset, feed\]\)/.test(src) && !/withMedia/.test(src)
  assert('camera feed: DotWidget picks a card\'s layers through cardLayers and usedFeed (#794)', wired, wired ? 'wired' : 'DotWidget no longer picks its layers through cardLayers(preset, usedFeed(...))')

  // 6) live camera worker opt-in: mirror-camera ('frame') and mirror-shadow ('live') with `take`, never mirror-pond or without `take`
  const takeFeed: CameraRead = Object.assign(() => ({ camera: cam }), { take: () => null })
  const camWorkerEntry = workerCameraFeeds.get(cardLayers(mirrorCamera, takeFeed))
  const shdWorkerEntry = workerCameraFeeds.get(cardLayers(mirrorShadow, takeFeed))
  const pondWorkerEntry = workerCameraFeeds.get(cardLayers(mirrorPond, takeFeed))
  const noTakeEntry = workerCameraFeeds.get(cardLayers(mirrorCamera, live))
  const offEntry = workerCameraFeeds.get(withChrome(mirrorCamera))
  const routeOk = camWorkerEntry?.preset === 'mirror-camera' && camWorkerEntry.mode === 'frame'
    && shdWorkerEntry?.preset === 'mirror-shadow' && shdWorkerEntry.mode === 'live'
    && !pondWorkerEntry && !noTakeEntry && !offEntry
  assert('camera feed: live worker routing opts in mirror-camera (frame) and mirror-shadow (live) when transfer is available, never mirror-pond or fallback feeds (#794)', routeOk,
    `camera=${camWorkerEntry?.mode ?? 'none'}, shadow=${shdWorkerEntry?.mode ?? 'none'}, pond=${pondWorkerEntry ? 'yes' : 'no'}, fallback=${noTakeEntry ? 'yes' : 'no'}`)

  // 7) live camera parity: worker cameraMedia + handleSample ≡ main-thread luma + visionOf + sampleLayersInto
  const grid = mirrorCamera.grid, box: [number, number, number, number] = [0, 0, grid.cols - 1, grid.rows - 1]
  const mainLuma = createLumaExtractor(grid, box, true)
  const mainSil = createSilhouette(grid.cols * grid.rows)
  let mainFrame = 0, silFed = -1, silFirst = 0
  const mainSilRaster = { grid, space: 'card' as const, data: mainSil.fg, bounds: mainLuma.raster.bounds }
  const mainMedia = {
    camera: mainLuma.raster,
    get silhouette() {
      if (silFed !== mainFrame) {
        if (silFed < 0 || mainFrame < silFed) silFirst = mainFrame
        if (mainFrame - silFirst < 15) mainSil.reset()
        silFed = mainFrame; mainSil.push(mainLuma.raster.data)
      }
      return mainSilRaster
    },
  }
  const SESSION = 9001
  dropCameraSession(SESSION)
  const camDiff: string[] = [], shdDiff: string[] = []
  for (let f = 0; f < 20; f++) {
    const rgba = fakeRgba(grid.cols, grid.rows, f), t = f / 30
    mainLuma.pushRgba(rgba); mainFrame++
    const wkMedia = cameraMedia({ session: SESSION, cols: grid.cols, rows: grid.rows, box, mirror: true }, rgba)
    const camData = { ...mirrorCamera.defaults, cam: 1, camState: 2 }
    const shdData = { ...mirrorShadow.defaults, cam: 1, camState: 2 }
    const ptr = f >= 18 ? { x: 40 + f, y: 60 } : undefined
    const pointers = ptr ? [{ id: 0, x: ptr.x, y: ptr.y, inside: true, down: false, tDown: 0, tUp: 0, vx: 0, vy: 0, pressure: 0 }] : undefined
    // mirror-camera (includes halftoneStream temporal state + sizeCurve restored in worker)
    forgetFrames()
    const mainCam = plainKey(sampleLayersInto(withChrome(mirrorCamera)({ t, frame: f, data: camData, grid, media: mainMedia }), grid, mirrorCamera.style, dot480, createDotBuffer(grid.cols * grid.rows)))
    forgetFrames()
    const wkCam = handleSample({ kind: 'sample', card: 1, seq: f + 1, preset: mirrorCamera.id, t, frame: f, data: camData, grid, style: postedStyle(mirrorCamera.style), theme: dot480 }, wkMedia)
    if (replyKey(wkCam) !== mainCam) camDiff.push(`f${f}`)
    // mirror-shadow (includes 15-frame auto-exposure settle + foreground silhouette + pointer parallax)
    forgetFrames()
    const mainShd = plainKey(sampleLayersInto(withChrome(mirrorShadow)({ t, frame: f, data: shdData, grid, media: mainMedia, pointers }), grid, mirrorShadow.style, dot480, createDotBuffer(grid.cols * grid.rows)))
    forgetFrames()
    const wkShd = handleSample({ kind: 'sample', card: 2, seq: f + 1, preset: mirrorShadow.id, t, frame: f, data: shdData, grid, style: postedStyle(mirrorShadow.style), theme: dot480, pointer: ptr }, wkMedia)
    if (replyKey(wkShd) !== mainShd) shdDiff.push(`f${f}`)
  }
  // keep: true reuses stored silhouette while parallax moves with t
  const keepMedia = cameraMedia({ session: SESSION, cols: grid.cols, rows: grid.rows, box, mirror: true, keep: true })
  const keepMain = plainKey(sampleLayersInto(withChrome(mirrorShadow)({ t: 2.5, frame: 75, data: { ...mirrorShadow.defaults, cam: 1, camState: 2 }, grid, media: mainMedia }), grid, mirrorShadow.style, dot480, createDotBuffer(grid.cols * grid.rows)))
  const keepWk = handleSample({ kind: 'sample', card: 2, seq: 99, preset: mirrorShadow.id, t: 2.5, frame: 75, data: { ...mirrorShadow.defaults, cam: 1, camState: 2 }, grid, style: postedStyle(mirrorShadow.style), theme: dot480 }, keepMedia)

  // 7b) DotWidget `size` override: sample grid (32x32 for size={{w:72,h:72}}) differs from capture grid (TILE 144x144)
  const smallGrid = { cols: 32, rows: 32, pitch: grid.pitch }
  const camSmallMain = plainKey(sampleLayersInto(withChrome(mirrorCamera)({ t: 2.5, frame: 75, data: { ...mirrorCamera.defaults, cam: 1, camState: 2 }, grid: smallGrid, media: mainMedia }), smallGrid, mirrorCamera.style, dot480, createDotBuffer(smallGrid.cols * smallGrid.rows)))
  const camSmallWk = handleSample({ kind: 'sample', card: 1, seq: 100, preset: mirrorCamera.id, t: 2.5, frame: 75, data: { ...mirrorCamera.defaults, cam: 1, camState: 2 }, grid: smallGrid, style: postedStyle(mirrorCamera.style), theme: dot480, wantText: true }, keepMedia)
  const shdSmallMain = plainKey(sampleLayersInto(withChrome(mirrorShadow)({ t: 2.5, frame: 75, data: { ...mirrorShadow.defaults, cam: 1, camState: 2 }, grid: smallGrid, media: mainMedia }), smallGrid, mirrorShadow.style, dot480, createDotBuffer(smallGrid.cols * smallGrid.rows)))
  const shdSmallWk = handleSample({ kind: 'sample', card: 2, seq: 101, preset: mirrorShadow.id, t: 2.5, frame: 75, data: { ...mirrorShadow.defaults, cam: 1, camState: 2 }, grid: smallGrid, style: postedStyle(mirrorShadow.style), theme: dot480, wantText: true }, keepMedia)
  const sizeOk = replyKey(camSmallWk) === camSmallMain && replyKey(shdSmallWk) === shdSmallMain
  assert('camera feed: a DotWidget size override samples onto the smaller grid while keeping the preset-sized capture raster in the worker (#794)',
    sizeOk, sizeOk ? '32x32 sample over 144x144 capture matches main thread' : 'size override mismatch')

  // 7c) first live camera frame in the worker reports its drawn text for DotWidget's accessible label (`onDraw`)
  const camText = camSmallWk.kind === 'frame' ? (camSmallWk.text ?? []).filter(Boolean).join(' ') : ''
  const shdText = shdSmallWk.kind === 'frame' ? (shdSmallWk.text ?? []).filter(Boolean).join(' ') : ''
  const noText = keepWk.kind === 'frame' && keepWk.text === undefined
  const liveFramesSrc = readFileSync(new URL('../../src/components/useLiveFrames.ts', import.meta.url), 'utf8')
  const onDrawWired = /if \(text\) \{ drewText = true; onDraw\?\.\(text\) \}/.test(liveFramesSrc) && /!drewText\), t\)/.test(liveFramesSrc)
  assert('camera feed: a live camera card\'s first worker frame returns drawn text for onDraw and skips it on later frames (#794)',
    camText.includes('MIRROR') && camText.includes('REC') && shdText.includes('LIVE') && noText && onDrawWired,
    `camera "${camText}", shadow "${shdText}", noText=${noText}, wired=${onDrawWired}`)

  dropCameraSession(SESSION)
  const afterDrop = cameraMedia({ session: SESSION, cols: grid.cols, rows: grid.rows, box, mirror: true, keep: true })
  dropCameraSession(SESSION)
  assert('camera feed: worker live camera matches main thread dot for dot over 20 frames (halftoneStream, silhouette settle, pointer parallax, keep and drop) (#794)',
    !camDiff.length && !shdDiff.length && replyKey(keepWk) === keepMain && afterDrop === undefined,
    camDiff.length || shdDiff.length ? `camera [${camDiff.join(',')}], shadow [${shdDiff.join(',')}]` : '20 frames + keep + drop match')

  // 8) drop-when-busy, transferable list, async createImageBitmap + dispose close, and fallback tiers
  await fallbackAndDropChecks(assert)
}

async function fallbackAndDropChecks(assert: Assert) {
  const { cardLayers } = await import('../../src/components/cardFeed')
  const { mirrorCamera } = await import('../../src/widgets/boards/mirror')
  const { createCamera } = await import('../../src/media/camera')
  const { dot480 } = await import('../../src/engine/theme/tokens')

  const g = globalThis as Record<string, unknown>
  const saved = {
    Worker: g.Worker, VideoFrame: g.VideoFrame, createImageBitmap: g.createImageBitmap,
    navigator: Object.getOwnPropertyDescriptor(globalThis, 'navigator'), document: g.document, hadDoc: 'document' in g,
  }
  try {
    // 8a) mock Worker: verify drop-when-busy, transfer list, async ImageBitmap close on dispose, and error → fallback
    const posted: { msg: unknown; transfer: unknown[] }[] = []
    let onMsg: ((e: { data: SampleReply }) => void) | null = null
    class MockWorker {
      addEventListener(type: string, fn: (e: { data: SampleReply }) => void) { if (type === 'message') onMsg = fn }
      postMessage(msg: unknown, transfer: unknown[] = []) { posted.push({ msg, transfer }) }
      terminate() {}
    }
    g.Worker = MockWorker
    const { remoteSampler } = await import(`../../src/workers/client.ts?cam-check=${Date.now()}`) as typeof import('../../src/workers/client')

    let takes = 0, closed = 0, gotText: (string | undefined)[] | undefined
    const makeHandle = () => ({ displayWidth: 160, displayHeight: 120, close() { closed++ } }) as unknown as VideoFrame
    const feed: CameraRead = Object.assign(() => undefined, {
      take: () => { takes++; return { session: 1, cols: 144, rows: 144, box: [0, 0, 143, 143] as [number, number, number, number], mirror: true, frame: makeHandle(), vw: 160, vh: 120 } },
    })
    const layers = cardLayers(mirrorCamera, feed)
    const remote = remoteSampler(layers, (_b, _t, _bmp, _seq, text) => { gotText = text })!
    const s1 = remote.request(0, 0, { cam: 1, camState: 2 }, mirrorCamera.grid, postedStyle(mirrorCamera.style), dot480, undefined, undefined, undefined, true)
    const s2 = remote.request(1 / 30, 1, { cam: 1, camState: 2 }, mirrorCamera.grid, postedStyle(mirrorCamera.style), dot480) // busy → dropped!
    const firstMsg = posted[0].msg as { card: number; wantText?: boolean }
    const busyDropOk = s1 > 0 && s2 === 0 && takes === 1 && posted.length === 1 && posted[0].transfer.length === 1 && firstMsg.wantText === true
    // reply with text delivers it to onFrame
    onMsg!({ data: { kind: 'frame', card: firstMsg.card, seq: s1, t: 0, n: 0, capacity: 1, bytes: new ArrayBuffer(32), palette: [], text: ['MIRROR', 'REC'] } })
    const textReplyOk = gotText?.join(' ') === 'MIRROR REC'
    // worker error → remote.failed becomes true (triggers main-thread fallback)
    const s3 = remote.request(2 / 30, 2, { cam: 1, camState: 2 }, mirrorCamera.grid, postedStyle(mirrorCamera.style), dot480)
    onMsg!({ data: { kind: 'error', card: firstMsg.card, seq: s3, message: 'no OffscreenCanvas in this worker' } })
    const errFallbackOk = remote.failed
    remote.dispose()

    // async Tier 2 (createImageBitmap): busy frames drop while pending; dispose closes late bitmap
    let resolveBmp: ((v: { session: number; cols: number; rows: number; box: [number, number, number, number]; mirror: boolean; frame: ImageBitmap } | null) => void) | null = null
    let asyncTakes = 0
    const asyncFeed: CameraRead = Object.assign(() => undefined, {
      take: () => { asyncTakes++; return new Promise<{ session: number; cols: number; rows: number; box: [number, number, number, number]; mirror: boolean; frame: ImageBitmap } | null>(r => { resolveBmp = r }) },
    })
    const asyncRemote = remoteSampler(cardLayers(mirrorCamera, asyncFeed), () => {})!
    const a1 = asyncRemote.request(0, 0, { cam: 1, camState: 2 }, mirrorCamera.grid, postedStyle(mirrorCamera.style), dot480)
    const a2 = asyncRemote.request(1 / 30, 1, { cam: 1, camState: 2 }, mirrorCamera.grid, postedStyle(mirrorCamera.style), dot480)
    asyncRemote.dispose()
    resolveBmp!({ session: 2, cols: 144, rows: 144, box: [0, 0, 143, 143], mirror: true, frame: { width: 160, height: 120, close() { closed++ } } as unknown as ImageBitmap })
    await Promise.resolve()
    const asyncOk = a1 > 0 && a2 === 0 && asyncTakes === 1 && closed === 1
    assert('camera feed: worker drops frames when busy (sync and async), transfers frame handles, delivers reply text, closes late bitmaps on dispose, and falls back on worker error (#794)',
      busyDropOk && textReplyOk && errFallbackOk && asyncOk, `busyDrop=${busyDropOk}, text=${textReplyOk}, errFallback=${errFallbackOk}, async=${asyncOk} (closed=${closed})`)

    // 8b) camera.ts capture tiers: VideoFrame throws → createImageBitmap; neither present → canTransfer false (main thread)
    const makeStream = () => {
      const track = { kind: 'video', readyState: 'live' as 'live' | 'ended', stop() { this.readyState = 'ended' } }
      return { track, getTracks: () => [track], getVideoTracks: () => [track] }
    }
    let lastStream: ReturnType<typeof makeStream> | null = null
    let vTime = 0
    Object.defineProperty(globalThis, 'navigator', { configurable: true, value: { mediaDevices: { getUserMedia: async () => (lastStream = makeStream()) } } })
    g.document = { hidden: false, createElement: () => ({ muted: true, playsInline: true, srcObject: null, readyState: 4, videoWidth: 320, videoHeight: 240, get currentTime() { return vTime }, play: async () => {}, pause() {}, getContext: () => null }) }

    // Tier 3: neither VideoFrame nor createImageBitmap
    delete g.VideoFrame; delete g.createImageBitmap
    const camNone = createCamera({ cols: 8, rows: 6 })
    await camNone.start()
    const tier3Ok = !camNone.canTransfer && camNone.take() === null
    camNone.stop()

    // Tier 1 fails (VideoFrame throws) → Tier 2 (createImageBitmap) succeeds; stop fires onStop(session)
    g.VideoFrame = function ThrowingVideoFrame() { throw new Error('unsupported') }
    g.createImageBitmap = async () => ({ width: 320, height: 240, close() {} })
    const stopped: number[] = []
    const camBmp = createCamera({ cols: 8, rows: 6 }, undefined, { onStop: s => stopped.push(s) })
    await camBmp.start()
    vTime = 0.033
    const t2 = await camBmp.take()
    const t2Keep = camBmp.take()
    const tier2Ok = camBmp.canTransfer && !!t2 && 'frame' in t2 && !!t2.frame && t2.vw === 320 && t2.cols === 8 && t2.rows === 6 && !!t2Keep && !('then' in t2Keep) && t2Keep.keep === true && t2Keep.cols === 8 && t2Keep.rows === 6
    camBmp.stop()
    const stopOk = stopped.length === 1 && stopped[0] === t2?.session
    // unplugged track during take() leaves live and drops session
    const seen: string[] = []
    const camEnd = createCamera({ cols: 8, rows: 6 }, undefined, { onStatus: s => seen.push(s), onStop: s => stopped.push(s) })
    await camEnd.start()
    lastStream!.track.readyState = 'ended'
    const endTake = camEnd.take()
    await Promise.resolve()
    const endOk = endTake === null && camEnd.status === 'error' && seen.at(-1) === 'error' && stopped.length === 2
    assert('camera feed: createCamera falls back from throwing VideoFrame to createImageBitmap, drops session on stop/unplug, and reports unsupported when neither API exists (#794)',
      tier3Ok && tier2Ok && stopOk && endOk, `tier3=${tier3Ok}, tier2=${tier2Ok}, onStop=${stopOk}, unplug=${endOk}`)
  } finally {
    if (saved.Worker === undefined) delete g.Worker; else g.Worker = saved.Worker
    if (saved.VideoFrame === undefined) delete g.VideoFrame; else g.VideoFrame = saved.VideoFrame
    if (saved.createImageBitmap === undefined) delete g.createImageBitmap; else g.createImageBitmap = saved.createImageBitmap
    if (saved.navigator) Object.defineProperty(globalThis, 'navigator', saved.navigator); else delete g.navigator
    if (saved.hadDoc) g.document = saved.document; else delete g.document
  }
}

if (/verify[\\/]camera-feed\.ts$/.test(process.argv[1] ?? '')) {
  const { checker } = await import('../lib/check')
  const { assert, done } = checker('camera-feed')
  await cameraFeedChecks(assert)
  done('camera feed checks passed')
}

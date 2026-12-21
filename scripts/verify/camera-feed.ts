/**
 * Camera cards' live frames (#794). A camera card's layers function stays the same from mount until its camera goes live
 * (or its mic turns on): the media hooks report after mount, twice (their lazy chunk, then the capture code), and each
 * report used to hand DotCanvas a new function. That re-subscribed the card's live frames, which dropped the frame they
 * diff against, so the next frame redrew the whole card: a 23 ms task on mirror-camera's page on a CI runner, after the
 * first frame's. With the camera off, mirror-shadow is sampled and rasterized in the worker, and mirror-camera stays on
 * the main thread, where its repeated frames draw nothing.
 *
 * Checks (no browser, no wall clock):
 *  - `usedFeed` hands out the feed only while the camera is live or the mic is on;
 *  - every report before the camera is live keeps the card's plain layers (`withChrome`), the same function each time;
 *    a live feed gets its own function, the same one for the same feed, and its frames reach `ctx.media` (REC shows);
 *  - the worker carries mirror-shadow's plain layers, never a fed function, and not mirror-camera or mirror-pond;
 *  - the worker draws mirror-shadow's camera-off frames as the main thread does, dot for dot, at several times;
 *  - DotWidget picks its layers through `cardLayers` and `usedFeed`.
 *
 *   tsx scripts/verify/camera-feed.ts
 */
import { readFileSync } from 'node:fs'
import type { Assert } from '../lib/check'
import type { DotBuffer } from '../../src/engine/buffer/dotBuffer'
import type { SampleReply } from '../../src/workers/protocol'

const plainKey = (b: DotBuffer) => { const parts = [`${b.n}`]; for (let i = 0; i < b.n; i++) parts.push(`${b.x[i]},${b.y[i]},${b.r[i]},${b.opacity[i]},${b.palette[b.tone[i]]}`); return parts.join(';') }
function replyKey(reply: SampleReply): string {
  if (reply.kind !== 'frame') return reply.kind
  const c = reply.capacity, b = reply.bytes, x = new Float32Array(b, 0, c), y = new Float32Array(b, 4 * c, c), r = new Float32Array(b, 8 * c, c), o = new Float32Array(b, 12 * c, c), t = new Uint8Array(b, 16 * c, c)
  const parts = [`${reply.n}`]
  for (let i = 0; i < reply.n; i++) parts.push(`${x[i]},${y[i]},${r[i]},${o[i]},${reply.palette[t[i]]}`)
  return parts.join(';')
}

export async function cameraFeedChecks(assert: Assert) {
  const { cardLayers, usedFeed } = await import('../../src/components/cardFeed')
  const { mirrorBoard, mirrorCamera, mirrorShadow, mirrorPortrait } = await import('../../src/widgets/boards/mirror')
  const { mirrorPond } = await import('../../src/widgets/boards/mirror-pond')
  const { withChrome } = await import('../../src/widgets/chrome')
  const { registerPresets, workerIds } = await import('../../src/widgets/registry')
  const { handleSample } = await import('../../src/workers/protocol')
  const { sampleLayersInto } = await import('../../src/engine/sampler/gridSampler')
  const { createDotBuffer } = await import('../../src/engine/buffer/dotBuffer')
  const { forgetFrames } = await import('../../src/engine/sampler/repeat')
  const { dot480 } = await import('../../src/engine/theme/tokens')
  registerPresets(mirrorBoard)

  // 1) the feed is in use only while the camera is live or the mic is on
  const readA = () => undefined, readB = () => undefined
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

  const cam = mirrorPortrait(1, .05), live = () => ({ camera: cam })
  const fedOnce = cardLayers(mirrorCamera, live), fedAgain = cardLayers(mirrorCamera, live)
  const words = (ls: { field: { text?: string } }[]) => ls.map(l => l.field.text).filter(Boolean).join(' ')
  const liveWords = words(fedOnce({ t: 1, frame: 30, data: { ...mirrorCamera.defaults, cam: 1, camState: 2 }, grid: mirrorCamera.grid }))
  const plainWords = words(withChrome(mirrorCamera)({ t: 1, frame: 30, data: { ...mirrorCamera.defaults }, grid: mirrorCamera.grid }))
  const fedOk = fedOnce === fedAgain && fedOnce !== withChrome(mirrorCamera) && liveWords.includes('REC') && !plainWords.includes('REC')
  assert('camera feed: a live feed gets one layers function per feed, and its frames reach ctx.media (#794)', fedOk, `live "${liveWords}", camera off "${plainWords}"`)

  // 3) the worker: mirror-shadow's plain layers only (a fed function is never registered, so no camera frame is posted)
  const inWorker = (f: object) => workerIds.has(f)
  const workerOk = workerIds.get(withChrome(mirrorShadow)) === mirrorShadow.id && !inWorker(cardLayers(mirrorShadow, live)) && !inWorker(fedOnce)
    && !inWorker(withChrome(mirrorCamera)) && !inWorker(withChrome(mirrorPond))
  assert('camera feed: the worker draws mirror-shadow with its camera off, never a fed card, and not mirror-camera or mirror-pond (#794)', workerOk,
    `shadow ${inWorker(withChrome(mirrorShadow))}, camera ${inWorker(withChrome(mirrorCamera))}, pond ${inWorker(withChrome(mirrorPond))}, fed ${inWorker(fedOnce)}`)

  // 4) the worker's mirror-shadow is the main thread's, dot for dot (the sway, the scripted hand, the prompt's pulse)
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
}

if (/verify[\\/]camera-feed\.ts$/.test(process.argv[1] ?? '')) {
  const { checker } = await import('../lib/check')
  const { assert, done } = checker('camera-feed')
  await cameraFeedChecks(assert)
  done('camera feed checks passed')
}

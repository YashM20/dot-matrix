/**
 * A heavy live card's first frame comes from the sampling worker (#794). A card page mounts its card with no entrance,
 * and DotCanvas drew the first live frame in the mount task: pond-maple's 17,000 dots and mirror-camera's 12,000 were
 * that page's long task on a phone. Now the frame drawn before paint goes to the worker when the card is heavy, and
 * mirror-camera's frames go there while its camera is off (`idleWorker`).
 *
 * Checks (counts and dots, no wall clock):
 *  - the rule (`workerFirstFrame`): a heavy worker card with no local state and no transient asks the worker; a light
 *    card, a card with local state, a running transient or no worker draws here, and a failed cheap test skips the estimate;
 *  - the estimate never reads a card that lights more dots than the bar as light, over every animated card;
 *  - the estimate evaluates at most 1 in 16 cells of a field that has no cells of its own (a call count);
 *  - DotCanvas's first live frame asks the worker when the rule says so;
 *  - the worker's first frame is the main thread's, dot for dot: pond-maple and mirror-camera at a first frame's time,
 *    and the worker's copy of mirror-camera (a child process with `WorkerGlobalScope` set) blinks at 4.4 s as a pure frame does;
 *  - mirror-camera has a worker id; the other camera cards don't.
 *
 *   tsx scripts/verify/first-frame.ts
 */
import { spawn } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import type { Assert } from '../lib/check'
import type { DotStyle, Layer } from '../../src/engine/types'
import type { DotBuffer } from '../../src/engine/buffer/dotBuffer'
import type { SampleReply } from '../../src/workers/protocol'

const FILE = fileURLToPath(import.meta.url)
/** A first frame's time (the clock quantizes it) and frame number, and the blink (the portrait blinks 4.3 to 4.5 s into each 4.5 s). */
const FIRST = { t: 1.25, frame: 15 }, BLINK = { t: 4.4, frame: 53 }

/** FNV-1a over a string (here, not from `scripts/lib`: the child must load no card module before it sets `WorkerGlobalScope`). */
function fnv1a(str: string): number {
  let h = 0x811c9dc5
  for (let i = 0; i < str.length; i++) { h ^= str.charCodeAt(i); h = Math.imul(h, 0x01000193) >>> 0 }
  return h
}
/** The style as DotCanvas sends it to the worker: its plain fields only (a function, `sizeCurve`, can't be posted). */
const posted = ({ shape, sizeMin, sizeMax, cornerRoundness, opacityMode, jitter, quantizeSteps, gap }: DotStyle): DotStyle => ({ shape, sizeMin, sizeMax, cornerRoundness, opacityMode, jitter, quantizeSteps, gap })
/** A frame's dots as one string: every channel the renderer reads, and the palette colour each dot takes. */
function dotsKey(n: number, x: ArrayLike<number>, y: ArrayLike<number>, r: ArrayLike<number>, o: ArrayLike<number>, tone: ArrayLike<number>, palette: readonly string[], extra: string): string {
  const parts = [extra]
  for (let i = 0; i < n; i++) parts.push(`${x[i]},${y[i]},${r[i]},${o[i]},${palette[tone[i]]}`)
  return `${n}:${fnv1a(parts.join(';'))}`
}
const bufferKey = (b: DotBuffer) => dotsKey(b.n, b.x, b.y, b.r, b.opacity, b.tone, b.palette, `${b.shape}|${b.roundness}|${b.pitch}`)
/** A worker reply's dots, read over its transferred bytes (the layout `dotBufferOver` lays down). */
function replyKey(reply: SampleReply): string {
  if (reply.kind !== 'frame') return `${reply.kind}`
  const c = reply.capacity, b = reply.bytes
  return dotsKey(reply.n, new Float32Array(b, 0, c), new Float32Array(b, 4 * c, c), new Float32Array(b, 8 * c, c), new Float32Array(b, 12 * c, c), new Uint8Array(b, 16 * c, c), reply.palette, `${reply.shape}|${reply.roundness}|${reply.pitch}`)
}

/** mirror-camera's frames as the worker draws them (`handleSample`), hashed. */
async function workerHashes(): Promise<string[]> {
  const [{ handleSample }, { mirrorCamera }, { registerPresets }, { dot480 }] = await Promise.all([
    import('../../src/workers/protocol'), import('../../src/widgets/boards/mirror'), import('../../src/widgets/registry'), import('../../src/engine/theme/tokens'),
  ])
  registerPresets([mirrorCamera])
  const p = mirrorCamera
  return [FIRST, BLINK].map(({ t, frame }) => replyKey(handleSample({ kind: 'sample', card: 1, seq: 1, preset: p.id, t, frame, data: { ...p.defaults, camState: 0 }, grid: p.grid, style: posted(p.style), theme: dot480 })))
}

function workerRun(): Promise<string[]> {
  return new Promise((resolve, reject) => {
    const proc = spawn(process.execPath, ['--import', 'tsx', FILE, '--child'], { stdio: ['ignore', 'pipe', 'inherit'] })
    let text = ''
    proc.stdout.on('data', (b: Buffer) => { text += b.toString() })
    proc.on('error', reject)
    proc.on('close', code => {
      try { resolve(JSON.parse(text.trim().split('\n').pop() ?? '')) } catch { reject(new Error(`first-frame child exited ${code}: ${text.slice(-300)}`)) }
    })
  })
}

export async function firstFrameChecks(assert: Assert) {
  const { estimateDots, workerFirstFrame, WORKER_FIRST_DOTS } = await import('../../src/components/firstFrame')
  const { widgetPresets } = await import('../../src/widgets')
  const { withChrome } = await import('../../src/widgets/chrome')
  const { workerIds } = await import('../../src/widgets/registry')
  const { handleSample } = await import('../../src/workers/protocol')
  const { sampleLayersInto } = await import('../../src/engine/sampler/gridSampler')
  const { createDotBuffer } = await import('../../src/engine/buffer/dotBuffer')
  const { dot480 } = await import('../../src/engine/theme/tokens')
  const byId = (id: string) => widgetPresets.find(p => p.id === id)!
  const frameOf = (id: string, at: { t: number; frame: number }, pure = false) => {
    const p = byId(id)
    return withChrome(p)({ t: at.t, frame: at.frame, data: { ...p.defaults }, grid: p.grid, ...(pure ? { pure } : {}) })
  }

  // 1) the rule
  const maple = estimateDots(frameOf('pond-maple', FIRST), byId('pond-maple').grid), camera = estimateDots(frameOf('mirror-camera', FIRST), byId('mirror-camera').grid)
  const clock = byId('station-clock') ?? widgetPresets.find(p => p.animated && workerIds.has(withChrome(p)) && p.grid.cols * p.grid.rows <= 4000)!
  const light = estimateDots(frameOf(clock.id, FIRST), clock.grid)
  let asked = 0
  const est = (n: number) => () => { asked++; return n }
  const go = { remote: true, local: false, transient: undefined, remounted: false }
  const rule = [
    workerFirstFrame(go, est(maple)), workerFirstFrame(go, est(camera)), !workerFirstFrame(go, est(light)),
    !workerFirstFrame({ ...go, local: true }, est(maple)), !workerFirstFrame({ ...go, transient: 'enter' }, est(maple)),
    !workerFirstFrame({ ...go, transient: 'burst' }, est(maple)), !workerFirstFrame({ ...go, remote: false }, est(maple)),
    !workerFirstFrame({ ...go, remounted: true }, est(maple)),
  ]
  assert('first frame: a heavy worker card\'s first live frame goes to the worker; a light card, local state, a transient, a remounted blank canvas or no worker keeps it here (#794)',
    rule.every(Boolean) && asked === 3, `pond-maple ~${maple}, mirror-camera ~${camera}, ${clock.id} ~${light} dots (bar ${WORKER_FIRST_DOTS}); rule ${rule.map(r => (r ? 1 : 0)).join('')}; estimated ${asked} times for 8 asks`)

  // 2) no heavy card reads as light: a card only needs sampling when the estimate says light
  const missed: string[] = []
  let checked = 0
  for (const p of widgetPresets) {
    if (!p.animated) continue
    let layers: Layer[]
    try { layers = withChrome(p)({ t: FIRST.t, frame: FIRST.frame, data: { ...p.defaults }, grid: p.grid, pure: true }) } catch { continue }
    if (estimateDots(layers, p.grid) > WORKER_FIRST_DOTS) continue
    checked++
    const buf = sampleLayersInto(layers, p.grid, p.style, dot480, createDotBuffer(p.grid.cols * p.grid.rows))
    let lit = 0
    for (let i = 0; i < buf.n; i++) if (buf.r[i] > 0 && buf.opacity[i] > 0) lit++
    if (lit > WORKER_FIRST_DOTS) missed.push(`${p.id} lights ${lit}`)
  }
  assert('first frame: no animated card that lights more dots than the bar reads as light (#794)', !missed.length && checked > 50, missed.slice(0, 4).join('; ') || `${checked} cards read light, all are`)

  // 3) the probe: about 1 in 16 cells of a field with no cells
  let calls = 0
  const full: Layer = { field: Object.assign(() => { calls++; return 1 }, {}) }
  const tile = byId('pond-maple').grid, n = estimateDots([full], tile), cells = tile.cols * tile.rows
  assert('first frame: the estimate evaluates at most 1 in 16 cells of a field without cells (#794)', calls > 0 && calls <= Math.ceil(tile.cols / 4) * Math.ceil(tile.rows / 4) && n === cells, `${calls} calls for ${cells} cells, estimate ${n}`)

  // 4) DotCanvas asks the rule on the first live frame, before it samples, and sends that frame to the worker
  const src = readFileSync(new URL('../../src/components/DotCanvas.tsx', import.meta.url), 'utf8')
  const wired = /if \(!useGL && remote && workerFirstFrame\(\{ remote: !remote\.failed, local: liveLocal\(\), transient: tr\?\.kind, remounted: paintedRef\.current !== null && paintedRef\.current !== canvas \}, \(\) => estimateDots\(all, g\)\)\) \{\s*replies\.requested\(remote\.request\(t, frame, d, g, s, theme, \{ w: bw, h: bh, scale, split: splitChunk\(\) \}\), t\)\s*return/.test(src)
  const before = src.indexOf('workerFirstFrame({') < src.indexOf('const next = sampleLayersInto(all')
  assert('first frame: DotCanvas sends a heavy card\'s first live frame to the worker before sampling it (#794)', wired && before)

  // 5) the worker's first frame is the main thread's, dot for dot
  const same: string[] = []
  for (const id of ['pond-maple', 'mirror-camera']) {
    const p = byId(id), data = { ...p.defaults, ...(id === 'mirror-camera' ? { camState: 0 } : {}) }
    const mainKey = bufferKey(sampleLayersInto(withChrome(p)({ ...FIRST, data, grid: p.grid }), p.grid, p.style, dot480, createDotBuffer(p.grid.cols * p.grid.rows)))
    const reply = handleSample({ kind: 'sample', card: 1, seq: 1, preset: id, ...FIRST, data, grid: p.grid, style: posted(p.style), theme: dot480 })
    if (replyKey(reply) !== mainKey) same.push(`${id} differs`)
  }
  const worker = await workerRun()
  const pureKeys = [FIRST, BLINK].map(at => bufferKey(sampleLayersInto(frameOf('mirror-camera', at, true), byId('mirror-camera').grid, byId('mirror-camera').style, dot480, createDotBuffer(byId('mirror-camera').grid.cols * byId('mirror-camera').grid.rows))))
  if (worker[0] !== pureKeys[0]) same.push('mirror-camera in the worker differs at its first frame')
  if (worker[1] !== pureKeys[1]) same.push(`mirror-camera in the worker skips its blink (${worker[1]} vs ${pureKeys[1]})`)
  if (pureKeys[0] === pureKeys[1]) same.push('the blink frame is the open frame (bad test times)')
  assert('first frame: the worker\'s first frame is the main thread\'s, dot for dot, and mirror-camera blinks in the worker (#794)', !same.length, same.join('; ') || 'pond-maple, mirror-camera')

  // 5b) a heavy card's page starts the worker as it loads: built facts over the bar (and only those) warm the card, and
  //     the worker draws a throwaway frame of a card it draws (not of a main-thread card or one it doesn't know)
  {
    const { heavyFacts } = await import('../../src/components/firstFrame')
    const { warmSample } = await import('../../src/workers/protocol')
    const gate = [heavyFacts('{"dots":17248,"layerCount":2}'), !heavyFacts('{"dots":229}'), !heavyFacts(`{"dots":${WORKER_FIRST_DOTS}}`), !heavyFacts('{"dots":"many"}'), !heavyFacts('not json'), !heavyFacts(undefined)]
    const warm = { maple: warmSample('pond-maple'), camera: warmSample('mirror-camera'), pond: warmSample('mirror-pond'), none: warmSample('no-such-card') }
    const app = readFileSync(new URL('../../src/App.tsx', import.meta.url), 'utf8')
    const wiredApp = /if \(meta!\.dataset\.slug && !reducedMotion\(\) && heavyFacts\(meta!\.dataset\.facts\)\) warmWorker\(meta!\.dataset\.slug\)/.test(app)
    const worker = readFileSync(new URL('../../src/workers/sampleWorker.ts', import.meta.url), 'utf8')
    const wiredWorker = /req\.kind === 'warm'\) \{ void loadPresetBoard\(req\.preset\)\.then\(\(\) => \{ if \(!waiting\.size\) warmSample\(req\.preset\) \}\)/.test(worker)
    assert('first frame: a heavy card\'s page starts the worker and warms the card; light facts, main-thread and unknown cards don\'t (#794)',
      gate.every(Boolean) && warm.maple > WORKER_FIRST_DOTS && warm.camera > WORKER_FIRST_DOTS && warm.pond === -1 && warm.none === -1 && wiredApp && wiredWorker,
      `facts gate ${gate.map(g => (g ? 1 : 0)).join('')}; warm ${JSON.stringify(warm)}; App ${wiredApp}, worker ${wiredWorker}`)
  }

  // 6) which camera cards the worker may draw
  const ids = widgetPresets.filter(p => p.media).map(p => `${p.id}:${workerIds.has(withChrome(p)) ? 'worker' : 'main'}`)
  assert('first frame: mirror-camera\'s idle frames may go to the worker; the other camera cards stay on the main thread (#794)',
    ids.includes('mirror-camera:worker') && ids.filter(s => s.endsWith(':worker')).length === 1, ids.join(', '))
}

if (process.argv.includes('--child')) {
  ;(globalThis as { WorkerGlobalScope?: unknown }).WorkerGlobalScope = function WorkerGlobalScope() {}
  console.log(JSON.stringify(await workerHashes()))
} else if (/verify[\\/]first-frame\.ts$/.test(process.argv[1] ?? '')) {
  const { checker } = await import('../lib/check')
  const { assert, done } = checker('first frame')
  await firstFrameChecks(assert)
  done('first frame checks passed')
}

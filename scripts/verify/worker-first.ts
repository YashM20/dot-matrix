/**
 * A card page's first frame from the sample worker (#794, the `workerfirst` flag, off by default):
 * - the flag is registered and off by default;
 * - the rule (src/components/firstFrame.ts `workerFirstFrame`) asks the worker only when the flag is on, the worker has
 *   the card's board loaded and primed, and the card keeps no local state, runs no transient, didn't replace a canvas it
 *   drew on, and is neither a WebGL2 nor a camera card;
 * - the worker's first frame is the frame this thread samples at the first live time;
 * - priming moves no frame (src/workers/prime.ts): a worker that sampled the card's pure frame first draws the same
 *   first two live frames as one that didn't (its caches, the repeat cache, a card's module state). Each side runs in a
 *   fresh process, so module state starts the same.
 * The last two over `CARDS`: the card pages measured for #794 and worker cards that keep state of their own. None of
 * these moves its live frames from a frame drawn before them without input, pure or not (tried); that a pure frame
 * changes no card's state is the card-state job's check, over every card (./card-state.ts, #565).
 *
 * Each child pins the wall clock and seeds `Math.random` per card and frame, so a clock card or a card that rolls dice
 * draws the same frame in every process. On its own: `node_modules/.bin/tsx scripts/verify/worker-first.ts`.
 */
import { execFile } from 'node:child_process'
import { createHash } from 'node:crypto'
import { resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import type { DotBuffer } from '../../src/engine/buffer/dotBuffer'
import { workerFirstFrame } from '../../src/components/firstFrame'
import { FLAGS, flag } from '../../src/site/flags'
import { checker, type Assert } from '../lib/check'
import { freezeWallClock } from '../lib/freeze'

/** The first two live frames a card page's card draws at 12 fps, about a second and a quarter into the page. */
const FRAMES: readonly [number, number][] = [[15 / 12, 15], [16 / 12, 16]]
type Pass = 'main' | 'worker' | 'prime'
/** The card pages measured (two light, two heavy) and worker cards with state of their own (`pureDraw`). */
const CARDS = ['home-clock', 'light-torch', 'fr-flame', 'level-03', 'sq-stack', 'lv-crest', 'lv-lock', 'kt-flap', 'kt-crowd', 'chart-galton', 'lift', 'heal-mirror', 'heal-xray']

const hashBuf = (b: { n: number; x: Float32Array; y: Float32Array; r: Float32Array; opacity: Float32Array; tone: Uint8Array; palette: readonly string[]; aspect?: ArrayLike<number>; join?: ArrayLike<number>; form?: ArrayLike<number> }) => {
  const h = createHash('sha1'), n = b.n
  h.update(`${n}|${b.palette.join(',')}|`)
  for (const a of [b.x, b.y, b.r, b.opacity]) h.update(new Uint8Array(a.buffer, a.byteOffset, 4 * n))
  h.update(new Uint8Array(b.tone.buffer, b.tone.byteOffset, n))
  for (const a of [b.aspect, b.join, b.form]) if (a) h.update(Uint8Array.from(Array.from({ length: n }, (_, i) => a[i] & 255)))
  return h.digest('hex').slice(0, 16)
}

/** A seeded `Math.random` (mulberry32), reset per card and frame. */
function seedRandom(seed: number) {
  let s = seed >>> 0
  Math.random = () => { s = (s + 0x6d2b79f5) >>> 0; let t = s; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296 }
}

/** One side in this process: each card's first two live frames, sampled as `pass` says. Loads only the cards' boards. */
async function runPass(pass: Pass): Promise<Record<string, string[]>> {
  freezeWallClock()
  const { catalog } = await import('../../src/widgets/catalog')
  const { loadBoard } = await import('../../src/widgets/manifest')
  const { registeredPreset, workerIds } = await import('../../src/widgets/registry')
  const { withChrome } = await import('../../src/widgets/chrome')
  const { handleSample } = await import('../../src/workers/protocol')
  const { primeFrame } = await import('../../src/workers/prime')
  const { sampleLayersInto } = await import('../../src/engine/sampler/gridSampler')
  const { dotBufferOver } = await import('../../src/engine/buffer/dotBuffer')
  const { dot480 } = await import('../../src/engine/theme/tokens')
  const boards = new Set(catalog.filter(([id]) => CARDS.includes(id)).map(([, , board]) => board))
  for (const b of boards) await loadBoard(b)
  const out: Record<string, string[]> = {}
  CARDS.forEach((id, k) => {
    const p = registeredPreset(id)
    if (!p || workerIds.get(withChrome(p)) !== p.id) { out[id] = ['not a worker card'] ; return }
    if (pass === 'prime') primeFrame(p.id)
    const data = { ...(p.defaults ?? {}) }, row: string[] = []
    for (const [t, frame] of FRAMES) {
      seedRandom(k * 100 + frame)
      try {
        if (pass === 'main') {
          row.push(hashBuf(sampleLayersInto(withChrome(p)({ t, frame, data, grid: p.grid }), p.grid, p.style, dot480)))
          continue
        }
        const r = handleSample({ kind: 'sample', card: k + 1, seq: frame, preset: p.id, t, frame, data, grid: p.grid, style: p.style, theme: dot480 })
        if (r.kind !== 'frame') { row.push(`${r.kind}${r.kind === 'error' ? `: ${r.message}` : ''}`); continue }
        const buf: DotBuffer = dotBufferOver(r.capacity, r.bytes, r.palette, r.ext)
        buf.n = r.n
        row.push(hashBuf(buf))
      } catch (error) { row.push(`threw: ${error instanceof Error ? error.message : String(error)}`) }
    }
    out[id] = row
  })
  return out
}

const child = (pass: Pass) => new Promise<Record<string, string[]>>((done, fail) => {
  execFile(process.execPath, [...process.execArgv, resolve('scripts/verify/worker-first.ts'), `--pass=${pass}`], { encoding: 'utf8', maxBuffer: 1 << 26 }, (error, stdout) => {
    if (error) { fail(error); return }
    try { done(JSON.parse(stdout.trim().split('\n').pop()!) as Record<string, string[]>) } catch (e) { fail(e) }
  })
})

export async function workerFirstChecks(assert: Assert) {
  const def = FLAGS.find(f => f.id === 'workerfirst')
  assert('worker-first: the flag is registered and off by default (and off here)', def?.default === false && !flag('workerfirst'))

  // the rule: every condition alone turns it off
  const yes = { on: true, ready: true, local: false, transient: undefined, remounted: false, gl: false, camera: false }
  const offs = { on: false, ready: false, local: true, transient: 'burst', remounted: true, gl: true, camera: true } as const
  const wrong = (Object.keys(offs) as (keyof typeof offs)[]).filter(key => workerFirstFrame({ ...yes, [key]: offs[key] }))
  assert('worker-first: the rule asks the worker with everything in place, and not when any one condition fails', workerFirstFrame(yes) && !wrong.length, wrong.join(', '))

  const [main, worker, primed] = await Promise.all((['main', 'worker', 'prime'] as const).map(child))
  const ids = CARDS
  const failed = ids.filter(id => !worker[id] || worker[id].some(h => !/^[0-9a-f]{16}$/.test(h)))
  assert(`worker-first: the worker draws the first two live frames of ${ids.length} cards`, !failed.length, failed.slice(0, 4).map(id => `${id}: ${worker[id]?.join(' / ')}`).join('; '))
  const differ = ids.filter(id => worker[id]?.[0] !== main[id]?.[0])
  assert("worker-first: the worker's first frame is this thread's sample at the first live time", !differ.length, differ.slice(0, 6).join(', '))
  const moved = ids.filter(id => primed[id]?.join() !== worker[id]?.join())
  assert('worker-first: a primed worker draws the same first two live frames as a cold one', !moved.length, moved.slice(0, 6).join(', '))
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  const pass = process.argv.find(a => a.startsWith('--pass='))?.slice(7) as Pass | undefined
  if (pass) console.log(JSON.stringify(await runPass(pass)))
  else {
    const { assert, done } = checker('worker-first')
    await workerFirstChecks(assert)
    done('worker first-frame checks pass')
  }
}

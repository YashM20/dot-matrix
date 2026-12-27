/**
 * Sweep round 7 (#794), the pages it left with a known cause:
 * - SCENES' Lathe marched its whole scene for its first draw. Its warm-up (`prepare`) now marches the part the sun
 *   doesn't touch in slices (`warmScene`: the rays, then a row of the G-buffer a slice), so the first draw only lights
 *   the frame. The warmed card draws the dots a cold one draws, the warmed render gives a cold render's frame bit for bit
 *   round the sun's orbit, and its first draw reads the distance field no more than a later frame does.
 * - LIGHT's Sector Light drew every frame on the main thread, since the boat is card state. The worker build now holds
 *   the card: it draws the attract loop there while nobody has touched it, the same frames the main thread draws, and
 *   the card stays here (`localState`) once the visitor moves the boat or steps the pattern. A boat taken after the
 *   worker drew for a while starts from where the lap has it now.
 * - ARCADE's Pinball stepped its attract game from the loop's start to the clock in its first draw. Its warm-up steps
 *   it there in slices, chasing the clock; the first draw then draws what a cold draw does.
 *
 * On its own: `node_modules/.bin/tsx scripts/verify/sweep-r7.ts`.
 */
import { spawn } from 'node:child_process'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { dot480 } from '../../src/engine/theme/tokens'
import { sampleLayers } from '../../src/engine/sampler/gridSampler'
import { forgetRays, renderScene, warmScene, type Frame, type Scene } from '../../src/engine/sdf3d/render'
import type { WidgetPreset } from '../../src/widgets/types'
import { checker, type Assert } from '../lib/check'

const FILE = fileURLToPath(import.meta.url)
const TIMES = [.4, 3.25, 7.9, 11, 15.6, 19.9]
const sameFrame = (a: Frame, b: Frame) => (['lum', 'mat', 't'] as const).every(k => a[k].length === b[k].length && Array.from(a[k]).every((v, i) => Object.is(v, b[k][i])))
const dotKey = (p: WidgetPreset, layers: ReturnType<WidgetPreset['layers']>) => sampleLayers(layers, p.grid, p.style, dot480)
  .map(d => `${d.x},${d.y},${d.r},${d.opacity},${d.color}`).join(';')

async function latheChecks(assert: Assert) {
  const { latheScene, scLathe } = await import('../../src/widgets/boards/scenes-objects')
  const { plateGeom } = await import('../../src/widgets/boards/scenes-kit')
  const { withChrome } = await import('../../src/widgets/chrome')
  const { cols, rows } = plateGeom(2), draw = withChrome(scLathe)
  const dots = (t: number) => dotKey(scLathe, draw({ t, data: { ...scLathe.defaults }, pure: true }))
  // the card: its warm-up runs in slices to the clock's time, then is warm; the first draw is a cold draw's dots
  forgetRays()
  const run = scLathe.prepare?.({}, false, () => 6.5) as { step?: () => boolean } | undefined
  let slices = 0
  while (run?.step && slices < 1000) { slices++; if (!run.step()) break }
  const again = scLathe.prepare?.({}, false, () => 6.6), warm = dots(6.6)
  forgetRays()
  const cold = dots(6.6)
  assert("sweep r7: SCENES' Lathe marches its scene in slices before its first draw, which draws a cold draw's dots",
    slices >= 2 && again === undefined && warm === cold, `${slices} slices, warm after ${again === undefined}, same ${warm === cold}`)
  // the engine: a warmed render gives a cold render's frame round the sun's orbit, and the first one reads the field
  // only for its shadows (no more than a later frame reads)
  let reads = 0
  const counted = latheScene(0, rows).sd, sd = (x: number, y: number, z: number) => { reads++; return counted(x, y, z) }
  const at = (t: number): Scene => ({ ...latheScene(t, rows), sd })
  const ts = [0, 1 / 12, 2.5, 6.9, 13.99, 30.2], bad: number[] = []
  let first = 0, later = 0, coldReads = 0
  for (const t of ts) {
    forgetRays()
    const step = warmScene(at(t + 3), cols, rows)
    while (step?.()) { /* slices */ }
    reads = 0
    const a = renderScene(at(t), cols, rows)
    first = Math.max(first, reads); reads = 0
    renderScene(at(t + .5), cols, rows)
    later = Math.max(later, reads)
    forgetRays(); reads = 0
    if (!sameFrame(a, renderScene(at(t), cols, rows))) bad.push(t)
    coldReads = Math.max(coldReads, reads)
  }
  assert("sweep r7: a warmed render of Lathe's scene is a cold render bit for bit, and its first draw reads the field only for shadows",
    !bad.length && first * 2 < coldReads && first <= later * 1.5 + 200, `differ at ${bad.join(', ') || 'none'}; reads ${first} first, ${later} later, ${coldReads} cold`)
}

type Sector = typeof import('../../src/widgets/boards/light-sector')
/** Sector Light's attract frames as the worker build's stub draws them (the child) or the main thread does. */
async function sectorHashes(): Promise<string[]> {
  const { withChrome } = await import('../../src/widgets/chrome')
  const child = process.argv.includes('--child')
  const p = child ? (await import('../../src/widgets/boards/light-sector-worker-stub')).sectorCards[0] : (await import('../../src/widgets/boards/light-sector')).lightSector
  if (!p) return ['missing']
  const draw = withChrome(p)
  return TIMES.map((t, k) => {
    try { return dotKey(p, draw({ t, frame: k, data: { ...p.defaults }, grid: p.grid })) } catch (e) { return `throws: ${(e as Error).message}` }
  })
}
function workerRun(): Promise<string[]> {
  return new Promise((resolve, reject) => {
    const proc = spawn(process.execPath, ['--import', 'tsx', FILE, '--child'], { stdio: ['ignore', 'pipe', 'inherit'] })
    let text = ''
    proc.stdout.on('data', (b: Buffer) => { text += b.toString() })
    proc.on('error', reject)
    proc.on('close', code => {
      try { resolve(JSON.parse(text.trim().split('\n').pop() ?? '')) } catch { reject(new Error(`sweep-r7 child exited ${code}: ${text.slice(-300)}`)) }
    })
  })
}

async function sectorChecks(assert: Assert) {
  const s: Sector = await import('../../src/widgets/boards/light-sector')
  s.resetSector()
  const worker = await workerRun(), main = await sectorHashes()
  const bad = TIMES.filter((_, i) => worker[i] !== main[i])
  assert("sweep r7: the worker build draws LIGHT's Sector Light attract loop as the main thread does",
    worker.length === TIMES.length && !bad.length && !worker.some(h => h.startsWith('throws')), `differ at ${bad.join(', ') || 'none'}${worker[0]?.startsWith('throws') ? `; ${worker[0]}` : ''}`)

  // which thread draws: the worker while idle, this one once the boat or the pattern is the visitor's
  const p = s.lightSector, ctx = (t: number, data: Record<string, number> = {}, extra = {}) => ({ t, grid: p.grid, data: { ...p.defaults, ...data }, ...extra })
  const wrong: string[] = []
  s.resetSector()
  p.layers(ctx(2)); p.layers(ctx(2.05))
  if (p.localState?.() !== false) wrong.push('idle stays on the main thread')
  p.layers(ctx(2.1, { bx: .8 }))
  if (p.localState?.() !== true) wrong.push('a moved boat goes to the worker')
  s.resetSector()
  p.layers(ctx(3)); p.layers(ctx(3.05, { lamp: 1 }, { pressed: 'lamp' }))
  if (p.localState?.() !== true) wrong.push('a stepped pattern goes to the worker')
  // the worker drew from t 3.05 to 9: the boat the visitor takes at 9 starts from the lap at 9, not at 3.05
  s.resetSector()
  p.layers(ctx(3)); p.layers(ctx(3.05))
  p.layers(ctx(9, { bx: .8 }))
  const took = s.sectorState().pos
  s.resetSector()
  p.layers(ctx(9))
  // the lap's waterline at 9 (the drawn boat less its bob), then the frame's glide toward the pad (dt capped at .1 s)
  const drawn = s.sectorState().boat, lap = [drawn[0], drawn[1] - .4 * Math.sin((2 * Math.PI * 9) / 2.6)]
  const k = 1 - Math.exp(-4 * .1), target = [s.BAY.x0 + .8 * (s.BAY.x1 - s.BAY.x0), s.BAY.y1 - (p.defaults?.by ?? 0) * (s.BAY.y1 - s.BAY.y0)]
  const want = [lap[0] + (target[0] - lap[0]) * k, lap[1] + (target[1] - lap[1]) * k]
  if (Math.hypot(took[0] - want[0], took[1] - want[1]) > 1e-9) wrong.push(`a boat taken after the worker's frames is at ${took.map(v => v.toFixed(2))}, from the lap at 9 it is ${want.map(v => v.toFixed(2))}`)
  s.resetSector()
  assert("sweep r7: Sector Light goes to the worker while idle and stays here once the visitor has the boat or the pattern", !wrong.length, wrong.join('; ') || 'idle, boat, pattern, late take')
}

async function pinballChecks(assert: Assert) {
  const fresh = () => import(`../../src/widgets/boards/arcade-pinball.ts?fresh=sweep-r7-${Math.random()}`) as Promise<typeof import('../../src/widgets/boards/arcade-pinball')>
  const { withChrome } = await import('../../src/widgets/chrome')
  const warm = await fresh(), cold = await fresh()
  let clock = 3.2, slices = 0
  // the clock moves on while the card warms up: the warm-up chases it
  const run = warm.preparePin({}, false, () => clock) as unknown as { step: () => boolean } | undefined
  while (run?.step && slices < 2000) { slices++; clock += .004; if (!run.step()) break }
  const again = warm.preparePin({}, false, () => clock)
  const dots = (p: WidgetPreset, t: number) => dotKey(p, withChrome(p)({ t, data: { ...p.defaults }, pure: true }))
  const a = dots(warm.pinballCard, clock), b = dots(cold.pinballCard, clock)
  // reduced motion warms to the still's frame
  const still = await fresh(), stillRun = still.preparePin({}, true) as unknown as { step: () => boolean } | undefined
  let s = 0
  while (stillRun?.step && s < 2000) { s++; if (!stillRun.step()) break }
  const sa = dotKey(still.pinballCard, withChrome(still.pinballCard)({ t: 1, data: { ...still.pinballCard.defaults }, reducedMotion: true, pure: true }))
  const sb = dotKey(cold.pinballCard, withChrome(cold.pinballCard)({ t: 1, data: { ...cold.pinballCard.defaults }, reducedMotion: true, pure: true }))
  assert("sweep r7: ARCADE's Pinball steps its attract game to the clock in slices, and its first draw is a cold draw's dots",
    slices >= 2 && again === undefined && a === b && s >= 2 && sa === sb, `${slices} slices to t ${clock.toFixed(2)}, warm after ${again === undefined}, same ${a === b}; still ${s} slices, same ${sa === sb}`)
}

export async function sweepR7Checks(assert: Assert) {
  await latheChecks(assert)
  await sectorChecks(assert)
  await pinballChecks(assert)
}

if (process.argv.includes('--child')) {
  ;(globalThis as { WorkerGlobalScope?: unknown }).WorkerGlobalScope = function WorkerGlobalScope() {}
  console.log(JSON.stringify(await sectorHashes()))
} else if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  const { assert, done } = checker('sweep-r7')
  await sweepR7Checks(assert)
  done('sweep r7 checks pass')
}

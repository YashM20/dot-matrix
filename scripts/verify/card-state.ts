/**
 * Card state (#565): a call to a card's `layers()` that is not a live frame changes nothing. The label's `describe()`,
 * an export and X-ray draw a card off its live clock; a card with state of its own must draw it as it stands.
 *
 * Every card that animates or takes input (and each phone form) runs live frames with presses held across breaks:
 * two fixed presses, then each held key and each control in turn (#570, the input script: ./card-state-input.ts).
 * The first break: `describe()` as the label asks it, a 48-frame export from t = 0, an X-ray frame a second behind
 * and one scrubbed far back, and the host's t = 0 probe for GPU passes. Each later break: `describe()`, 12 export
 * frames, the X-ray frame a second behind and the t = 0 probe. Every live frame must equal the same run with no
 * breaks. The two runs go in two fresh Node processes, so module state starts the same. The cards are split over
 * `PARTS` such pairs, all four processes at once (a CI runner has 4 cores).
 * Not a `pnpm verify` group: CI runs it as its own job ("card state", .github/workflows/ci.yml).
 * Run it with `pnpm exec tsx scripts/verify/card-state.ts` (`CARD_STATE_ONLY=<id,...>` for some cards).
 */
import { spawn } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import type { Assert } from '../lib/check'
import type { WidgetContext } from '../../src/widgets/types'
import type { Step } from './card-state-input'

const FILE = fileURLToPath(import.meta.url)
type Run = Record<string, string[]>
/** Child pairs: card i goes to pair i % PARTS. */
const PARTS = 2

/** One run of part `part` in this process: `broken` puts the breaks in. Prints the live frames' hashes as JSON on the last line. */
async function child(broken: boolean, part: number): Promise<void> {
  const [{ freezeWallClock }, { uniquePresets }, { sampleLayers }, { dot480 }, { describe }, { narrowForm, withChrome }, { fnv1a }, { inputScript }] = await Promise.all([
    import('../lib/freeze'), import('../lib/cards'), import('../../src/engine/sampler/gridSampler'), import('../../src/engine/theme/tokens'),
    import('../../src/engine/describe'), import('../../src/widgets/types'), import('../lib/goldenKey'), import('./card-state-input'),
  ])
  freezeWallClock()
  // the same random stream in both runs, started again before each card's live frames and after each break
  let seed = 1
  Math.random = () => { seed = (Math.imul(seed ^ (seed >>> 15), 0x2c1b3c6d) + 0x6d2b79f5) | 0; return ((seed >>> 0) % 1e9) / 1e9 }
  const out: Run = {}
  const only = process.env.CARD_STATE_ONLY?.split(','), slow: string[] = []
  const cards = uniquePresets().flatMap(p => (p.animated || p.controls ? [{ id: p.id, p }, ...(p.narrow ? [{ id: `${p.id}@narrow`, p: narrowForm(p) }] : [])] : []))
    .filter((_, i) => i % PARTS === part)
  for (const { id, p } of cards) {
    if (only && !only.includes(id)) continue
    const t0 = performance.now()
    const layers = withChrome(p), grid = { cols: p.grid.cols, rows: p.grid.rows, pitch: p.grid.pitch }
    const hashOf = (ls: ReturnType<typeof layers>) => String(fnv1a(sampleLayers(ls, p.grid, p.style, dot480).map(d => `${d.x.toFixed(2)},${d.y.toFixed(2)},${d.r.toFixed(3)},${d.opacity.toFixed(3)},${d.color}`).join(';')))
    const draw = (f: () => ReturnType<typeof layers>) => { try { return hashOf(f()) } catch (e) { return `throws: ${(e as Error).message}` } }
    // a break, with the page's data as it stands (a held button or key reads 1 there too)
    const breakAt = ({ t, pointers, data, brk }: Step) => {
      try { describe(p, { data, reducedMotion: true }) } catch { /* a card that cannot describe itself still draws */ }
      // the export's frames as `layerSource` asks them (not sampled here: that only costs time)
      for (let i = 0, n = brk === 'full' ? 48 : 12; i < n; i++) try { layers({ t: i / 24, data, pure: true }) } catch { /* a frame that throws keeps nothing either */ }
      draw(() => layers({ t: t - .9, frame: 0, data, grid, pointers, pure: true }))
      if (brk === 'full') draw(() => layers({ t: 2, frame: 0, data, grid, pure: true }))
      draw(() => layers({ t: 0, frame: 0, data, grid, pure: true }))
    }
    const hashes: string[] = []
    let breaks = 0
    seed = 1
    inputScript(p).forEach((step, k) => {
      const { t, pointers, data, pressed, hover } = step
      hashes.push(draw(() => layers({ t, frame: k, grid, pointers, data, ...(pressed && { pressed }), ...(hover && { hover }) })))
      if (!step.brk) return
      // a break draws on its own random numbers: both runs start the stream again after it
      if (broken) breakAt(step)
      seed = 2 + breaks++
    })
    out[id] = hashes
    const ms = performance.now() - t0
    if (ms > 400) slow.push(`${id} ${Math.round(ms)} ms`)
  }
  if (slow.length) console.error(`card-state (${broken ? 'broken' : 'clean'} ${part + 1}/${PARTS}) slow: ${slow.join(', ')}`)
  console.log(JSON.stringify(out))
}

/** Run this file as a child: one run, parsed from its last line. */
function runChild(broken: boolean, part: number): Promise<Run> {
  return new Promise((resolve, reject) => {
    const proc = spawn(process.execPath, ['--import', 'tsx', FILE, '--child', broken ? 'broken' : 'clean', String(part)], { stdio: ['ignore', 'pipe', 'inherit'] })
    let text = ''
    proc.stdout.on('data', (b: Buffer) => { text += b.toString() })
    proc.on('error', reject)
    proc.on('close', code => {
      const last = text.trim().split('\n').pop() ?? ''
      try { if (code !== 0) throw new Error(`exit ${code}`); resolve(JSON.parse(last) as Run) } catch (e) { reject(new Error(`card-state child (${broken ? 'broken' : 'clean'} ${part + 1}/${PARTS}): ${(e as Error).message}`)) }
    })
  })
}

export async function cardStateChecks(assert: Assert): Promise<void> {
  // the callers that draw off the live clock say so: an export's frames and describe()
  const [{ layerSource }, { describe }, { dot480 }] = await Promise.all([import('../../src/export/source'), import('../../src/engine/describe'), import('../../src/engine/theme/tokens')])
  const asked: WidgetContext[] = [], spy = (ctx: WidgetContext) => { asked.push(ctx); return [] }, grid = { cols: 8, rows: 8 }
  layerSource(spy, grid, { shape: 'circle', sizeMin: 0, sizeMax: 1, opacityMode: 'constant' }, dot480).frame(.5)
  describe({ id: 'spy', name: 'Spy', grid, layers: spy }, { reducedMotion: true })
  assert('#565 an export frame and describe() ask the card for a pure draw', asked.length === 2 && asked.every(c => c.pure === true), JSON.stringify(asked.map(c => c.pure)))
  const parts = Array.from({ length: PARTS }, (_, i) => i)
  const runs = await Promise.all(parts.flatMap(i => [runChild(false, i), runChild(true, i)]))
  const clean: Run = Object.assign({}, ...runs.filter((_, k) => k % 2 === 0)), broken: Run = Object.assign({}, ...runs.filter((_, k) => k % 2 === 1))
  const ids = Object.keys(clean), moved: string[] = []
  for (const id of ids) {
    const a = clean[id], b = broken[id] ?? []
    const k = a.findIndex((h, i) => h !== b[i])
    if (k >= 0) moved.push(`${id} (frame ${k})`)
  }
  const only = !!process.env.CARD_STATE_ONLY
  assert(`#565 #570 card state: describe(), exports, X-ray and the GPU probe change no card's live frames, with every held key and control pressed across them (${ids.length} cards and forms)`, (only ? ids.length > 0 : ids.length > 100) && moved.length === 0, moved.join(', ') || `${ids.length} cards`)
}

if (process.argv[2] === '--child') await child(process.argv[3] === 'broken', Number(process.argv[4] ?? 0))
else if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const { checker } = await import('../lib/check')
  const { assert, done } = checker('card state')
  await cardStateChecks(assert)
  done('card state checks passed')
}

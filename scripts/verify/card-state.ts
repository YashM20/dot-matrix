/**
 * Card state (#565): a call to a card's `layers()` that is not a live frame changes nothing. The label's `describe()`,
 * an export and X-ray draw a card off its live clock; a card with state of its own must draw it as it stands.
 *
 * Every card that animates or takes input (and each phone form) runs live frames with a tap held across a break.
 * In the break: `describe()` as the label asks it, a 48-frame export from t = 0, an X-ray frame a second behind and
 * one scrubbed far back, and the host's t = 0 probe for GPU passes. Then live frames again. Every live frame must
 * equal the same run with no break. The two runs go in two fresh Node processes, so module state starts the same.
 * Not a `pnpm verify` group: it takes about 60 s, so CI runs it as its own job ("card state", .github/workflows/ci.yml).
 * Run it with `pnpm exec tsx scripts/verify/card-state.ts`.
 */
import { spawn } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import type { Assert } from '../lib/check'
import type { WidgetContext } from '../../src/widgets/types'

const FILE = fileURLToPath(import.meta.url)
type Run = Record<string, string[]>

/** One run in this process: `broken` puts the break in. Prints the live frames' hashes as JSON on the last line. */
async function child(broken: boolean): Promise<void> {
  const [{ freezeWallClock }, { uniquePresets }, { sampleLayers }, { dot480 }, { describe }, { narrowForm, withChrome }, { fnv1a }] = await Promise.all([
    import('../lib/freeze'), import('../lib/cards'), import('../../src/engine/sampler/gridSampler'), import('../../src/engine/theme/tokens'),
    import('../../src/engine/describe'), import('../../src/widgets/types'), import('../lib/goldenKey'),
  ])
  freezeWallClock()
  // the same random stream in both runs, started again before each card's live frames
  let seed = 1
  Math.random = () => { seed = (Math.imul(seed ^ (seed >>> 15), 0x2c1b3c6d) + 0x6d2b79f5) | 0; return ((seed >>> 0) % 1e9) / 1e9 }
  const out: Run = {}, T0 = 20, DT = 1 / 12, N = 24, BREAK = 10
  const only = process.env.CARD_STATE_ONLY?.split(','), slow: string[] = []
  const cards = uniquePresets().flatMap(p => (p.animated || p.controls ? [{ id: p.id, p }, ...(p.narrow ? [{ id: `${p.id}@narrow`, p: narrowForm(p) }] : [])] : []))
  for (const { id, p } of cards) {
    if (only && !only.includes(id)) continue
    const t0 = performance.now()
    const layers = withChrome(p), grid = { cols: p.grid.cols, rows: p.grid.rows, pitch: p.grid.pitch }, data = { ...p.defaults }
    // two presses: a tap before the break (frames 1 to 3), and one held over it (frames 8 to 13, 0.42 s), each kept a frame as `up`
    const press = (pid: number, x: number, y: number, down: number, up: number, k: number) => {
      if (k < down || k > up + 1) return []
      const tDown = T0 + down * DT, tUp = T0 + up * DT, held = k < up
      return [{ id: pid, x, y, inside: held, down: held, up: !held, tDown, tUp: held ? 0 : tUp, vx: 0, vy: 0, pressure: held ? .5 : 0 }]
    }
    const { cols, rows } = p.grid
    const pointersAt = (k: number) => [...press(1, Math.floor(cols / 2), Math.floor(rows / 2), 1, 3, k), ...press(2, Math.floor(cols / 3), Math.floor(rows * 2 / 3), 8, 13, k)]
    // what the host adds for a held pointer: the control under it is pressed, and a button's value is 1 meanwhile
    const controlAt = (x: number, y: number) => [...(p.controls ?? [])].reverse().find(({ box: [bx, by, bw, bh] }) => x >= bx && x < bx + bw && y >= by && y < by + bh)
    const inputAt = (k: number) => {
      const pointers = pointersAt(k), held = pointers.find(q => q.down), c = held && controlAt(held.x, held.y)
      return { pointers, data: c?.kind === 'button' ? { ...data, [c.key]: 1 } : data, ...(c && { pressed: c.key, hover: c.key }) }
    }
    const hashOf = (ls: ReturnType<typeof layers>) => String(fnv1a(sampleLayers(ls, p.grid, p.style, dot480).map(d => `${d.x.toFixed(2)},${d.y.toFixed(2)},${d.r.toFixed(3)},${d.opacity.toFixed(3)},${d.color}`).join(';')))
    const draw = (f: () => ReturnType<typeof layers>) => { try { return hashOf(f()) } catch (e) { return `throws: ${(e as Error).message}` } }
    // the break: the label's describe(), a 48-frame export from t = 0, X-ray a second behind and scrubbed back, the GPU probe
    // (all with the page's data as it stands: a button held down reads 1 there too)
    const breakAt = (t: number, { pointers, data }: ReturnType<typeof inputAt>) => {
      try { describe(p, { data, reducedMotion: true }) } catch { /* a card that cannot describe itself still draws */ }
      // the export's frames as `layerSource` asks them (not sampled here: that only costs time)
      for (let i = 0; i < 48; i++) try { layers({ t: i / 24, data, pure: true }) } catch { /* a frame that throws keeps nothing either */ }
      draw(() => layers({ t: t - .9, frame: 0, data, grid, pointers, pure: true }))
      draw(() => layers({ t: 2, frame: 0, data, grid, pure: true }))
      draw(() => layers({ t: 0, frame: 0, data, grid, pure: true }))
    }
    const hashes: string[] = []
    seed = 1
    for (let k = 0; k < N; k++) {
      const t = T0 + k * DT, input = inputAt(k)
      hashes.push(draw(() => layers({ t, frame: k, grid, ...input })))
      if (k !== BREAK) continue
      // the break draws on its own random numbers: both runs start the stream again after it
      if (broken) breakAt(t, input)
      seed = 2
    }
    out[id] = hashes
    const ms = performance.now() - t0
    if (ms > 400) slow.push(`${id} ${Math.round(ms)} ms`)
  }
  if (slow.length) console.error(`card-state (${broken ? 'broken' : 'clean'}) slow: ${slow.join(', ')}`)
  console.log(JSON.stringify(out))
}

/** Run this file as a child: one run, parsed from its last line. */
function runChild(broken: boolean): Promise<Run> {
  return new Promise((resolve, reject) => {
    const proc = spawn(process.execPath, ['--import', 'tsx', FILE, '--child', broken ? 'broken' : 'clean'], { stdio: ['ignore', 'pipe', 'inherit'] })
    let text = ''
    proc.stdout.on('data', (b: Buffer) => { text += b.toString() })
    proc.on('error', reject)
    proc.on('close', code => {
      const last = text.trim().split('\n').pop() ?? ''
      try { if (code !== 0) throw new Error(`exit ${code}`); resolve(JSON.parse(last) as Run) } catch (e) { reject(new Error(`card-state child (${broken ? 'broken' : 'clean'}): ${(e as Error).message}`)) }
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
  const [clean, broken] = await Promise.all([runChild(false), runChild(true)])
  const ids = Object.keys(clean), moved: string[] = []
  for (const id of ids) {
    const a = clean[id], b = broken[id] ?? []
    const k = a.findIndex((h, i) => h !== b[i])
    if (k >= 0) moved.push(`${id} (frame ${k})`)
  }
  assert(`#565 card state: describe(), a 48-frame export, X-ray and the GPU probe change no card's live frames (${ids.length} cards and forms)`, ids.length > 100 && moved.length === 0, moved.join(', ') || `${ids.length} cards`)
}

if (process.argv[2] === '--child') await child(process.argv[3] === 'broken')
else if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const { checker } = await import('../lib/check')
  const { assert, done } = checker('card state')
  await cardStateChecks(assert)
  done('card state checks passed')
}

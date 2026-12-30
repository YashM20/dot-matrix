/**
 * POND cards' own CPU cost in Node (#936), for a site tree at `<root>`: each card in a process of its own (cold module
 * state), `RUNS` times. Per card: building its scene (`prepare` returning the runner), the warm-up (slices, steps, CPU,
 * the longest slice), the first live frame at board time `T` (the steps it replays), and the frames after it.
 *
 *   tsx scripts/site/pond-cost.ts <root> [--runs 5] [--t 2,4] [--cards pond-flow,...]
 *   tsx scripts/site/pond-cost.ts <root> --one <id> <T>        (one cold measurement, a JSON line)
 */
import { execFileSync } from 'node:child_process'
import { appendFileSync, mkdirSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

const argv = process.argv.slice(2)
const opt = (n: string) => { const i = argv.indexOf(`--${n}`); return i >= 0 ? argv[i + 1] : undefined }
const ROOT = resolve(argv[0])

if (argv.includes('--one')) {
  const id = opt('one')!, T = Number(argv[argv.indexOf('--one') + 2])
  const mod = await import(pathToFileURL(join(ROOT, 'src/widgets/boards/pond/index.ts')).href)
  const card = mod.pondBoard.find((p: { id: string }) => p.id === id)
  const probe = mod.pondProbe?.[id.replace('pond-', '')] as { world?: { sim: { stepsTaken: number } } } | undefined
  const steps = () => probe?.world?.sim.stepsTaken ?? 0
  const data = { ...(card.defaults ?? {}) }, now = () => performance.now()
  let a = now()
  const run = card.prepare?.(data, false, () => T) as ({ step: () => boolean } | undefined)
  const make = now() - a, s0 = steps()
  let slices = 0, worst = 0, warm = 0
  if (run) for (;;) { a = now(); const more = run.step(); const d = now() - a; warm += d; worst = Math.max(worst, d); slices++; if (!more) break }
  const s1 = steps(), fps = card.fps ?? 12
  const frame = (t: number) => { const b = now(); card.layers({ t, frame: Math.round(t * fps), data, grid: card.grid }); return now() - b }
  const first = frame(T), s2 = steps(), next: number[] = []
  for (let i = 1; i <= 36; i++) next.push(frame(T + i / fps))
  next.sort((x, y) => x - y)
  console.log(JSON.stringify({ id, T, make, slices, warmSteps: s1 - s0, warm, worst, firstSteps: s2 - s1, first, frame: next[18], frameP90: next[32], fps }))
  process.exit(0)
}

const RUNS = Number(opt('runs') ?? 5), TS = (opt('t') ?? '2,4').split(',').map(Number)
const CARDS = (opt('cards') ?? 'pond-turing,pond-murmur,pond-flow,pond-terrarium,pond-slime,pond-fireflies,pond-marble,pond-koi,pond-jelly,pond-plankton').split(',')
const me = fileURLToPath(import.meta.url)
const med = (xs: number[]) => { const s = [...xs].sort((a, b) => a - b); return s[Math.floor((s.length - 1) / 2)] }
const rows: Record<string, number | string>[] = []
const lines = [`### POND cards' own cost at 1x in Node (#936): ${ROOT}`, '', '| card | T | build | warm-up steps | warm-up ms | slices | longest slice | first frame steps | first frame ms | frame | frame p90 | fps |', '|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|']
for (const id of CARDS) for (const T of TS) {
  const runs: Record<string, number>[] = []
  for (let r = 0; r < RUNS; r++) {
    try { runs.push(JSON.parse(execFileSync(process.execPath, [...process.execArgv, me, ROOT, '--one', id, String(T)], { encoding: 'utf8' }).trim().split('\n').pop()!)) } catch (e) { console.log(id, (e as Error).message.slice(0, 300)) }
  }
  if (!runs.length) continue
  const m = (k: string) => +med(runs.map(x => x[k])).toFixed(1)
  const row = { id, T, make: m('make'), warmSteps: m('warmSteps'), warm: m('warm'), slices: m('slices'), worst: m('worst'), firstSteps: m('firstSteps'), first: m('first'), frame: m('frame'), frameP90: m('frameP90'), fps: m('fps') }
  rows.push(row)
  lines.push(`| ${id} | ${T} | ${row.make} | ${row.warmSteps} | ${row.warm} | ${row.slices} | ${row.worst} | ${row.firstSteps} | ${row.first} | ${row.frame} | ${row.frameP90} | ${row.fps} |`)
}
const md = lines.join('\n')
console.log(md)
if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, md + '\n')
mkdirSync('.snapshots/first-dots', { recursive: true })
const tag = opt('tag') ?? 'cost'
writeFileSync(`.snapshots/first-dots/${tag}.json`, JSON.stringify(rows, null, 1))
writeFileSync(`.snapshots/first-dots/${tag}.md`, md)

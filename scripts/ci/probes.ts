/**
 * The browser probes as CI shards (.github/workflows/probes.yml); the table of probes is scripts/ci/probe-list.ts.
 * Both full and partial runs pack picked probes into balanced shards via `packShards` (`--matrix` and `--shard` must
 * receive the same `--only`, `--repeat` and `$PROBE_CONCURRENCY`).
 * `--only` accepts both individual probe names and logical `group` aliases (e.g. `mobile-boards`, `csp`, `a11y`).
 * `--repeat N` (`$PROBE_REPEAT`, the dispatch's `repeat`) runs each picked probe N times, packed by `secs × N`; a probe
 * whose N runs would pass 40 minutes is refused (exit 2) before any shard starts.
 *
 * Non-exclusive shards run up to `PROBE_CONCURRENCY` (default 2 on ≥ 4-core machines) probes concurrently with
 * weight-aware slot scheduling and ephemeral ports (`DOT_EPHEMERAL_PORT=1`), buffering output per probe so logs stay
 * grouped and readable. Timing-sensitive (`exclusive`) shards always run one probe at a time. Probes that take a base
 * URL share one fast in-process static server of `dist/` on port 4317.
 *
 *   npx tsx scripts/ci/probes.ts --shard 2 [--only browse,a11y|all]   run shard 2 (only the named probes in it)
 *   npx tsx scripts/ci/probes.ts --only browse,a11y                   run the named probes, any shard
 *   npx tsx scripts/ci/probes.ts --only workshop --repeat 20          run each picked probe 20 times (a flake hunt, #523)
 *   npx tsx scripts/ci/probes.ts --matrix [--only browse,a11y|all]    print the shards with work, as JSON: [1,3]
 *   npx tsx scripts/ci/probes.ts --list                               print the table and shard plan
 *
 * Needs `dist/` (vite build) and Chrome ($CHROME or the usual paths). Exit 1 when a probe fails, 2 on a bad name.
 */
import { spawn } from 'node:child_process'
import { appendFileSync, rmSync } from 'node:fs'
import { availableParallelism } from 'node:os'
import { delimiter, resolve as absolute } from 'node:path'
import { findChrome, serveDist } from '../lib/cdp'
import { startChrome } from '../lib/chrome'
import { DEFAULT_CONCURRENCY, packShards, PROBES, resolveProbes, shardWallSecs, type Probe } from './probe-list'

const BASE = 'http://localhost:4317/'
/** A hung probe fails here instead of holding its shard to the job timeout (15 minutes). */
const TIMEOUT_MIN = 5

const argv = process.argv.slice(2)
const opt = (f: string) => { const i = argv.indexOf(f); return i >= 0 ? argv[i + 1] : undefined }
const onlyArg = (opt('--only') ?? 'all').trim()
const only = onlyArg === '' || onlyArg === 'all' ? undefined : onlyArg === 'none' ? [] : onlyArg.split(',').map(s => s.trim()).filter(Boolean)
const resolved = only ? resolveProbes(only) : { probes: PROBES.filter(p => !p.onDemand), unknown: [] as string[] }
if (resolved.unknown.length) { console.error(`unknown probe(s): ${resolved.unknown.join(', ')}`); process.exit(2) }
const shard = opt('--shard') ? Number(opt('--shard')) : undefined
/** Runs of each picked probe (`--repeat`, or `$PROBE_REPEAT` from the dispatch's `repeat` input): a flake shows as failed runs. */
const repeat = Math.max(1, Math.min(50, Math.floor(Number(opt('--repeat') ?? process.env.PROBE_REPEAT) || 1)))
/** A repeated probe's usual time may fill at most this much of a shard (the dispatch job allows 45 minutes). */
const REPEAT_MAX_MIN = 40
const chosen = resolved.probes
const tooLong = chosen.filter(p => p.secs * repeat > REPEAT_MAX_MIN * 60)
if (tooLong.length) { console.error(`--repeat ${repeat} is too long: ${tooLong.map(p => `${p.name} (${Math.round(p.secs * repeat / 60)} min)`).join(', ')} past ${REPEAT_MAX_MIN} min a shard. Repeat fewer probes, or fewer times.`); process.exit(2) }
const planConc = Math.max(1, Math.floor(Number(process.env.PROBE_CONCURRENCY) || DEFAULT_CONCURRENCY))
const packed = packShards(chosen, repeat, planConc)
const shardOf = (p: Probe) => packed.get(p.name) ?? 1
const picked = chosen.filter(p => shard === undefined || shardOf(p) === shard)

if (argv.includes('--list')) {
  for (const p of chosen) {
    const tag = p.exclusive ? 'excl' : p.weight && p.weight > 1 ? `w${p.weight}  ` : '    '
    console.log(`${String(shardOf(p)).padStart(2)}  ${String(p.secs).padStart(3)} s  ${tag}  ${p.name.padEnd(24)} ${p.args.join(' ')}`)
  }
  const byShard = new Map<number, Probe[]>()
  for (const p of chosen) { const s = shardOf(p); byShard.set(s, [...(byShard.get(s) ?? []), p]) }
  console.log('\nShard plan:')
  for (const [s, ps] of [...byShard].sort((a, b) => a[0] - b[0])) {
    const excl = ps.some(p => p.exclusive)
    const est = shardWallSecs(ps, repeat, excl ? 1 : planConc)
    console.log(`  shard ${String(s).padStart(2)} (${excl ? 'excl' : `x${planConc}  `}): ~${String(est).padStart(3)} s  [${ps.map(p => p.name).join(', ')}]`)
  }
  process.exit(0)
}
if (argv.includes('--matrix')) { console.log(JSON.stringify([...new Set(picked.map(shardOf))].sort((a, b) => a - b))); process.exit(0) }
if (!picked.length) { console.log('no probes picked'); process.exit(0) }

const gh = !!process.env.GITHUB_ACTIONS
const exclusive = picked.some(p => p.exclusive)
const runnerConc = exclusive ? 1 : Math.max(1, Math.min(planConc, availableParallelism() >= 4 || gh ? planConc : 1))
const sub = (s: string) => s.replace('$BASE', BASE).replace('$HOST', BASE.replace(/\/$/, ''))
const server = picked.some(p => [...p.args, ...Object.values(p.env ?? {})].some(a => a.startsWith('$'))) ? await serveDist(4317) : undefined
const tsx = process.platform === 'win32' ? 'node_modules/.bin/tsx.cmd' : 'node_modules/.bin/tsx'
const rows: { name: string; ok: boolean; secs: number }[] = []

/** Pull Chrome into the OS page cache once before launching parallel workers on a fresh CI runner. */
async function warmChrome() {
  if (!gh || picked.every(p => p.name === 'gates')) return
  const chrome = findChrome()
  if (!chrome) return
  const t0 = performance.now()
  try {
    const { proc, profile } = await startChrome(chrome, [...(process.env.CHROME_FLAGS?.split(' ').filter(Boolean) ?? []), 'about:blank'], 'dot-warm-', { deadline: false })
    console.log(`chrome-warm: ${chrome} opened its DevTools port in ${((performance.now() - t0) / 1000).toFixed(1)} s`)
    proc.kill()
    await new Promise(r => setTimeout(r, 200))
    try { rmSync(profile, { recursive: true, force: true }) } catch { /* Chrome may still hold files */ }
  } catch (e) {
    console.log(`::warning title=chrome-warm::${(e as Error).message.split('\n')[0]}`)
  }
}

/** Kill a child process group cleanly (never kills sibling concurrent probes). */
const killGroup = (pid: number | undefined, child: ReturnType<typeof spawn>) => {
  if (pid && process.platform !== 'win32') { try { process.kill(-pid, 'SIGKILL') } catch { /* exited */ } }
  else { try { child.kill('SIGKILL') } catch { /* exited */ } }
}

/** One probe as a child; resolves with its exit code and buffered output (when concurrent). */
const runProbe = (p: Probe, buffered: boolean) => new Promise<{ code: number | null; out: string; timedOut: boolean }>(resolve => {
  const outerMin = p.timeoutMin ?? TIMEOUT_MIN
  const outerMaxS = outerMin * 60 - 15
  // Keep every probe's global deadline above its own clearer internal waits (60 s waits, 120 s wallpaper/light waits, LIFE_BROWSER_TIMEOUT_S)
  const lifeFloorS = Number(p.env?.LIFE_BROWSER_TIMEOUT_S) ? Number(p.env!.LIFE_BROWSER_TIMEOUT_S) + 15 : 0
  const defaultDeadlineS = Math.max(75, lifeFloorS, Math.min(outerMaxS, Math.ceil(p.secs * 3) + 30))
  const overrideRaw = process.env.DOT_PROBE_DEADLINE_S ?? p.env?.DOT_PROBE_DEADLINE_S
  const disabled = overrideRaw === '0'
  const overrideS = overrideRaw !== undefined && overrideRaw !== '' ? Number(overrideRaw) : NaN
  const deadlineS = disabled ? 0 : (Number.isFinite(overrideS) && overrideS > 0 ? overrideS : defaultDeadlineS)
  // pnpm keeps the bins of indirect deps (esbuild, which webgl.ts and squares-browser.ts call) in a hidden folder
  const env = {
    ...process.env,
    PATH: `${absolute('node_modules/.pnpm/node_modules/.bin')}${delimiter}${process.env.PATH}`,
    ...(buffered ? { DOT_EPHEMERAL_PORT: '1' } : {}),
    ...Object.fromEntries(Object.entries(p.env ?? {}).map(([k, v]) => [k, sub(v)])),
    DOT_PROBE_CHILD: '1',
    DOT_PROBE_DEADLINE_S: String(deadlineS),
  }
  const detached = process.platform !== 'win32'
  const child = spawn(tsx, p.args.map(sub), { stdio: buffered ? ['ignore', 'pipe', 'pipe'] : 'inherit', env, detached, shell: process.platform === 'win32' })
  let out = '', timedOut = false
  if (buffered) {
    child.stdout?.on('data', (b: Buffer) => { out += b.toString() })
    child.stderr?.on('data', (b: Buffer) => { out += b.toString() })
  }
  // hard backstop 15 s after the child's own in-process deadline (or outerMin when DOT_PROBE_DEADLINE_S=0)
  const killAfterS = deadlineS > 0 ? deadlineS + 15 : outerMin * 60
  const timer = setTimeout(() => {
    timedOut = true
    const msg = `${p.name}: killed by runner backstop after ${killAfterS} s${deadlineS > 0 ? ` (in-process deadline ${deadlineS} s)` : ''}\n`
    if (buffered) out += msg; else process.stdout.write(msg)
    killGroup(child.pid, child)
  }, killAfterS * 1000)
  child.on('close', code => {
    clearTimeout(timer)
    // ensure no stray Chrome or preview process from this probe lingers after it exits
    killGroup(child.pid, child)
    resolve({ code, out, timedOut })
  })
})

const tShard = Date.now()
try {
  await warmChrome()
  const queue = picked.flatMap(p => Array<Probe>(repeat).fill(p)).sort((a, b) => b.secs - a.secs || a.name.localeCompare(b.name))
  if (runnerConc <= 1) {
    for (const p of queue) {
      console.log(gh ? `::group::${p.name}` : `\n── ${p.name} ──`)
      const t = Date.now()
      const { code } = await runProbe(p, false)
      const secs = Math.round((Date.now() - t) / 1000)
      rows.push({ name: p.name, ok: code === 0, secs })
      if (gh) console.log('::endgroup::')
      console.log(`${code === 0 ? 'PASS' : 'FAIL'} ${p.name} (${secs} s, exit ${code})`)
      if (gh && code !== 0) console.log(`::error title=probe ${p.name}::${p.name} failed (exit ${code})`)
    }
  } else {
    console.log(`Running ${queue.length} probe(s) with concurrency ${runnerConc}`)
    let used = 0
    const pending = [...queue]
    await new Promise<void>(doneAll => {
      let active = 0
      const kick = () => {
        while (pending.length) {
          const idx = pending.findIndex(p => used + Math.min(runnerConc, p.weight ?? 1) <= runnerConc)
          if (idx < 0) break
          const p = pending.splice(idx, 1)[0]
          const w = Math.min(runnerConc, p.weight ?? 1)
          used += w
          active++
          const t = Date.now()
          void runProbe(p, true).then(({ code, out }) => {
            const secs = Math.round((Date.now() - t) / 1000)
            rows.push({ name: p.name, ok: code === 0, secs })
            console.log(gh ? `::group::${p.name} (${secs} s)` : `\n── ${p.name} (${secs} s) ──`)
            if (out) process.stdout.write(out.endsWith('\n') ? out : `${out}\n`)
            if (gh) console.log('::endgroup::')
            console.log(`${code === 0 ? 'PASS' : 'FAIL'} ${p.name} (${secs} s, exit ${code})`)
            if (gh && code !== 0) console.log(`::error title=probe ${p.name}::${p.name} failed (exit ${code})`)
            used -= w
            active--
            kick()
            if (active === 0 && pending.length === 0) doneAll()
          })
        }
        if (active === 0 && pending.length === 0) doneAll()
      }
      kick()
    })
  }
} finally {
  server?.stop()
}

const wall = Math.round((Date.now() - tShard) / 1000)
if (repeat > 1) for (const p of picked) { const mine = rows.filter(r => r.name === p.name); console.log(`${p.name}: ${mine.filter(r => r.ok).length} of ${mine.length} runs passed`) }
const table = ['| probe | result | seconds |', '| --- | --- | ---: |', ...rows.map(r => `| ${r.name} | ${r.ok ? 'pass' : '**FAIL**'} | ${r.secs} |`)].join('\n')
console.log(`\n${table}\nShard wall: ${wall} s (concurrency ${runnerConc})`)
if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, `### Probes${shard ? `, shard ${shard}` : ''} (${wall} s wall, x${runnerConc})\n\n${table}\n\n`)
process.exit(rows.every(r => r.ok) ? 0 : 1)

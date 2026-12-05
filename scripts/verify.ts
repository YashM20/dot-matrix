/**
 * Programmatic acceptance harness, framework-free, runs headless.
 * Run: pnpm verify   (or: pnpm exec tsx scripts/verify.ts)
 *
 * The checks are named groups (scripts/verify/groups.ts). By default they run in a pool of worker processes, one per
 * core up to 4 (#544): each worker takes the next group, buffers its output and hands it back, so the log reads one
 * group at a time. The run fails on any failed check, on a group that throws and on a worker that dies, and it counts
 * the groups at the end, so a lost group fails the run too.
 *   --jobs 1        everything in this process, in list order (the old serial run)
 *   --jobs <n>      n workers (also VERIFY_JOBS)
 *   --only <a,b>    only the named groups (names in scripts/verify/groups.ts)
 *   --shard <k/n>   part k of n: the groups split by their `ms` cost, dearest first onto the lightest part, so every
 *                   group lands in exactly one part (CI runs two parts on two runners)
 */
import { fork, type ChildProcess } from 'node:child_process'
import { availableParallelism } from 'node:os'
import { fileURLToPath } from 'node:url'
import { checker, isTiming, strictTiming, type Assert } from './lib/check'
import { groups, type Group } from './verify/groups'

type Result = { i: number; ms: number; out: string; failures: number; misses: number }
type FromWorker = { ready: true } | Result

const arg = (name: string) => { const i = process.argv.indexOf(name); return i < 0 ? undefined : process.argv[i + 1] }

/** An assert that prints like checker()'s and counts this group's failures and timing misses. */
function counting() {
  const base = checker().assert
  const tally = { failures: 0, misses: 0 }
  const assert: Assert = (name, cond, detail) => {
    if (!cond) { if (!strictTiming && isTiming(name)) tally.misses++; else tally.failures++ }
    base(name, cond, detail)
  }
  return { assert, tally }
}

/** Runs one group; a throw fails it through `assert`, so the serial and the pooled run count it the same way. */
async function runGroup(g: Group, assert: Assert) {
  try { await g.run(assert) } catch (e) {
    assert(`${g.name}: the group runs to its end`, false, `threw ${e instanceof Error ? e.stack ?? e.message : String(e)}`)
  }
}

/** A worker: runs the groups the parent sends, one at a time, with stdout and stderr captured per group. */
async function worker() {
  let buf = ''
  const capture = (chunk: unknown) => { buf += typeof chunk === 'string' ? chunk : Buffer.from(chunk as Uint8Array).toString(); return true }
  const out = process.stdout.write.bind(process.stdout), err = process.stderr.write.bind(process.stderr)
  process.stdout.write = ((c: unknown, ...rest: unknown[]) => { capture(c); const cb = rest.find(r => typeof r === 'function') as (() => void) | undefined; cb?.(); return true }) as typeof process.stdout.write
  process.stderr.write = process.stdout.write as typeof process.stderr.write
  const queue: number[] = []
  let wake: (() => void) | undefined
  process.on('message', (m: { i?: number; stop?: true }) => {
    queue.push(m.stop ? -1 : m.i!)
    wake?.()
  })
  process.send!({ ready: true })
  for (;;) {
    if (!queue.length) await new Promise<void>(r => { wake = r })
    const i = queue.shift()!
    if (i < 0) break
    buf = ''
    const { assert, tally } = counting()
    const t0 = performance.now()
    await runGroup(groups[i], assert)
    const r: Result = { i, ms: performance.now() - t0, out: buf, failures: tally.failures, misses: tally.misses }
    await new Promise<void>(res => process.send!(r, () => res()))
  }
  process.stdout.write = out; process.stderr.write = err
  process.exit(0)
}

/** Each group's part (0..n-1): dearest first, each onto the part with the least cost so far. The same on every runner. */
function shardOf(picked: number[], n: number): Map<number, number> {
  const cost = (i: number) => groups[i].ms ?? 1000, load = Array<number>(n).fill(0), of = new Map<number, number>()
  for (const i of [...picked].sort((a, b) => cost(b) - cost(a) || a - b)) {
    const p = load.indexOf(Math.min(...load))
    of.set(i, p); load[p] += cost(i)
  }
  return of
}

/** The serial run: every picked group in this process, in list order. */
async function serial(picked: number[]) {
  const { assert, done } = checker()
  for (const i of picked) await runGroup(groups[i], assert)
  done('All acceptance checks passed')
}

async function pool(picked: number[], jobs: number) {
  const t0 = performance.now()
  // dearest groups first, then list order: a long group never starts last
  const todo = [...picked].sort((a, b) => (groups[b].ms ?? 0) - (groups[a].ms ?? 0) || a - b)
  const results = new Map<number, Result>(), lost: string[] = [], perWorker: number[] = []
  const self = fileURLToPath(import.meta.url)
  await Promise.all(Array.from({ length: Math.min(jobs, todo.length) }, (_, w) => new Promise<void>(resolve => {
    const child: ChildProcess = fork(self, ['--worker'], { execArgv: process.execArgv })
    let current = -1
    perWorker[w] = 0
    const next = () => {
      const i = todo.shift()
      if (i === undefined) { current = -1; child.send({ stop: true }); return }
      current = i; child.send({ i })
    }
    child.on('message', (m: FromWorker) => {
      if ('ready' in m) { next(); return }
      results.set(m.i, m); perWorker[w] += m.ms
      const g = groups[m.i]
      process.stdout.write(`\n── ${g.name} (${(m.ms / 1000).toFixed(1)} s, worker ${w + 1})\n${m.out}`)
      next()
    })
    child.on('exit', code => {
      if (current >= 0 || code !== 0) lost.push(`worker ${w + 1} exited with ${code}${current >= 0 ? ` while running ${groups[current].name}` : ''}`)
      resolve()
    })
    // a worker that can't start (a process limit) may never exit: record it, and its groups end up with no result
    child.on('error', e => { lost.push(`worker ${w + 1}: ${e.message}`); resolve() })
  })))
  const missing = picked.filter(i => !results.has(i)).map(i => groups[i].name)
  const all = [...results.values()]
  const failures = all.reduce((s, r) => s + r.failures, 0), misses = all.reduce((s, r) => s + r.misses, 0)
  const slow = all.sort((a, b) => b.ms - a.ms).slice(0, 8).map(r => `${groups[r.i].name} ${(r.ms / 1000).toFixed(1)} s`)
  console.log(`\nverify: ${results.size}/${picked.length} groups on ${perWorker.length} workers in ${((performance.now() - t0) / 1000).toFixed(1)} s (busy ${perWorker.map(ms => (ms / 1000).toFixed(0)).join(' / ')} s); slowest: ${slow.join(', ')}`)
  if (misses) console.warn(`${misses} timing budget(s) over (not enforced; DOT_TIMING=strict enforces them)`)
  for (const l of lost) console.error(`✗ ${l}`)
  if (missing.length) console.error(`✗ groups with no result: ${missing.join(', ')}`)
  const failedGroups = all.filter(r => r.failures).map(r => groups[r.i].name)
  if (failures || lost.length || missing.length) {
    console.error(`\n${failures} check(s) failed${failedGroups.length ? ` in ${failedGroups.join(', ')}` : ''}`)
    process.exitCode = 1 // not exit(): a piped stdout may still hold the failed groups' output
    return
  }
  console.log('\nAll acceptance checks passed')
}

if (process.argv.includes('--worker')) await worker()
else {
  const only = arg('--only')?.split(',').map(s => s.trim()).filter(Boolean)
  if (process.argv.includes('--only') && !only?.length) { console.error('verify: --only takes group names'); process.exit(1) }
  const unknown = only?.filter(n => !groups.some(g => g.name === n)) ?? []
  if (unknown.length) { console.error(`verify: no group named ${unknown.join(', ')}`); process.exit(1) }
  let picked = groups.flatMap((g, i) => (!only || only.includes(g.name) ? [i] : []))
  const shard = arg('--shard')
  if (shard !== undefined) {
    const [k, n] = shard.split('/').map(Number)
    if (!(Number.isInteger(k) && Number.isInteger(n) && k >= 1 && k <= n)) { console.error('verify: --shard takes k/n with 1 ≤ k ≤ n'); process.exit(1) }
    const of = shardOf(picked, n)
    console.log(`verify: part ${k}/${n}, ${picked.filter(i => of.get(i) === k - 1).length} of ${picked.length} groups`)
    picked = picked.filter(i => of.get(i) === k - 1)
  }
  const jobs = Number(arg('--jobs') ?? process.env.VERIFY_JOBS ?? Math.min(4, availableParallelism()))
  if (!(jobs >= 1)) { console.error('verify: --jobs takes a number ≥ 1'); process.exit(1) }
  if (jobs === 1) await serial(picked)
  else await pool(picked, jobs)
}

/**
 * Programmatic acceptance harness, framework-free, runs headless.
 * Run: pnpm verify   (or: pnpm exec tsx scripts/verify.ts)
 *
 * The checks are named groups (scripts/verify/groups.ts). By default they run in a pool of worker processes, one per
 * core up to 4 (#544): each worker takes the next group, buffers its output and hands it back, so the log reads one
 * group at a time. The groups with a wall-clock check (`timing` in groups.ts) run after the others, one at a time with
 * nothing else running, so their times are an idle runner's. The run fails on any failed check, on a group that
 * throws, on a worker that dies, and on a timing check in a group without the mark; it counts the groups at the end,
 * so a lost group fails the run too.
 *   --jobs 1        everything in this process, in list order (the old serial run)
 *   --jobs <n>      n workers (also VERIFY_JOBS)
 *   --only <a,b>    only the named groups (names in scripts/verify/groups.ts)
 *   --shard <k/n>   part k of n: the groups split by their `ms` cost, dearest first onto the lightest part, so every
 *                   group lands in exactly one part (CI runs three parts on three runners)
 *   --base <ref>    skip the groups that none of `git diff <ref>...HEAD` can reach (scripts/verify/select.ts, #561);
 *                   a PR's CI passes HEAD^1. Applied after --shard, so a group stays in the same part. If the diff
 *                   can't be read, every group runs. Under GitHub Actions it writes `skipped=<n>` to the step's
 *                   outputs (0 without --base), which the gate reads before it records the tree as passed
 */
import { fork, type ChildProcess } from 'node:child_process'
import { appendFileSync } from 'node:fs'
import { availableParallelism } from 'node:os'
import { fileURLToPath } from 'node:url'
import { checker, isTiming, strictTiming, type Assert } from './lib/check'
import { groups, type Group } from './verify/groups'

type Result = { i: number; ms: number; out: string; failures: number; misses: number; timed: number }
type FromWorker = { ready: true } | Result

const arg = (name: string) => { const i = process.argv.indexOf(name); return i < 0 ? undefined : process.argv[i + 1] }

/** An assert that prints like checker()'s and counts this group's failures, timing misses and timing checks. */
function counting() {
  const base = checker().assert
  const tally = { failures: 0, misses: 0, timed: 0 }
  const assert: Assert = (name, cond, detail) => {
    if (isTiming(name)) tally.timed++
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
    const r: Result = { i, ms: performance.now() - t0, out: buf, failures: tally.failures, misses: tally.misses, timed: tally.timed }
    await new Promise<void>(res => process.send!(r, () => res()))
  }
  process.stdout.write = out; process.stderr.write = err
  process.exit(0)
}

/** A group's cost for `--shard`: a timing group runs alone, the others run 4 at a time (their `ms` is with 4 busy). */
const costOf = (i: number) => (groups[i].ms ?? 1000) / (groups[i].timing ? 1 : 4)

/** Each group's part (0..n-1): dearest first, each onto the part with the least cost so far. The same on every runner. */
function shardOf(picked: number[], n: number): Map<number, number> {
  const load = Array<number>(n).fill(0), of = new Map<number, number>()
  for (const i of [...picked].sort((a, b) => costOf(b) - costOf(a) || a - b)) {
    const p = load.indexOf(Math.min(...load))
    of.set(i, p); load[p] += costOf(i)
  }
  return of
}

/** The serial run: every picked group in this process, in list order. */
async function serial(picked: number[]) {
  const { assert, done } = checker()
  for (const i of picked) await runGroup(groups[i], assert)
  done('All acceptance checks passed')
}

type Pool = { results: Map<number, Result>; lost: string[]; busy: number[] }

/** Runs `todo` in order on `jobs` new workers, numbered after the pool's earlier ones; each group's output prints whole. */
function workers(todo: number[], jobs: number, s: Pool) {
  const self = fileURLToPath(import.meta.url), queue = [...todo], first = s.busy.length
  return Promise.all(Array.from({ length: Math.min(jobs, queue.length) }, (_, k) => new Promise<void>(resolve => {
    const w = first + k, child: ChildProcess = fork(self, ['--worker'], { execArgv: process.execArgv })
    let current = -1
    s.busy[w] = 0
    const next = () => {
      const i = queue.shift()
      if (i === undefined) { current = -1; child.send({ stop: true }); return }
      current = i; child.send({ i })
    }
    child.on('message', (m: FromWorker) => {
      if ('ready' in m) { next(); return }
      s.results.set(m.i, m); s.busy[w] += m.ms
      process.stdout.write(`\n── ${groups[m.i].name} (${(m.ms / 1000).toFixed(1)} s, worker ${w + 1})\n${m.out}`)
      next()
    })
    child.on('exit', code => {
      if (current >= 0 || code !== 0) s.lost.push(`worker ${w + 1} exited with ${code}${current >= 0 ? ` while running ${groups[current].name}` : ''}`)
      resolve()
    })
    // a worker that can't start (a process limit) may never exit: record it, and its groups end up with no result
    child.on('error', e => { s.lost.push(`worker ${w + 1}: ${e.message}`); resolve() })
  })))
}

async function pool(picked: number[], jobs: number) {
  const t0 = performance.now(), s: Pool = { results: new Map(), lost: [], busy: [] }
  // dearest groups first, then list order: a long group never starts last
  const dear = (a: number, b: number) => (groups[b].ms ?? 0) - (groups[a].ms ?? 0) || a - b
  const shared = picked.filter(i => !groups[i].timing).sort(dear), alone = picked.filter(i => groups[i].timing).sort(dear)
  await workers(shared, jobs, s)
  const t1 = performance.now()
  // then the groups with wall-clock checks, one at a time with nothing else running (#544)
  await workers(alone, 1, s)
  const sec = (ms: number) => (ms / 1000).toFixed(1)
  const missing = picked.filter(i => !s.results.has(i)).map(i => groups[i].name)
  const all = [...s.results.values()]
  const failures = all.reduce((n, r) => n + r.failures, 0), misses = all.reduce((n, r) => n + r.misses, 0)
  const unmarked = all.filter(r => r.timed && !groups[r.i].timing).map(r => groups[r.i].name)
  const slow = all.sort((a, b) => b.ms - a.ms).slice(0, 8).map(r => `${groups[r.i].name} ${sec(r.ms)} s`)
  console.log(`\nverify: ${s.results.size}/${picked.length} groups: ${shared.length} on ${Math.min(jobs, shared.length)} workers in ${sec(t1 - t0)} s, then ${alone.length} with timing checks alone in ${sec(performance.now() - t1)} s (busy ${s.busy.map(ms => (ms / 1000).toFixed(0)).join(' / ')} s); slowest: ${slow.join(', ')}`)
  if (misses) console.warn(`${misses} timing budget(s) over (not enforced; DOT_TIMING=strict enforces them)`)
  for (const l of s.lost) console.error(`✗ ${l}`)
  if (missing.length) console.error(`✗ groups with no result: ${missing.join(', ')}`)
  if (unmarked.length) console.error(`✗ timing checks in a group that shares the runner: ${unmarked.join(', ')} (mark it timing: true in scripts/verify/groups.ts)`)
  const failedGroups = all.filter(r => r.failures).map(r => groups[r.i].name)
  if (failures || s.lost.length || missing.length || unmarked.length) {
    console.error(failures ? `\n${failures} check(s) failed in ${failedGroups.join(', ')}` : '\nverify failed (the ✗ lines above)')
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
  const base = arg('--base')
  let skips = 0
  if (process.argv.includes('--base') && !base) { console.error('verify: --base takes a git ref'); process.exit(1) }
  if (base) {
    const { changedSince, select } = await import('./verify/select')
    const changed = changedSince(base)
    if (!changed) console.log(`verify: can't read the diff against ${base}, so every group runs`)
    else {
      const picks = select(groups, changed)
      const skipped = picked.filter(i => !picks[i].run)
      for (const i of skipped) console.log(`○ ${groups[i].name}: skipped, ${picks[i].why}`)
      console.log(`verify: ${changed.length} file(s) changed against ${base}: ${picked.length - skipped.length} group(s) run, ${skipped.length} skipped`)
      picked = picked.filter(i => picks[i].run)
      skips = skipped.length
    }
  }
  // CI reads this: a PR run records its tree as passed for main (#562) only when no part skipped a group
  if (process.env.GITHUB_OUTPUT) appendFileSync(process.env.GITHUB_OUTPUT, `skipped=${skips}\n`)
  const jobs = Number(arg('--jobs') ?? process.env.VERIFY_JOBS ?? Math.min(4, availableParallelism()))
  if (!(jobs >= 1)) { console.error('verify: --jobs takes a number ≥ 1'); process.exit(1) }
  if (jobs === 1) await serial(picked)
  else await pool(picked, jobs)
}

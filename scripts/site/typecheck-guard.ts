/**
 * Typecheck guard (#544). The root typecheck is tsrs, a beta compiler. A tsrs that crashes quietly, skips the
 * project references or stops reporting errors would let broken types pass `pnpm typecheck` with exit 0. This runs
 * the same `tsrs -b --fast` on a tiny fixture with one planted error (scripts/site/typecheck-guard/: planted.ts
 * passes a string to a function in lib.ts that wants a number) and checks:
 *  - tsrs exits non-zero;
 *  - it reports TS2345 on planted.ts line 5, so the error crossed a module import;
 *  - that's the only error, so a tsrs that flags everything can't pass either.
 * The fixture sits outside every root tsconfig, so the root check never sees the planted error.
 *
 *   pnpm exec tsx scripts/site/typecheck-guard.ts   → exit 1 on a failure (runs in `pnpm typecheck`)
 */
import { spawnSync } from 'node:child_process'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { checker } from '../lib/check'

const HERE = dirname(fileURLToPath(import.meta.url))
const ROOT = join(HERE, '..', '..')
const TSRS = join(ROOT, 'node_modules', 'tsrs', 'bin', 'tsrs')
const FIXTURE = join(HERE, 'typecheck-guard')

const run = spawnSync(process.execPath, [TSRS, '-b', '--fast', FIXTURE, '--pretty', 'false'], { cwd: ROOT, encoding: 'utf8' })
const out = `${run.stdout ?? ''}${run.stderr ?? ''}`
const errors = out.split('\n').filter(l => /\berror TS\d+:/.test(l))
const planted = errors.filter(l => /planted\.ts\(5,\d+\): error TS2345:/.test(l))

const { assert, done } = checker('typecheck guard')
assert('tsrs ran', !run.error, run.error?.message)
assert('tsrs exits non-zero on the planted error', run.status !== 0 && run.status !== null, `exit ${run.status}`)
assert('tsrs reports TS2345 on planted.ts line 5', planted.length === 1, planted.length ? '' : out.trim().slice(0, 400) || 'no output')
assert('the planted error is the only one', errors.length === 1, `${errors.length} error(s)`)
done('typecheck guard: tsrs still catches the planted error')

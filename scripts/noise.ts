/**
 * Checks for the shared noise toolkit (`src/engine/noise`, docs/living-matter/F0-foundation.md §2.1–2.4):
 * deterministic scalar math (dsin/tsin moved unchanged, datan2, dexp, dpow, ihash, rngFor) against `Math.*`,
 * plus FNV-1a hashes of fixed input sweeps pinned in `goldens/noise.json` so any bit drift fails, and the
 * per-call timing budgets (§4, scaled by a measured load factor so a busy box doesn't fail them), and the IR noise
 * pack (§2.4): closure ≡ function ≡ library on `IR_NOISE_FIELDS`, unreserved pack names, bytecode rejection, and the
 * GLSL snapshot in `goldens/noise-glsl.json` (GPU parity: the noise row of scripts/webgl.ts). Also the determinism
 * lint (scripts/lib/detLint.ts, F0.9) and, when Bun is installed, the Bun/JSC ≡ Node/V8 snapshot comparison.
 *
 *   npx tsx scripts/noise.ts             # run the checks
 *   npx tsx scripts/noise.ts --update    # rewrite goldens/noise.json after an intended change
 *   npx tsx scripts/noise.ts --snapshot  # print the determinism hashes as JSON (used for the Bun/JSC cross-engine run)
 *
 * One module per area: noise-kit.ts (the sweeps, the snapshot), noise-math.ts (F0.1), noise-fields.ts (F0.2, F0.3),
 * noise-ir.ts (F0.4), noise-det.ts (F0.9), noise-budget.ts (§4 and the Voronoi gate). This file runs them in order.
 *
 * `pnpm verify` runs the same checks through `noiseChecks(assert)` (the noise slot, right after `algorithmsChecks`).
 */
import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { median, snapshot, time, type Assert } from './noise-kit'
import { scalarMathChecks } from './noise-math'
import { gradientChecks, voronoiCurlChecks } from './noise-fields'
import { irPackChecks } from './noise-ir'
import { determinismChecks } from './noise-det'
import { budgetChecks } from './noise-budget'

export { snapshot } from './noise-kit'
export { IR_NOISE_FIELDS } from './noise-ir'
export { VORONOI_BUDGET, voronoiBudget, type VoronoiMetric } from './noise-budget'

const NOISE_FILE = 'goldens/noise.json'

/**
 * How much slower this machine is right now than the one the budgets were set on: a fixed float loop that
 * takes ~12 ms there (same loop as scripts/algorithms.ts). Timing budgets scale by it (never below 1).
 */
function loadFactor(): number {
  const run = () => { let s = 0; for (let i = 0; i < 1e7; i++) s += (i & 7) * .5; return s }
  run()
  const ms = median([0, 1, 2].map(() => time(run)[0]))
  return Math.max(1, ms / 12)
}

export function noiseChecks(assert: Assert, opts: { update?: boolean } = {}): void {
  const load0 = loadFactor()
  console.log(`  noise: load factor ${load0.toFixed(2)} (timing budgets scale by it)`)
  const snap = snapshot()
  if (opts.update || !existsSync(NOISE_FILE)) {
    writeFileSync(NOISE_FILE, JSON.stringify({ about: 'FNV-1a 32 of fixed input sweeps through src/engine/noise (scripts/noise.ts snapshot()). Identical under every JS engine; re-baseline with `npx tsx scripts/noise.ts --update` only for an intended change.', hashes: snap }, null, 1) + '\n')
    console.log(`${NOISE_FILE}: wrote ${Object.keys(snap).length} hashes`)
  }
  const golden: Record<string, string> = JSON.parse(readFileSync(NOISE_FILE, 'utf8')).hashes

  scalarMathChecks(assert, snap, golden)
  gradientChecks(assert)
  voronoiCurlChecks(assert)
  irPackChecks(assert, opts)
  determinismChecks(assert, snap)
  budgetChecks(assert)
}

const self = process.argv[1]?.replace(/\\/g, '/')
if (self && import.meta.url.endsWith(self.split('/').slice(-2).join('/'))) {
  if (process.argv.includes('--snapshot')) console.log(JSON.stringify(snapshot()))
  else {
    const { assert, done } = (await import('./lib/check')).checker('noise')
    noiseChecks(assert, { update: process.argv.includes('--update') })
    done()
  }
}

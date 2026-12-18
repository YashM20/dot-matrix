/**
 * Checks for the living-scene engine (`src/engine/life`, docs/LIFE.md) and the `pond` board (docs/living-matter/L-pond.md §L1).
 * Called from verify.ts (`lifeChecks(assert)`); also runnable alone: `npx tsx scripts/life.ts`.
 *   npx tsx scripts/life.ts --snapshot   # print the determinism hashes as JSON (the Bun/JSC cross-engine run reads it)
 * Covers, per module: ripple (symmetry, wave speed, damping, walls, M2's pool grid, cost), glyph tiles (self-match,
 * edge snapping, pinned bitmaps, raster ≡ layers, memo, STBN flicker purity and budget), chain / rope / FABRIK, body
 * (profile, area, swim envelope, markings), steering (containment, turn caps, C-start, Strouhal); then the koi pond
 * world (purity, seam, memory, robustness, cost), the card (t = 0, one accent, frame budget, style B) and interaction
 * (tap, hold, flick, heal). Timing budgets scale by a measured load factor, as in scripts/algorithms.ts.
 */
import { existsSync } from 'node:fs'
import { homedir } from 'node:os'
import { join } from 'node:path'
import { spawnSync } from 'node:child_process'
import { simAtStep, simReset } from '../src/engine/sim'
import { fnv, loadFactor, pond, type Assert } from './life-kit'
import { lifeModuleChecks } from './life-modules'
import { lifePondChecks } from './life-pond'
import { lifeL2Checks } from './life-l2'
import { lifeL3Checks } from './life-l3'
import { lifeX1Checks } from './life-x1'
import { lifeHealChecks } from './life-heal'
import { lifePlanktonChecks, planktonSnapshot } from './life-plankton'
import { lifeTuringChecks, turingSnapshot } from './life-turing'
import { flowSnapshot, lifeFlowChecks } from './life-flow'
import { pondDotChecks } from './life-pond-dots'
import { lifeXLChecks } from './life-xl'

// the pond board under a frozen wall clock (life-kit.ts); life-browser.ts imports it from here
export { pond }

/** The determinism snapshot: pristine pond state hashes at fixed steps (compared Node ↔ Bun). */
export async function lifeSnapshot(): Promise<Record<string, string>> {
  const { pondProbe } = await pond(), p = pondProbe.koi.pond, sim = p.world.sim
  simReset(sim)
  const out: Record<string, string> = {}
  for (const n of [360, 1440, 1799]) out[`pond@${n}`] = fnv(simAtStep(sim, n))
  out.patterns = fnv(p.markings.flatMap(m => [...m]), false)
  Object.assign(out, await planktonSnapshot(pond))
  Object.assign(out, await turingSnapshot(pond))
  Object.assign(out, await flowSnapshot(pond))
  return out
}

/** The pond's later suites, each its own module; verify runs them as separate groups (scripts/verify/groups.ts, #544). */
export const lifeParts = { l2: lifeL2Checks, l3: lifeL3Checks, x1: lifeX1Checks, heal: lifeHealChecks, plankton: lifePlanktonChecks, turing: lifeTuringChecks, dots: pondDotChecks, xl: lifeXLChecks, flow: lifeFlowChecks }

/** L1 and the Bun snapshot, then (unless `parts` is false) every suite in `lifeParts`. */
export async function lifeChecks(assert: Assert, { parts = true } = {}): Promise<void> {
  const load = loadFactor()
  console.log(`  life: load factor ${load.toFixed(2)} (timing budgets scale by it)`)

  // ── L1.1–L1.5 the modules (scripts/life-modules.ts) ──
  await lifeModuleChecks(assert, load)

  // ── L1.6–L1.9 the pond world, card and interaction (scripts/life-pond.ts) ──
  await lifePondChecks(assert, load)

  if (parts) {
    // ── L2: the ecosystems (scripts/life-l2.ts) ──
    await lifeL2Checks(assert, pond)
    // ── L3: polish and interaction depth (scripts/life-l3.ts) ──
    await lifeL3Checks(assert, pond)
    // ── X1: pond depth (scripts/life-x1.ts) ──
    await lifeX1Checks(assert, pond)
    // ── #90: the hand-off back to the loop after a feed (scripts/life-heal.ts) ──
    await lifeHealChecks(assert, pond)
    // ── X-advanced #4: the plankton, Particle Lenia (scripts/life-plankton.ts) ──
    await lifePlanktonChecks(assert, pond)
    // ── X-advanced #15: the Turing skin, reaction-diffusion on a growing body (scripts/life-turing.ts) ──
    await lifeTuringChecks(assert, pond)
    // ── #246: the board's dot-level fixes (scripts/life-pond-dots.ts) ──
    await pondDotChecks(assert, pond)
    // ── XL #22: the pond's senses, camera flow and mic onsets (scripts/life-xl.ts) ──
    await lifeXLChecks(assert)
    // ── #669: Flow-Lenia, creatures that keep their mass (scripts/life-flow.ts) ──
    await lifeFlowChecks(assert, pond)
  }

  // ── determinism across engines (Bun / JSC), when available ──
  {
    const bun = [process.env.BUN, join(homedir(), '.bun/bin/bun.exe'), join(homedir(), '.bun/bin/bun')].find(p => p && existsSync(p))
    const mine = await lifeSnapshot()
    if (!bun) console.log('  life: Bun/JSC snapshot skipped (no bun on this box; set $BUN)')
    else {
      const r = spawnSync(bun, ['scripts/life.ts', '--snapshot'], { encoding: 'utf8', timeout: 180000 })
      let theirs: Record<string, string> | null = null
      try { theirs = JSON.parse(r.stdout.trim().split('\n').pop() ?? '') } catch { /* reported below */ }
      if (!theirs) console.log(`  life: Bun/JSC snapshot skipped (bun failed: ${(r.stderr || r.error?.message || 'no output').trim().split('\n')[0]})`)
      else {
        const diff = Object.keys({ ...mine, ...theirs }).filter(k => mine[k] !== theirs![k])
        assert('pond: pristine state hashes Bun/JSC ≡ Node/V8 (steps 360, 1440, 1799; the marking LUTs; the plankton; the Turing skin; Flow-Lenia)', !diff.length, diff.length ? `differ: ${diff.join(', ')}` : Object.entries(mine).map(([k, v]) => `${k} ${v}`).join(', '))
      }
    }
  }
}

const self = process.argv[1]?.replace(/\\/g, '/')
if (self && import.meta.url.endsWith(self.split('/').slice(-2).join('/'))) {
  if (process.argv.includes('--snapshot')) console.log(JSON.stringify(await lifeSnapshot()))
  else {
    const { assert, done } = (await import('./lib/check')).checker('life')
    await lifeChecks(assert)
    done()
  }
}

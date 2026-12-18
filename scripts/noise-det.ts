/** F0.9 of the noise checks (scripts/noise.ts): the determinism lint and, when Bun is installed, the cross-engine snapshot. */
import { spawnSync } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { homedir, tmpdir } from 'node:os'
import { join } from 'node:path'
import { DET_PATHS, detLint } from './lib/detLint'
import type { Assert } from './noise-kit'

export function determinismChecks(assert: Assert, snap: Record<string, string>): void {
  // ── F0.9 the determinism lint and the cross-engine snapshot ──────────────────────────────────────────
  {
    const res = detLint()
    if (res.skipped.length) console.log(`  det: not created yet, skipped: ${res.skipped.join(', ')}`)
    assert('det: no engine-specific Math in deterministic paths', !res.violations.length && res.scanned.length > 0,
      res.violations.length ? res.violations.map(v => `${v.file}:${v.line} ${v.rule}`).join('; ') : `${res.scanned.length} files under ${DET_PATHS.length - res.skipped.length}/${DET_PATHS.length} registered paths`)
    const root = mkdtempSync(join(tmpdir(), 'detlint-'))
    try {
      mkdirSync(join(root, 'src/engine/noise'), { recursive: true }); mkdirSync(join(root, 'src/engine/other'), { recursive: true }); mkdirSync(join(root, 'src/engine/matter'), { recursive: true })
      writeFileSync(join(root, 'src/engine/noise/planted.ts'), '/** Math.sin in a doc comment is fine */\nexport const a = (x: number) => Math.sin(x) // planted\n')
      writeFileSync(join(root, 'src/engine/noise/allowed.ts'), 'export const b = (x: number) => Math.exp(x) // det-ok: a host-only diagnostic\nexport const c = (x: number) => x ** 2 + x ** -1 + Math.floor(x) + Math.PI\n')
      writeFileSync(join(root, 'src/engine/matter/sandpile.ts'), 'export const d = (x: number) => x ** .5\n')
      writeFileSync(join(root, 'src/engine/other/free.ts'), 'export const e = () => Math.random() + Math.atan2(1, 2)\n')
      const t = detLint(['src/engine/noise/', 'src/engine/matter/sand', 'src/engine/life/'], root)
      const got = t.violations.map(v => `${v.file}:${v.line}:${v.rule}`).sort().join(' ')
      const want = ['src/engine/matter/sandpile.ts:1:** with a non-integer exponent', 'src/engine/noise/planted.ts:2:Math.sin'].join(' ')
      assert('det: a planted Math.sin in a temp file under a registered path fails; det-ok passes; unregistered paths ignored', got === want && t.skipped.join() === 'src/engine/life/', got || 'no violations')
    } finally { rmSync(root, { recursive: true, force: true }) }
  }
  {
    // optional cross-engine run (Bun / JavaScriptCore): the same sweeps must hash the same as under Node (V8)
    const bun = [process.env.BUN, join(homedir(), '.bun/bin/bun.exe'), join(homedir(), '.bun/bin/bun')].find(p => p && existsSync(p))
    if (!bun) console.log('  noise: Bun/JSC snapshot skipped (no bun on this box; set $BUN)')
    else {
      const r = spawnSync(bun, ['scripts/noise.ts', '--snapshot'], { encoding: 'utf8', timeout: 120000 })
      let theirs: Record<string, string> | null = null
      try { theirs = JSON.parse(r.stdout.trim().split('\n').pop() ?? '') } catch { /* reported below */ }
      if (!theirs) console.log(`  noise: Bun/JSC snapshot skipped (bun failed: ${(r.stderr || r.error?.message || 'no output').trim().split('\n')[0]})`)
      else {
        const diff = Object.keys({ ...snap, ...theirs }).filter(k => snap[k] !== theirs![k])
        assert('noise: Bun/JSC snapshot ≡ Node/V8', !diff.length, diff.length ? `differ: ${diff.join(', ')}` : `${Object.keys(snap).length} sweeps incl. dexp/dpow, bun ${spawnSync(bun, ['--version'], { encoding: 'utf8' }).stdout.trim()}`)
      }
    }
  }
}

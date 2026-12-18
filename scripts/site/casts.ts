/**
 * Unchecked casts: `as unknown as` turns the type checker off for a value, so a wrong shape gets through unseen. In
 * `src/` each one needs a reason, a `// cast: <why>` comment on its line or the line above. Everything else gets a
 * proper type, a guard at the boundary, or a narrower single `as` the checker can still compare.
 *
 *   tsx scripts/site/casts.ts   → lists the casts; exit 1 when one has no reason
 */
import { readdirSync, readFileSync, statSync } from 'node:fs'
import { join } from 'node:path'

const CAST = /\bas unknown as\b/
const REASON = /\/\/\s*cast:\s*\S/

function walk(dir: string, out: string[]): void {
  for (const name of readdirSync(dir)) {
    const p = join(dir, name)
    if (statSync(p).isDirectory()) walk(p, out)
    else if (/\.tsx?$/.test(name)) out.push(p)
  }
}

const files: string[] = []
walk('src', files)
const marked: string[] = [], bare: string[] = []
for (const f of files.sort()) {
  const lines = readFileSync(f, 'utf8').split('\n')
  lines.forEach((line, i) => {
    if (!CAST.test(line)) return
    const at = `${f.replace(/\\/g, '/')}:${i + 1}`
    ;(REASON.test(line) || (i > 0 && REASON.test(lines[i - 1])) ? marked : bare).push(at)
  })
}

console.log(`as unknown as in src/: ${marked.length} with a reason`)
for (const m of marked) console.log(`  ${m}`)
if (bare.length) {
  console.error(`\n${bare.length} without a reason. Type the value properly, guard it where it comes in, or add a "// cast: <why>" comment:`)
  for (const b of bare) console.error(`  ${b}`)
  process.exit(1)
}

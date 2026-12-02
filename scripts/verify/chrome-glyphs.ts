/**
 * Chrome glyphs (#410): the site's controls draw icons from src/components/icons.tsx, never Unicode stand-ins.
 * Consolas and SF Mono lack ▾ ▸ ▶ ◀ ⌘ ⋮ ◆ ◇ ♡, so another font draws them at another size; ▶ ◀ ♥ have colour emoji
 * forms (a red heart would be a second accent); and readers say "black square" or "right arrow" inside a name.
 * Scans the JSX under src/components, src/site, src/essay, src/blog and src/App.tsx (comments stripped) for:
 *   - ▾ ▸ ▶ ◀ ■ ● ○ ◆ ◇ ⋮ ♥ ♡ ⌘ anywhere but a keycap (`<kbd>`, `data-kbd`),
 *   - × as a button's only text, → at the end of a link's text, and the `>_` shell mark.
 * Maths and sizes ("144 × 144") and the dot shell's output (its own files) are fine. On its own:
 * `pnpm exec tsx scripts/verify/chrome-glyphs.ts`.
 */
import { readdirSync, readFileSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { checker, type Assert } from '../lib/check'

const ROOTS = ['src/components', 'src/site', 'src/essay', 'src/blog', 'src/App.tsx']
/** The dot shell draws a terminal: its prompt and output keep their marks. */
const SKIP = /src\/components\/palette\/(Shell|shell)/
/** Known lines, file + a piece of the line, with the reason. Keep it short; an entry no longer found is reported. */
const ALLOW: { file: string; has: string; why: string }[] = [
  { file: 'src/components/palette/CommandLayer.tsx', has: '&gt;_</button>', why: 'the dock\'s shell button: #41 removes it from the desktop dock' },
  { file: 'src/site/app/bars.tsx', has: '<button type="button">&gt;_</button>', why: 'the dock ghost\'s copy of it, removed with it (#41)' },
  { file: 'src/components/palette/CommandLayer.tsx', has: "frozen ? ' ■' : ''", why: 'the FPS HUD (aria-hidden, a debug readout): the paused mark beside T' },
]

const GLYPH = /[▾▸▶◀■●○◆◇⋮♥♡⌘]/
const RULES: { what: string; re: RegExp }[] = [
  { what: 'glyph stand-in', re: GLYPH },
  { what: '× as a button\'s only text', re: />\s*×\s*<\/button>/ },
  { what: '→ ending a link\'s text', re: /→\s*<\/a>/ },
  { what: 'the >_ shell mark', re: /&gt;_|>_</ },
]

function files(path: string): string[] {
  if (statSync(path).isFile()) return path.endsWith('.tsx') ? [path] : []
  return readdirSync(path).flatMap(n => files(join(path, n)))
}

/** The code with comments blanked (line numbers kept), keycaps and `data-kbd` values removed. */
function code(src: string): string[] {
  const noBlocks = src.replace(/\/\*[\s\S]*?\*\//g, m => m.replace(/[^\n]/g, ' '))
  return noBlocks.split('\n').map(l => l.replace(/(^|[\s;{}(),])\/\/.*$/, '$1')
    .replace(/<kbd\b[^>]*>.*?<\/kbd>/g, '').replace(/data-kbd=(?:"[^"]*"|\{[^}]*\})/g, ''))
}

export function chromeGlyphChecks(assert: Assert) {
  const hits: string[] = [], used = new Set<number>()
  for (const file of ROOTS.flatMap(files).map(f => f.replace(/\\/g, '/'))) {
    if (SKIP.test(file)) continue
    const raw = readFileSync(file, 'utf8').split('\n')
    code(raw.join('\n')).forEach((line, i) => {
      for (const r of RULES) {
        if (!r.re.test(line)) continue
        const a = ALLOW.findIndex(x => x.file === file && raw[i].includes(x.has))
        if (a >= 0) { used.add(a); continue }
        hits.push(`${file}:${i + 1} ${r.what}: ${line.trim().slice(0, 100)}`)
      }
    })
  }
  assert('chrome glyphs: controls use icons.tsx, no ▾ ▸ ▶ ◀ ■ ● ○ ◆ ◇ ⋮ ♥ ♡ ⌘, no × as a button\'s text, no → ending a link (#410)',
    !hits.length, hits.join('\n  '))
  const stale = ALLOW.filter((_, i) => !used.has(i))
  if (stale.length) console.log(`  (allowlist entries no longer found, delete them: ${stale.map(s => `${s.file} "${s.has}"`).join('; ')})`)
}

if (process.argv[1]?.replace(/\\/g, '/').endsWith('verify/chrome-glyphs.ts')) {
  const { assert, done } = checker('chrome glyphs')
  chromeGlyphChecks(assert)
  done('chrome glyphs: all checks passed')
}

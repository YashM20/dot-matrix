/**
 * The clock-pin lint (#642): a Node check that samples one card twice and compares the two must take both samples
 * under a pinned clock. LCD, TELETEXT and the clock faces read the wall clock, so two samples either side of a second
 * boundary drew different frames and the check failed on the time of day (the squares buffer check on #638).
 *
 * The shape it looks for: a `for (const p of …)` loop whose header and next three lines sample the loop's card twice
 * or more (`withChrome(p)(`, `p.layers(`, `sampleCard(p`, `sampleCardGPU(p`, `renderCardFull(p`). Those lines must
 * call `atPinnedClock(` or `pinnedPair(` (scripts/lib/freeze.ts), or `freezeWallClock()` in the three lines before, or
 * at the top of the file, which pins the whole run. Browser probes (`*-browser.ts`) and scripts/lib are skipped: a page pins its own clock with
 * `pinnedClockScript`. Comments are stripped first. A loop that samples twice for another reason (timing, two
 * different times on purpose) goes in ALLOW with its reason.
 *
 *   pnpm exec tsx scripts/site/clock-pin.ts   → exit 1 on a finding (in `pnpm check:static`)
 */
import { readdirSync, readFileSync, statSync } from 'node:fs'
import { join, relative } from 'node:path'
import { checker } from '../lib/check'

/** `file` + the loop header as written → why it may sample twice unpinned (the header, not a line number, so an edit
 * above it keeps the entry). */
const ALLOW: Record<string, string> = {
  // #640 wraps this loop in atPinnedClock; the entry goes once it lands (a stale entry is only reported)
  'scripts/squares.ts for (const p of squaresBoard) for (const t of [0, 1.3]) {': 'the squares buffer check, pinned by #640',
  'scripts/charts.ts for (const p of chartsBoard) {': 'two separate reads of each card (its colours, its red pick), never compared to each other',
  'scripts/snap.ts const views = cards.map(c => {': 'the snap sheet draws a card at 1× and 3× side by side; nothing compares them',
  'scripts/verify/engine.ts for (const p of simBoard) sampleLayers(withChrome(p)({ t: T, data: {} }), p.grid, p.style, theme)': 'timing: the mount and the frames after it are timed, never compared',
}
const WINDOW = 4
/** A pin in the loop's lines or the three before it (`freezeWallClock()` just above a loop pins what follows; `atClock`
 * is scripts/materials' own pin). */
const PINNED = /\b(atPinnedClock|pinnedPair|freezeWallClock|atClock)\(/
/** A loop over cards: `for (const p of …)`, or a callback `.every(p => …)` (also some, map, forEach, filter, flatMap). */
const LOOP = /for \((?:const|let) (\w+) of |\.(?:every|some|map|forEach|filter|flatMap)\((?:\((\w+)[,)]|(\w+) =>)/g

/** Comments out, line breaks kept, so line numbers still match the file. */
const strip = (src: string) => src.replace(/\/\*[\s\S]*?\*\//g, m => m.replace(/[^\n]/g, '')).replace(/(^|[^:'"`\\])\/\/.*$/gm, '$1')

/** The loop headers (1-based lines) in `src` that sample their card twice or more without a pin. */
export function unpinnedLoops(src: string): number[] {
  const code = strip(src)
  // a call at the top of the file pins the whole run; one inside a function pins only what follows it there
  if (/^freezeWallClock\(\s*\)/m.test(code)) return []
  const lines = code.split('\n'), out: number[] = []
  lines.forEach((line, i) => {
    for (const m of line.matchAll(LOOP)) {
      const v = m[1] ?? m[2] ?? m[3], near = lines.slice(i, i + WINDOW).join('\n')
      const samples = near.match(new RegExp(`withChrome\\(${v}\\)\\(|\\b${v}\\.layers\\(|\\b(?:sampleCard|sampleCardGPU|renderCardFull)\\(${v}\\b`, 'g')) ?? []
      if (samples.length >= 2 && !PINNED.test(lines.slice(Math.max(0, i - WINDOW + 1), i + WINDOW).join('\n'))) { out.push(i + 1); break }
    }
  })
  return out
}

const { assert, done } = checker('clock-pin')

// the lint itself, on the shape that flaked (#638) and on its fix
const flaked = `for (const p of squaresBoard) for (const t of [0, 1.3]) {
  const ls = withChrome(p)({ t, data: {} }), a = sampleLayers(ls, p.grid, p.style, dot480)
  const b = toDots(sampleLayersInto(withChrome(p)({ t, data: {} }), p.grid, p.style, dot480, createDotBuffer(64)))
}`
const fixed = `for (const p of squaresBoard) for (const t of [0, 1.3]) {
  const [a, b] = atPinnedClock(() => [sampleLayers(withChrome(p)({ t, data: {} }), p.grid, p.style, dot480),
    toDots(sampleLayersInto(withChrome(p)({ t, data: {} }), p.grid, p.style, dot480, createDotBuffer(64)))])
}`
assert('clock-pin: flags a board loop that samples a card twice unpinned, passes it pinned, in a comment or under freezeWallClock()',
  unpinnedLoops(flaked).join() === '1' && !unpinnedLoops(fixed).length && !unpinnedLoops(`// ${flaked.replace(/\n/g, '\n// ')}`).length
    && !unpinnedLoops(`freezeWallClock()\n${flaked}`).length,
  `flaked ${unpinnedLoops(flaked).join() || 'none'}, fixed ${unpinnedLoops(fixed).join() || 'none'}`)

const walk = (d: string): string[] => readdirSync(d).flatMap(f => {
  const p = join(d, f)
  return statSync(p).isDirectory() ? (f === 'lib' ? [] : walk(p)) : /\.ts$/.test(f) && !/-browser\.ts$/.test(f) && f !== 'clock-pin.ts' ? [p] : []
})
const found: string[] = [], used = new Set<string>()
for (const file of walk('scripts')) {
  const rel = relative('.', file).replace(/\\/g, '/'), src = readFileSync(file, 'utf8'), lines = src.split('\n')
  for (const line of unpinnedLoops(src)) {
    const key = `${rel} ${lines[line - 1].trim()}`
    if (ALLOW[key]) used.add(key)
    else found.push(`${rel}:${line}`)
  }
}
for (const key of Object.keys(ALLOW)) if (!used.has(key)) console.log(`  clock-pin: allowlist entry no longer needed: ${key}`)
assert('clock-pin: every Node check that samples a card twice takes both samples under a pinned clock (atPinnedClock / pinnedPair)',
  !found.length, found.length ? `${found.join(', ')}: wrap the samples in pinnedPair() or atPinnedClock() (scripts/lib/freeze.ts)` : `${used.size} allowlisted`)
done('clock-pin: ok')

/**
 * The render-blocking stylesheet's selectors and its Tailwind part (#794, CSS round 2). Every style recalc tests each
 * element against the rules that could match it. A browser files a rule under the last id, class, attribute or tag of
 * its selector (and can look inside a one-item `:is()`/`:where()`, not a longer list), so it tests that rule only on
 * elements that have one; a rule with none there (`*`, `X *`, `:where(a, b)`, `:nth-child(n)`) is tested on every
 * element, every recalc.
 *
 * Checks, without a browser, over the first-load stylesheets (what `main.tsx` and `App.tsx` import, local `@import`s
 * inlined, nested in `@media`, `@supports`, `@container` and `@layer` too):
 * - no CONTRAST: MORE selector tests every element under `<html data-contrast="more">` (`[data-contrast="more"] *`):
 *   themes.css writes each theme's rule as the element itself plus a plain descendant (scripts/site/theme.ts);
 * - the rules tested on every element stay at or under their count (a new one fails, listed, so it gets written with
 *   a class, attribute or tag at its end, or the count goes up with a reason);
 * - no first-load rule ends in a `:where()` list (`:where(button, a)`): one `:where()` per selector keeps the specificity;
 * - `verify --base` runs this group for a change to any first-load stylesheet, the `@import`ed ones too;
 * - `src/index.css` takes Tailwind's preflight only, in its base layer: no utilities, theme layer or `@property`
 *   rules (none of them was used; `scripts/site/size.ts --check` also fails when `--tw-` is back in the built sheet).
 * On its own: `node_modules/.bin/tsx scripts/verify/first-load-css.ts`.
 */
import { readFileSync } from 'node:fs'
import { dirname, join, relative } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { checker, type Assert } from '../lib/check'
import { cssSource } from './css-source'

const ROOT = new URL('../../', import.meta.url)
const read = (f: string) => readFileSync(new URL(f, ROOT), 'utf8')

/** First-load rule lists tested on every element (#794: 43 before this round, Tailwind's not counted). The contrast rules
 * were never among them: their selectors end in `[data-scheme][data-accent]`, so only themed elements test them. */
export const EVERY_ELEMENT_MAX = 33

/** The first-load stylesheets' text, in order: what main.tsx and App.tsx import. */
export function firstLoadCss(): { css: string; files: number } {
  const imports = (f: string) => [...read(f).matchAll(/^import '(\.\/[^']+\.css)'/gm)].map(m => fileURLToPath(new URL(m[1], new URL(f, ROOT))))
  const files = [...imports('src/main.tsx'), ...imports('src/App.tsx')]
  return { css: files.map(f => cssSource(f)).join('\n'), files: files.length }
}

/** Every first-load stylesheet, repo-relative: main.tsx's and App.tsx's CSS imports and their local `@import`s, all the way down. */
export function firstLoadFiles(): string[] {
  const root = fileURLToPath(ROOT), out = new Set<string>()
  const walk = (abs: string) => {
    const rel = relative(root, abs).replace(/\\/g, '/')
    if (out.has(rel)) return
    out.add(rel)
    for (const m of readFileSync(abs, 'utf8').matchAll(/^@import\s+['"](\.{1,2}\/[^'"]+\.css)['"]/gm)) walk(join(dirname(abs), m[1]))
  }
  for (const f of ['src/main.tsx', 'src/App.tsx']) for (const m of read(f).matchAll(/^import '(\.\/[^']+\.css)'/gm)) walk(fileURLToPath(new URL(m[1], new URL(f, ROOT))))
  return [...out]
}

/** Every style rule's selector list, inside any grouping at-rule (`@media`, `@supports`, `@container`, `@layer`). */
export function selectorLists(css: string): string[] {
  const out: string[] = [], src = css.replace(/\/\*[\s\S]*?\*\//g, '')
  const walk = (s: string) => {
    let i = 0
    while (i < s.length) {
      const open = s.indexOf('{', i)
      if (open < 0) break
      const prelude = s.slice(i, open).replace(/^[\s;]*(@(import|layer)[^;{]*;\s*)*/g, '').trim()
      let depth = 1, j = open + 1
      for (; j < s.length && depth; j++) depth += s[j] === '{' ? 1 : s[j] === '}' ? -1 : 0
      const body = s.slice(open + 1, j - 1)
      if (/^@(media|supports|container|layer)\b/.test(prelude)) walk(body)
      else if (!prelude.startsWith('@')) out.push(prelude)
      i = j
    }
  }
  walk(src)
  return out
}

/** `s` split at its top-level commas (none inside `()`, `[]` or quotes). */
export function splitTop(s: string): string[] {
  const out: string[] = []
  let depth = 0, quote = '', from = 0
  for (let i = 0; i < s.length; i++) {
    const c = s[i]
    if (quote) { if (c === quote) quote = ''; continue }
    if (c === '"' || c === "'") quote = c
    else if (c === '(' || c === '[') depth++
    else if (c === ')' || c === ']') depth--
    else if (c === ',' && !depth) { out.push(s.slice(from, i).trim()); from = i + 1 }
  }
  out.push(s.slice(from).trim())
  return out.filter(Boolean)
}

/** The last compound of one selector: what follows its last top-level combinator. */
export function lastCompound(sel: string): string {
  let depth = 0, quote = '', at = 0
  const s = sel.trim()
  for (let i = 0; i < s.length; i++) {
    const c = s[i]
    if (quote) { if (c === quote) quote = ''; continue }
    if (c === '"' || c === "'") quote = c
    else if (c === '(' || c === '[') depth++
    else if (c === ')' || c === ']') depth--
    else if (!depth && (c === '>' || c === '+' || c === '~' || /\s/.test(c))) at = i + 1
  }
  return s.slice(at).trim()
}

/** The compound's top-level `:name(args)` pseudo-classes. */
function pseudoArgs(compound: string): { name: string; args: string }[] {
  const out: { name: string; args: string }[] = []
  for (let i = 0; i < compound.length; i++) {
    const m = /^:([\w-]+)\(/.exec(compound.slice(i))
    if (!m || compound[i - 1] === ':') continue
    let depth = 1, j = i + m[0].length
    for (; j < compound.length && depth; j++) depth += compound[j] === '(' ? 1 : compound[j] === ')' ? -1 : 0
    out.push({ name: m[1], args: compound.slice(i + m[0].length, j - 1) })
    i = j - 1
  }
  return out
}

/** True when a browser can file a rule ending in `compound` under an id, class, attribute, tag or pseudo-element
 * (or the link and focus pseudo-classes, which Chromium files apart), so it isn't tested on every element. */
export function filed(compound: string): boolean {
  const top = compound.replace(/\((?:[^()]|\([^()]*\))*\)/g, '()')
  if (/^[a-z][\w-]*/i.test(top) || /[.#[]/.test(top) || top.includes('::')) return true
  if (/:(focus|focus-visible|link|any-link|visited)(?![\w-(])/.test(top)) return true
  return pseudoArgs(compound).some(p => (p.name === 'is' || p.name === 'where') && splitTop(p.args).length === 1 && filed(lastCompound(p.args)))
}

/** A selector with a universal `*` anywhere after `[data-contrast…]`: a plain descendant, a child, or one inside `:is()`,
 * `:where()` or another wrapper (#885 review). */
export const contrastStar = (sel: string): boolean => /\[data-contrast[^\]]*\][^,]*[\s>~+(]\*/.test(sel)

/** The first-load selectors a browser tests on every element. */
export function everyElement(css: string): string[] {
  return selectorLists(css).filter(list => splitTop(list).some(sel => !filed(lastCompound(sel)))).map(l => l.replace(/\s+/g, ' '))
}

export async function firstLoadCssChecks(assert: Assert) {
  const { css, files } = firstLoadCss(), lists = selectorLists(css), sels = lists.flatMap(splitTop)
  assert('first-load CSS: the sheets are the ones main.tsx and App.tsx import, with their rules found', files > 10 && sels.length > 500, `${files} files, ${sels.length} selectors`)

  // the parser itself, on the shapes the checks below depend on
  const cases: [string, boolean][] = [['*', false], ['.a *', false], [':where([data-motion="reduce"]) *', false], [':where(button, a)', false],
    [':where(button)', true], [':where(a):is(:hover, :active)', true], ['.tabbar a', true], [':where([data-contrast="more"]) [data-scheme="dark"]', true],
    ['.pill > :nth-last-child(1 of .pill-btn)', false], ['.pill > :where(.pill-btn):nth-last-child(1 of .pill-btn)', true], ['::selection', true],
    [':root', false], ['.x > :nth-child(3n+1):last-child', false], [':focus-visible', true], ['header:is(.a, .b) > :is(.c, .d)', false]]
  const wrong = cases.filter(([s, want]) => filed(lastCompound(s)) !== want).map(([s]) => s)
  const starCases: [string, boolean][] = [['[data-contrast="more"] *', true], ['[data-contrast="more"] > *', true], ['[data-contrast="more"] :is(*)', true],
    [':where([data-contrast="more"], [data-contrast="more"] *)[data-scheme]', true], [':where([data-contrast="more"]) [data-scheme="dark"]', false], [':root[data-contrast="more"] .x', false]]
  const starWrong = starCases.filter(([sel, want]) => contrastStar(sel) !== want).map(([sel]) => sel)
  assert('first-load CSS: the rule filing model and the contrast * test read each test selector right', !wrong.length && !starWrong.length, [...wrong, ...starWrong].join(' | '))

  // CONTRAST: MORE (themes.css): no universal descendant under [data-contrast], in a :where() list or out of one
  const contrast = sels.filter(contrastStar)
  assert('first-load CSS: no CONTRAST: MORE selector tests every element under <html data-contrast="more"> ([data-contrast="more"] *)', !contrast.length, contrast.join(' | '))
  const more = lists.filter(l => l.includes('[data-contrast="more"]') && /\[data-accent=/.test(l))
  assert('first-load CSS: the 14 CONTRAST: MORE theme rules are there, each as the element itself and a plain descendant',
    more.length === 14 && more.every(l => /:where\(\[data-contrast="more"\]\)\[data-scheme=/.test(l) && /:where\(\[data-contrast="more"\]\) \[data-scheme=/.test(l)), `${more.length} rules`)

  const every = everyElement(css)
  assert(`first-load CSS: ${every.length} rules are tested on every element (at most ${EVERY_ELEMENT_MAX})`, every.length <= EVERY_ELEMENT_MAX, every.length > EVERY_ELEMENT_MAX ? every.join('\n    ') : '')
  const lists2 = sels.filter(s => pseudoArgs(lastCompound(s)).some(p => p.name === 'where' && splitTop(p.args).length > 1))
  assert('first-load CSS: no rule ends in a :where() list (one :where() per selector, so each is filed under its tag or attribute)', !lists2.length, lists2.join(' | '))
  const stars = sels.filter(s => s === '*')
  assert('first-load CSS: two bare * rules besides the preflight\'s, no more (index.css: the hairline and focus colours; scroll.css: the scrollbar)', stars.length <= 2, `${stars.length}`)

  // `verify --base` (select.ts) runs this group for a change to any first-load stylesheet, `@import`ed ones too (#885 review)
  const [{ groups }, { groupReach, select }] = await Promise.all([import('./groups'), import('./select')])
  const me = groups.filter(g => g.name === 'first-load-css'), reach = groupReach(me), sheets = firstLoadFiles()
  const skipped = sheets.filter(f => !select(me, [f], reach)[0].run)
  assert(`first-load CSS: verify --base runs this group when any of the ${sheets.length} first-load stylesheets changes`, sheets.length > 20 && !skipped.length, skipped.join(', ') || `${sheets.length} files`)

  // Tailwind: the preflight only
  const index = read('src/index.css').replace(/\/\*[\s\S]*?\*\//g, '')
  const tw = [...index.matchAll(/@import\s+["']tailwindcss[^"']*["'][^;]*;|@tailwind\b[^;]*;|@theme\b|@utility\b|@apply\b/g)].map(m => m[0])
  assert('first-load CSS: index.css takes Tailwind\'s preflight only, in its base layer (no utilities, theme layer or @property rules)',
    tw.length === 1 && tw[0] === '@import "tailwindcss/preflight.css" layer(base);', tw.join(' | '))
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  const { assert, done } = checker('first-load CSS')
  await firstLoadCssChecks(assert)
  done()
}

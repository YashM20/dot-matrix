/**
 * `:has()` arguments the browser can scope (#794) for `pnpm verify`. When a node is added to or taken from the page,
 * Chrome asks every `:has()` rule whether that node could change its match. It answers from the argument's classes,
 * ids, attributes and tags; an argument with a compound that has none (`:nth-child(5)`, `*`, `:focus-visible`) could
 * match any node, so every insertion anywhere re-runs the rule's invalidation. The phone tab bar's
 * `.tabbar:has(> :nth-child(5)) :is(a, button)` did that: each card, each control overlay and each row the page added
 * restyled every link and button on it (about 270 elements on /components/ at 4× CPU, a trace with invalidation
 * tracking). Checked here, without a browser: no stylesheet under src/ has such an argument (KNOWN lists the ones left,
 * each with its reason), the classifier reads test selectors right, and the tab bar counts its tabs with a quantity
 * query. On its own: `pnpm exec tsx scripts/verify/has-args.ts`.
 */
import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { checker, type Assert } from '../lib/check'

/** Featureless `:has()` arguments still in the tree, by file and selector. */
const KNOWN: Record<string, string> = {
  // MAKE only (lazy CSS): a row's background while one of its controls has the keyboard focus
  'src/components/editor/editor-frame.css|.ed-row:has(:focus-visible)': 'editor rows, MAKE only',
}

/** The argument of each `:has(` in `selector`, with its parentheses balanced. */
export function hasArgs(selector: string): string[] {
  const out: string[] = []
  for (let at = selector.indexOf(':has('); at >= 0; at = selector.indexOf(':has(', at + 5)) {
    let depth = 0, i = at + 4
    for (; i < selector.length; i++) {
      if (selector[i] === '(') depth++
      else if (selector[i] === ')' && --depth === 0) break
    }
    out.push(selector.slice(at + 5, i))
  }
  return out
}

/** Split at top-level occurrences of the characters in `seps` (not inside parentheses or brackets). */
function split(s: string, seps: RegExp): string[] {
  const out: string[] = []
  let depth = 0, from = 0
  for (let i = 0; i < s.length; i++) {
    const c = s[i]
    if (c === '(' || c === '[') depth++
    else if (c === ')' || c === ']') depth--
    else if (!depth && seps.test(c)) { out.push(s.slice(from, i)); from = i + 1 }
  }
  return [...out, s.slice(from)].map(x => x.trim()).filter(Boolean)
}

/** A compound with no class, id, attribute or tag of its own (what is inside a pseudo-class's parentheses doesn't count). */
export function featureless(compound: string): boolean {
  let own = '', depth = 0
  for (const c of compound) {
    if (c === '(') depth++
    else if (c === ')') depth--
    else if (!depth) own += c
  }
  own = own.replace(/::?[\w-]+/g, '')
  return !/[.#[]|^[a-zA-Z]/.test(own)
}

/** The compounds of a `:has()` argument that could match any node. */
export const anyNode = (arg: string): string[] =>
  split(arg, /,/).flatMap(sel => split(sel, /[\s>+~]/)).filter(featureless)

function cssFiles(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap(d => d.isDirectory() ? cssFiles(join(dir, d.name)) : d.name.endsWith('.css') ? [join(dir, d.name).replace(/\\/g, '/')] : [])
}

export function hasArgsChecks(assert: Assert) {
  const samples: [string, boolean][] = [
    ['.tabbar:has(> :nth-child(5)) a', true], ['.ed-row:has(:focus-visible)', true], ['.x:has(*)', true],
    ['.pill:has(> .pill-btn:active)', false], ['.dot-slot:has(> .dot-card-row.open)', false], ['body:has(.wp) .pal-dock', false],
    ['.ed-stage:has(> .ed-other:not(:empty))', false], ['.pill:has(> .pill-btn ~ .pill-btn)', false], ['.make:has(> div)', false],
    ['.a:has([data-x])', false], ['.a:has(.b, :hover)', true],
  ]
  const wrong = samples.filter(([s, want]) => hasArgs(s).some(a => anyNode(a).length > 0) !== want).map(([s]) => s)
  assert('has args: the classifier reads the test selectors right', !wrong.length, wrong.join(' | '))

  const found: string[] = []
  for (const f of cssFiles('src')) {
    const css = readFileSync(f, 'utf8').replace(/\/\*[\s\S]*?\*\//g, '')
    for (const m of css.matchAll(/([^{}]*:has\([^{]*)\{/g)) {
      for (const sel of split(m[1].trim(), /,/)) {
        if (hasArgs(sel).some(a => anyNode(a).length)) found.push(`${f}|${sel.replace(/\s+/g, ' ')}`)
      }
    }
  }
  const fresh = found.filter(k => !KNOWN[k]), gone = Object.keys(KNOWN).filter(k => !found.includes(k))
  assert('has args: no :has() argument in src/ could match any node (each one scopes the restyle a page change starts)', !fresh.length, fresh.join(' | '))
  assert('has args: every KNOWN entry is still there (drop the ones fixed)', !gone.length, gone.join(' | '))

  const phone = readFileSync('src/site/mobile/phone.css', 'utf8')
  assert('has args: the phone tab bar counts five tabs from its first one (a quantity query), with no :has()',
    phone.includes('.tabbar > a:first-child:nth-last-child(n+5) ~ button') && !/\.tabbar:has\(/.test(phone))
}

if (process.argv[1]?.replace(/\\/g, '/').endsWith('verify/has-args.ts')) {
  const { assert, done } = checker('has args')
  hasArgsChecks(assert)
  done('has args: all checks passed')
}

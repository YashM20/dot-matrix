/**
 * The static head's stylesheet leaves with the copy (#794, src/site/static-head.ts) for `pnpm verify`. Its
 * `body:has(#root ...)` hide rule made every node the page added (a card, a control overlay) restyle the whole page, so
 * once no copy is left `dropHead` takes the stylesheet out. Checked here: the built head gives that stylesheet its id
 * (scripts/site/seo.ts); every rule in it styles only the copy, so nothing else loses a rule; `dropHead` keeps the
 * stylesheet while a copy stays (built for the place App opens at) and takes it out with the last one. The document is
 * fake, so it runs in Node. On its own: `npx tsx scripts/verify/head-css-drop.ts`.
 */
import { readFileSync } from 'node:fs'
import { BOARD_HEAD_CSS, HEAD } from '../site/board-head-html'
import { dropHead, HEAD_CSS_ID } from '../../src/site/static-head'
import { checker, type Assert } from '../lib/check'

/** The selectors of every style rule in `css` (at-rule preludes skipped). */
function selectors(css: string): string[] {
  const out: string[] = []
  for (const m of css.matchAll(/([^{}]+)\{(?=[^{}]*\})/g)) out.push(m[1].trim())
  return out.filter(s => !s.startsWith('@'))
}
/** A selector list's selectors, split at its top-level commas only (not inside `:is()` or `:not()`). */
function parts(list: string): string[] {
  const out: string[] = []
  let depth = 0, from = 0
  for (let i = 0; i < list.length; i++) {
    const c = list[i]
    if (c === '(') depth++
    else if (c === ')') depth--
    else if (c === ',' && !depth) { out.push(list.slice(from, i)); from = i + 1 }
  }
  return [...out, list.slice(from)]
}

/** A page with copies (by `data-at`) and the copy's stylesheet. */
function fakePage(copies: string[]) {
  let style = true
  const left = [...copies]
  const doc = {
    querySelector(sel: string) {
      const not = /^\.dot-board:not\(\[data-at="(.*)"\]\)$/.exec(sel)
      if (not) { const i = left.findIndex(a => a !== not[1]); return i < 0 ? null : { remove: () => left.splice(i, 1) } }
      if (sel === '.dot-board') return left.length ? {} : null
      throw new Error(`unexpected selector ${sel}`)
    },
    getElementById: (id: string) => (id === HEAD_CSS_ID && style ? { remove: () => { style = false } } : null),
  }
  return { doc, styled: () => style, copies: () => left.length }
}

export function headCssDropChecks(assert: Assert) {
  const seo = readFileSync('scripts/site/seo.ts', 'utf8')
  assert('head css: the built head gives the copy\'s stylesheet its id', seo.includes('`<style id="${HEAD_CSS_ID}">${BOARD_HEAD_CSS}</style>'))

  const sels = selectors(BOARD_HEAD_CSS), stray = sels.filter(s => parts(s).some(part => !part.includes(`.${HEAD}`)))
  assert('head css: every rule in the copy\'s stylesheet styles only the copy, so taking it out takes nothing else', sels.length > 10 && !stray.length, stray.slice(0, 3).join(' | '))
  assert('head css: the stylesheet holds the body:has() hide rule that dropHead retires', /body:has\(#root /.test(BOARD_HEAD_CSS))

  const g = globalThis as { document?: unknown }, before = g.document
  try {
    // App keeps the copy built for its place: the stylesheet stays; the view drops it: the stylesheet goes with it
    const page = fakePage(['EXPLORE|desk'])
    g.document = page.doc
    dropHead('EXPLORE|desk')
    const kept = page.styled() && page.copies() === 1
    dropHead()
    assert('head css: dropHead keeps the stylesheet while a copy stays and takes it out with the last copy', kept && !page.styled() && page.copies() === 0, `kept ${kept}, style ${page.styled()}, copies ${page.copies()}`)
    // a page with no copy at all (a card page, a later move inside the app): nothing to keep
    const bare = fakePage([])
    g.document = bare.doc
    dropHead('EXPLORE|desk')
    assert('head css: with no copy on the page, the stylesheet goes too', !bare.styled())
  } finally { g.document = before }
}

if (process.argv[1]?.replace(/\\/g, '/').endsWith('verify/head-css-drop.ts')) {
  const { assert, done } = checker('head css')
  headCssDropChecks(assert)
  done('head css: all checks passed')
}

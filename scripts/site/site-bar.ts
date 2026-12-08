/**
 * The site bar on the static legal pages (#40). privacy.html and terms.html have no script, so they carry a copy of
 * the bar's markup (src/site/bar/SiteBar.tsx) between `<!-- site-bar -->` and `<!-- /site-bar -->`. This writes that
 * copy from the same list (src/site/bar/items.ts) and checks it: the brand, the legal pair (the page's own link is
 * `aria-current="page"`), the nav at the flags' defaults (a flagged item stays out: the page can't read flags) and the
 * THEME button with its popover (#34: src/site/bar/ThemeShell.tsx rendered to HTML, so both copies are one markup). It
 * also checks each page loads src/legal/bar-theme.ts, which fills the popover on first use.
 *
 *   pnpm exec tsx scripts/site/site-bar.ts           → exit 1 when a page's copy is stale (in `pnpm check`)
 *   pnpm exec tsx scripts/site/site-bar.ts --write   → rewrite the copies
 */
import { readFileSync, writeFileSync } from 'node:fs'
import * as React from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { checker } from '../lib/check'
import { BAR_ITEMS, currentFor, LEGAL_ITEMS, type BarHere } from '../../src/site/bar/items'
import { ThemeShell } from '../../src/site/bar/ThemeShell'

const PAGES: [file: string, here: BarHere][] = [['privacy.html', 'privacy'], ['terms.html', 'terms']]
const write = process.argv.includes('--write')
const { assert, done } = checker('site-bar')

// tsx builds src/*.tsx here with the classic JSX runtime (the root tsconfig.json sets no `jsx`), which calls a global React
Object.assign(globalThis, { React })
const THEME = renderToStaticMarkup(React.createElement(ThemeShell))
const LOADER = '<script type="module" src="/src/legal/bar-theme.ts"></script>'
const link = (i: { label: string; href: string }, cur: string | undefined) => `<a href="${i.href}"${cur ? ` aria-current="${cur}"` : ''}>${i.label}</a>`

/** The bar for a legal page, indented to sit in the page's `.essay` column. */
function barHtml(here: BarHere, indent = '      '): string {
  const legal = LEGAL_ITEMS.map(i => link(i, currentFor(i, here))).join('')
  const nav = BAR_ITEMS.filter(i => !i.flag).map(i => link(i, currentFor(i, here))).join('')
  return [
    '<header class="site-bar">',
    '  <div class="bar-start">',
    '    <a class="brand" href="/" aria-label="MATRIX home"><i class="mark" aria-hidden="true"></i>MATRIX</a>',
    `    <span class="site-bar-place">${legal}</span>`,
    '  </div>',
    `  <nav class="site-bar-nav" aria-label="Site">${nav}</nav>`,
    `  <div class="bar-end">${THEME}</div>`,
    '</header>',
  ].map(l => indent + l).join('\n')
}

const BLOCK = /<!-- site-bar -->[\s\S]*?<!-- \/site-bar -->/
for (const [file, here] of PAGES) {
  const html = readFileSync(file, 'utf8'), m = BLOCK.exec(html)
  if (!m) { assert(`site-bar: ${file} has the <!-- site-bar --> markers`, false); continue }
  const want = `<!-- site-bar -->\n${barHtml(here)}\n      <!-- /site-bar -->`
  if (write && m[0] !== want) writeFileSync(file, html.replace(BLOCK, () => want))
  else assert(`site-bar: ${file} carries the current bar (pnpm exec tsx scripts/site/site-bar.ts --write)`, m[0] === want)
}
// the old legal nav is gone for good; the THEME loader is in the head
for (const [file] of PAGES) {
  const html = readFileSync(file, 'utf8')
  assert(`site-bar: ${file} has no legal-nav left`, !html.includes('legal-nav'))
  assert(`site-bar: ${file} loads the THEME popover's controls (${LOADER})`, html.indexOf(LOADER) > 0 && html.indexOf(LOADER) < html.indexOf('</head>'))
}
done()

/**
 * The built pages' crawlable block while the app loads (#794, scripts/site/seo-html.ts): on main it was most of a card
 * page's first style and layout (its text shaped on one line, the fonts it named looked up), though nobody sees it.
 * Checks, without a browser:
 * - hidden, it sits off-screen with `content-visibility: auto` and an intrinsic size, so its layout is skipped;
 * - it is never `display: none`, `visibility: hidden` or `content-visibility: hidden` (those drop it from the
 *   accessibility tree), and without scripts it shows as a plain page again, laid out;
 * - a card page's words are all still in it: the name, the blurb, the facts and the links.
 * On its own: `node_modules/.bin/tsx scripts/verify/static-copy.ts`.
 */
import { pathToFileURL } from 'node:url'
import { STATIC_CLASS, staticStyles, widgetBody, type WidgetRow } from '../site/seo-html'
import { checker, type Assert } from '../lib/check'

export function staticCopyChecks(assert: Assert) {
  const css = staticStyles(), [hide = '', show = ''] = [...css.matchAll(new RegExp(`\\.${STATIC_CLASS}\\{([^}]*)\\}`, 'g'))].map(m => m[1])
  const prop = (rule: string, name: string) => new RegExp(`(?:^|;)${name}:([^;]*)`).exec(rule)?.[1]
  const left = Number(/^(-?\d+)px$/.exec(prop(hide, 'left') ?? '')?.[1])
  assert('static copy: while the app loads it is off-screen with content-visibility: auto, so the browser skips its layout',
    prop(hide, 'position') === 'absolute' && left <= -2000 && prop(hide, 'content-visibility') === 'auto' && !!prop(hide, 'contain-intrinsic-size'), hide)
  assert('static copy: it never leaves the accessibility tree (no display: none, visibility: hidden or content-visibility: hidden)',
    !/display:none|visibility:hidden|content-visibility:hidden/.test(hide.replace(/\s/g, '')))
  assert('static copy: without scripts it shows as a plain page, laid out again',
    css.includes('<noscript><style>') && prop(show, 'position') === 'static' && prop(show, 'content-visibility') === 'visible' && prop(show, 'contain-intrinsic-size') === 'none', show)

  const row: WidgetRow = { slug: 'world-daynight', uid: 'z7ybwwt8', name: 'Day and Night', blurb: 'Where it is day and night right now.', board: 'world', boards: ['world'],
    tags: ['day', 'night'], url: '/widget/world-daynight/', grid: { cols: 144, rows: 144, pitch: 2.25 }, dots: 2541, renderer: 'canvas', layerCount: 19, layers: ['text', 'sites'] }
  const body = widgetBody(row)
  const words = ['<h1>Day and Night</h1>', 'Where it is day and night right now.', '144 × 144 dots', '2,541', 'CANVAS', '19 · text, sites', 'day · night', 'href="/world/"']
  const missing = words.filter(w => !body.includes(w))
  assert('static copy: a card page keeps its words in the block (name, blurb, facts, links)', body.startsWith(`<div class="${STATIC_CLASS}">`) && !missing.length, missing.join(', '))
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  const { assert, done } = checker()
  staticCopyChecks(assert)
  done('static copy checks passed')
}

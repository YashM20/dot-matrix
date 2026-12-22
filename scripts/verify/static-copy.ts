/**
 * The built pages' crawlable block while the app loads (#794, scripts/site/seo-html.ts): on main it was most of a card
 * page's first style and layout (its text shaped on one line, the fonts it named looked up), though nobody sees it.
 * Checks, without a browser:
 * - hidden at phone width, it sits off-screen with `content-visibility: auto` and an intrinsic size, so its layout is
 *   skipped (the static rail or board head paints there); wider it is laid out as before, since it is all the page
 *   lays out before its scripts and skipping it moved the font lookups into React's first render;
 * - it is never `display: none`, `visibility: hidden` or `content-visibility: hidden` (those drop it from the
 *   accessibility tree), and without scripts it shows as a plain page again, laid out;
 * - a card page's words are all still in it: the name, the blurb, the facts and the links.
 * On its own: `node_modules/.bin/tsx scripts/verify/static-copy.ts`.
 */
import { pathToFileURL } from 'node:url'
import { SKIP_WIDTH, STATIC_CLASS, staticStyles, widgetBody, type WidgetRow } from '../site/seo-html'
import { checker, type Assert } from '../lib/check'

export function staticCopyChecks(assert: Assert) {
  const css = staticStyles(), rules = [...css.matchAll(new RegExp(`\\.${STATIC_CLASS}\\{([^}]*)\\}`, 'g'))].map(m => m[1])
  const [hide = '', phone = '', show = ''] = rules
  const prop = (rule: string, name: string) => new RegExp(`(?:^|;)${name}:([^;]*)`).exec(rule)?.[1]
  const left = Number(/^(-?\d+)px$/.exec(prop(phone, 'left') ?? '')?.[1])
  assert('static copy: at phone width (where the rail or board head paints first) it is off-screen with content-visibility: auto, so its layout is skipped',
    css.includes(`@media (max-width:${SKIP_WIDTH}px){.${STATIC_CLASS}{${phone}}}`) && left <= -2000 && prop(phone, 'content-visibility') === 'auto' && !!prop(phone, 'contain-intrinsic-size'), phone)
  // wider, the block is all a page lays out before its scripts: skipping it moved the font lookups into React's first render
  assert('static copy: wider, it is laid out as before (a 1 px clip), so the fonts resolve before the scripts run',
    prop(hide, 'position') === 'absolute' && prop(hide, 'clip-path') === 'inset(50%)' && !prop(hide, 'content-visibility') && SKIP_WIDTH === 760, hide)
  assert('static copy: it never leaves the accessibility tree (no display: none, visibility: hidden or content-visibility: hidden)',
    !/display:none|visibility:hidden|content-visibility:hidden/.test((hide + phone).replace(/\s/g, '')))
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

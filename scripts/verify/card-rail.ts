/**
 * The card page's static rail (#617, scripts/site/rail-html.ts) for `pnpm verify`: every card page's overlay carries
 * the words the page draws in its rail (eyebrow, blurb, credits, the concept credit as ConceptCredit.tsx sets it),
 * the dot name's height as DotName wraps it, the rules it mirrors still match the page's CSS, the app removes the same
 * class it is built with, and `inject` puts it after the root (outside what `createRoot` clears), once on a rerun.
 * Where the boxes land in a browser is not checked here: Lighthouse's LCP element and CLS on a card page show it.
 * On its own: `node_modules/.bin/tsx scripts/verify/card-rail.ts`.
 */
import { readFileSync } from 'node:fs'
import { pathToFileURL } from 'node:url'
import React, { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { ConceptCredit } from '../../src/components/ConceptCredit'
import { conceptCredit, hasConcept } from '../../src/widgets/blurbs'
import { nameHeight, nameLines } from '../../src/components/dotNameLines'
import { widgetTitle } from '../../src/site/meta'
import { NAME_PITCH, RAIL, RAIL_CSS, conceptHtml, nameRules, railHtml } from '../site/rail-html'
import { boardItems, inject } from '../site/seo'
import { esc } from '../site/seo-html'
import { widgetIndex } from '../widgets/meta'
import { checker, type Assert } from '../lib/check'

// tsx builds src/*.tsx here with the classic JSX runtime, which calls a global React (as in ./board-intros.ts)
Object.assign(globalThis, { React })

const read = (f: string) => readFileSync(new URL(`../../${f}`, import.meta.url), 'utf8')
const text = (html: string) => html.replace(/<[^>]+>/g, '').replace(/&amp;/g, '&').replace(/&quot;/g, '"').replace(/&lt;/g, '<').replace(/&gt;/g, '>')
/** Every declaration of `sel`'s rules in `css` (all its blocks), spaces dropped: `prop:value`. */
function decls(css: string, sel: string): Set<string> {
  const out = new Set<string>(), at = new RegExp(`(^|[}\\s])${sel.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\s*\\{([^}]*)\\}`, 'g')
  for (const m of css.matchAll(at)) for (const d of m[2].replace(/\/\*[\s\S]*?\*\//g, '').split(';')) { const s = d.replace(/\s+/g, ''); if (s) out.add(s) }
  return out
}

export function cardRailChecks(assert: Assert) {
  const index = widgetIndex()
  const missing: string[] = [], wrongConcept: string[] = []
  for (const w of index) {
    const items = boardItems(w.board), preset = items.find(p => p.id === w.slug)
    if (!preset) { missing.push(`${w.slug}: not on ${w.board}`); continue }
    const { body } = railHtml(w, preset, items), i = items.indexOf(preset)
    const want = [`<p class="${RAIL}-blurb">${esc(w.blurb)}</p>`, `· ${String(i + 1).padStart(2, '0')}`, `<b>FIG ${String(i + 1).padStart(2, '0')}</b>${esc(w.slug)} · `]
    if (!body.startsWith(`<div class="${RAIL}" aria-hidden="true">`) || want.some(s => !body.includes(s))) missing.push(w.slug)
    if (body.includes(`${RAIL}-concept`) !== (hasConcept(w.board, preset) && !preset.typing)) wrongConcept.push(w.slug)
    if (/<a\b|href=|tabindex/.test(body)) missing.push(`${w.slug}: holds a link`)
  }
  assert(`rail: every card page's overlay carries its eyebrow, caption and blurb, aria-hidden, nothing focusable (${index.length} cards)`, !missing.length, missing.slice(0, 5).join(', '))
  assert('rail: the concept credit shows on the cards that carry it, unless a text field sits above it', !wrongConcept.length, wrongConcept.slice(0, 5).join(', '))

  // the concept credit's words, as the card page's ConceptCredit renders them
  const page = text(renderToStaticMarkup(createElement(ConceptCredit, { credit: conceptCredit })))
  assert('rail: the concept credit reads as ConceptCredit.tsx sets it', text(conceptHtml()) === page, `${text(conceptHtml())} | ${page}`)

  // the name's height: DotName's wrap at each width (Lighthouse's phone: a 372 px rail; a 320 px phone: 272 px)
  const long = index.reduce((a, w) => (widgetTitle(w.name).length > widgetTitle(a.name).length ? w : a))
  const heightAt = (name: string, width: number) => {
    let h = 0
    for (const r of nameRules(name).matchAll(/(?:@container \S+ \(min-width:(\d+)px\)\{)?\.[\w-]+-name\{height:(\d+)px\}/g)) if (!r[1] || +r[1] <= width) h = +r[2]
    return h
  }
  const off = [372, 272, 500].flatMap(px => [index[0], long].filter(w => heightAt(w.name, px) !== nameHeight(nameLines(widgetTitle(w.name).toUpperCase(), px, NAME_PITCH).length, NAME_PITCH)).map(w => `${w.slug}@${px}`))
  assert(`rail: the name's height follows DotName's wrap (the longest name: ${long.slug})`, !off.length, off.join(', '))

  // the rules the overlay mirrors: a change to the page's CSS shows here (the rail's copy changes with it)
  const page_ = read('src/components/widget/WidgetPage.css'), explore = read('src/site/app/explore.css'), chrome = read('src/site/app/chrome.css')
  const pairs: [css: string, src: string, rail: string, skip?: string[]][] = [
    [page_, '.wp-eyebrow', `.${RAIL}-eyebrow`], [page_, '.wp-blurb', `.${RAIL}-blurb`], [page_, '.wp-credit', `.${RAIL}-credit`],
    [page_, '.wp-rail h1', `.${RAIL}-name`], [page_, '.wp-eyebrow .card-tag', `.${RAIL}-eyebrow .${RAIL}-tag`], // .wp's desktop rules (the app frame) are not the phone's
    [page_, '.wp', `.${RAIL}-wp`, ['display:grid', 'grid-template-columns:minmax(0,1fr)', 'row-gap:var(--gap-group)', 'display:flex', 'flex:11auto', 'flex-direction:column', 'min-height:0']],
    [page_, '.wp-rail', `.${RAIL}-rail`, [`container:${RAIL}-rail/inline-size`, 'min-height:0', 'overflow-y:auto', 'overscroll-behavior:contain']],
    [page_, '.wp-stagebox', `.${RAIL}-stage`, ['container-type:size', 'min-height:0']], [page_, '.wp-stage', `.${RAIL}-fig`, ['width:min(100cqw,var(--wp-max),(100cqh-var(--space-7))*var(--wp-ar))']],
    [explore, '.concept-credit', `.${RAIL}-concept`, ['margin:var(--space-2)00', 'text-wrap:pretty', 'margin:calc(-1*var(--space-2))0var(--space-4)']],
    [page_, '.wp-rail .concept-credit', `.${RAIL}-concept`, ['max-width:var(--measure)', 'color:var(--mute)', 'font:400var(--fs-label-12)/var(--lh-body)var(--sans)']],
    [chrome, '.dot-card', `.${RAIL}-card`, ['position:relative', 'display:flex', 'flex-direction:column', 'min-width:0', 'overflow:hidden', 'padding:var(--spacing-cardPad)']],
  ]
  const drift = pairs.flatMap(([css, src, rail, skip = []]) => {
    const a = decls(css, src), b = decls(RAIL_CSS, rail), ignore = new Set(skip.map(s => s.replace(/\s+/g, '')))
    const extra = [...a].filter(d => !b.has(d) && !ignore.has(d)), lost = [...b].filter(d => !a.has(d) && !ignore.has(d))
    return extra.length || lost.length ? [`${src}: page ${extra.join(' ') || '-'} / rail ${lost.join(' ') || '-'}`] : []
  })
  assert('rail: the overlay mirrors the card page\'s rules (WidgetPage.css, explore.css, chrome.css)', !drift.length, drift.join('; '))

  // the app removes the class the overlay is built with
  const removes = ['src/App.tsx', 'src/components/widget/WidgetPage.tsx'].filter(f => !read(f).includes(`document.querySelector('.${RAIL}')?.remove()`))
  assert('rail: App and the card page remove the overlay by its class', !removes.length, removes.join(', '))

  // inject: after the root, outside it, and once on a rerun
  const html = '<html><head>\n  </head><body><div id="root"></div><script></script></body></html>', tail = `<div class="${RAIL}"></div>`
  const once = inject(html, 'root', '<p>x</p>', [], tail), twice = inject(once, 'root', '<p>x</p>', [], tail)
  assert('rail: inject puts the overlay right after the root, once on a rerun', once.includes(`<!-- /seo --></div><!-- seo-tail -->${tail}<!-- /seo-tail -->`) && once === twice)
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  const { assert, done } = checker()
  cardRailChecks(assert)
  done('card rail checks passed')
}

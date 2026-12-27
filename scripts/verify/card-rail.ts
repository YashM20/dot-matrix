/**
 * The card page's static rail (#617, scripts/site/rail-html.ts) for `pnpm verify`: every card page's overlay carries
 * the words the page draws in its rail (eyebrow, blurb, the like row's place, credits, the concept credit as ConceptCredit.tsx sets it, the TRY line),
 * a dark inset's dark frame (#641), the dot name's height as DotName wraps it, the rules it mirrors still match the
 * page's CSS, the largest text of a phone's first screen (`./card-text.ts`, #777), the app removes the same class it is built with, and `inject` puts it after the root (outside what
 * `createRoot` clears), once on a rerun, and the card page holds its first draw until the copy's words have painted (#764).
 * Where the boxes land in a browser is not checked here: Lighthouse's LCP element and CLS on a card page show it.
 * On its own: `node_modules/.bin/tsx scripts/verify/card-rail.ts`.
 */
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import React, { createElement } from 'react'
import { renderToString } from 'react-dom/server'
import { ConceptCredit } from '../../src/components/ConceptCredit'
import { conceptCredit, hasConcept } from '../../src/widgets/blurbs'
import { nameHeight, nameLines } from '../../src/components/dotNameLines'
import { widgetTitle } from '../../src/site/widget-meta'
import { darkInset } from '../../src/site/theme/polarity'
import { THEME_TABLE } from '../../src/site/theme/table'
import { FRAME_ROLES, NAME_PITCH, OXANIUM, RAIL, RAIL_CSS, RAIL_FONT, SHORT_TOUCH, conceptHtml, insetCss, nameRules, railFont, railHtml } from '../site/rail-html'
import { SCREENS, largest, pageTexts } from './card-text'
import { boardItems, inject, railFontHead } from '../site/seo'
import { esc } from '../site/seo-html'
import { flag } from '../../src/site/flags'
import { widgetIndex } from '../widgets/meta'
import { checker, type Assert } from '../lib/check'
import { cssSource } from './css-source'
import { releases } from '../../src/changelog'
import { cardTag, tagSince, TAG_TEXT } from '../../src/widgets/fresh'
import { creditsOf } from '../../src/widgets/types'
import { HOLD_MS, RAIL_CLASS, railPainted, railShowing } from '../../src/components/widget/railHold'

// tsx builds src/*.tsx here with the classic JSX runtime, which calls a global React (as in ./board-intros.ts)
Object.assign(globalThis, { React })

const read = (f: string) => readFileSync(new URL(`../../${f}`, import.meta.url), 'utf8')
/** The text of some markup, tags and comments dropped; `nodes`: text node by text node. */
const plain = (s: string) => s.replace(/&amp;/g, '&').replace(/&quot;/g, '"').replace(/&lt;/g, '<').replace(/&gt;/g, '>')
const text = (html: string) => plain(html.replace(/<[^>]+>/g, ''))
const nodes = (html: string) => html.split(/<[^>]+>/).filter(Boolean).map(plain)
/** Every declaration of `sel`'s rules in `css` (all its blocks, back to back too), spaces dropped: `prop:value`. */
export function decls(css: string, sel: string): Set<string> {
  const out = new Set<string>(), at = new RegExp(`(?<=^|[{}\\s])${sel.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\s*\\{([^}]*)\\}`, 'g')
  for (const m of css.matchAll(at)) for (const d of m[1].replace(/\/\*[\s\S]*?\*\//g, '').split(';')) { const s = d.replace(/\s+/g, ''); if (s) out.add(s) }
  return out
}

export async function cardRailChecks(assert: Assert) {
  const index = widgetIndex()
  const missing: string[] = [], wrongConcept: string[] = [], wrongFrame: string[] = [], wrongLike: string[] = [], wrongTag: string[] = [], late: string[] = []
  let byTry = 0
  const since = tagSince(releases.map(r => r.version)), likes = flag('likes'), slot = `<div class="${RAIL}-like"></div>`, field = `<div class="${RAIL}-type"></div>`
  for (const w of index) {
    const items = boardItems(w.board), preset = items.find(p => p.id === w.slug)
    if (!preset) { missing.push(`${w.slug}: not on ${w.board}`); continue }
    const { body, head } = railHtml(w, preset, items), i = items.indexOf(preset)
    const want = [`<p class="${RAIL}-blurb" elementtiming="${RAIL}">${esc(w.blurb)}</p>`, `· ${String(i + 1).padStart(2, '0')}`, ]
    const words = text(body), fig = `FIG ${String(i + 1).padStart(2, '0')}${w.slug} · `
    if (!body.startsWith(`<div class="${RAIL}" aria-hidden="true">`) || want.some(s => !body.includes(s)) || !words.includes(fig)) missing.push(w.slug)
    if (body.includes(`${RAIL}-concept`) !== hasConcept(w.board, preset)) wrongConcept.push(w.slug)
    if (/<a\b|href=|tabindex/.test(body)) missing.push(`${w.slug}: holds a link`)
    // the name's box holds its built SVGs (#794, ./static-name.ts checks their pixels and rules)
    if (!body.includes(`<div class="${RAIL}-name"><svg class="${RAIL}-w0" `)) missing.push(`${w.slug}: an empty name box`)
    // the page's tag at this release, and none that has expired: the build step has no `__TAG_SINCE__` (#777)
    const tag = cardTag(w.slug, since)
    if (body.includes(`${RAIL}-tag`) !== !!tag || (tag && !body.includes(`<span class="${RAIL}-tag">${TAG_TEXT[tag]}</span>`))) wrongTag.push(w.slug)
    // the text field's and the like row's places right under the blurb, where the page holds them (#758, #777): the credits under them land where the page puts them
    if (!body.includes(`${esc(w.blurb)}</p>${preset.typing ? field : ''}${likes ? slot : ''}`) || body.includes(slot) !== likes || body.includes(field) !== !!preset.typing) wrongLike.push(w.slug)
    // whichever text is the first screen's largest, the copy has it: a larger one that only the page draws sets LCP at the mount (#777)
    for (const screen of SCREENS) {
      const top = largest(pageTexts(w, preset, items, screen))
      if (top.kind === 'try' && screen === SCREENS[0]) byTry++
      if (!words.includes(top.text)) late.push(`${w.slug}: ${top.kind} at ${screen.join(' × ')}`)
    }
    const dark = darkInset(preset, 'oled')
    if (body.includes(`<div class="${RAIL}-card" data-scheme="dark">`) !== dark || head.includes(insetCss()) !== dark) wrongFrame.push(w.slug)
  }
  assert(`rail: every card page's overlay carries its eyebrow, caption and blurb, aria-hidden, nothing focusable (${index.length} cards)`, !missing.length, missing.slice(0, 5).join(', '))
  assert(`rail: each card's largest first-screen text on a phone is in its copy (${SCREENS.map(s => s.join(' × ')).join(', ')}; on Lighthouse's phone the TRY line is the largest on ${byTry}, #777)`, byTry > 0 && !late.length, late.length ? `${late.length} missing: ${late.slice(0, 5).join(', ')}` : '')
  assert(`rail: the copy shows the tags the page shows since ${since}, none expired`, !wrongTag.length, wrongTag.slice(0, 5).join(', '))
  assert('rail: the concept credit shows on the cards that carry it', !wrongConcept.length, wrongConcept.slice(0, 5).join(', '))
  assert(`rail: the copy holds a text field's place under the blurb, then the like row's while the likes flag is on (${likes ? 'on' : 'off'}, #758)`, !wrongLike.length, wrongLike.slice(0, 5).join(', '))
  // a photo, camera or `inset: 'dark'` card is a dark inset on a light page (polarity.ts): the copy's frame is dark too (#641)
  const insets = index.filter(w => { const p = boardItems(w.board).find(q => q.id === w.slug); return p && darkInset(p, 'oled') }).length
  assert(`rail: the dark-inset cards' copies draw the dark frame, the rest the page's (${insets} dark)`, insets > 0 && !wrongFrame.length, wrongFrame.slice(0, 5).join(', '))
  // the frame reads only the roles the inset rules carry per accent, and those are the dark scheme's for each accent
  const edge = /--card-edge:([^;]*);/.exec(read('src/tokens.css'))?.[1] ?? '', reads = [...`${[...decls(read('src/site/app/chrome.css'), '.dot-card')].join(';')};${edge}`.matchAll(/var\(--([\w-]+)\)/g)].map(m => m[1])
  const roles = new Set<string>(FRAME_ROLES), stray = [...new Set(reads)].filter(r => r in THEME_TABLE.dark_signal && !roles.has(r))
  const amber = insetCss().match(/\[data-accent="amber"\][^{]*\{([^}]*)\}/)?.[1] ?? ''
  assert('rail: a dark inset\'s frame takes each accent\'s dark roles (the colour roles .dot-card and --card-edge read)', edge.includes('var(--tint)') && !stray.length && amber.includes(`--surface:${THEME_TABLE.dark_amber.surface}`), `stray ${stray.join(' ') || '-'} | amber ${amber}`)

  // the concept credit's words, as the card page's ConceptCredit renders them, in the same text nodes: a browser rounds each
  // node's box, and a copy a pixel narrower than the page is a smaller LCP than the page's own text (#777, pond-terrarium)
  const page = nodes(renderToString(createElement(ConceptCredit, { credit: conceptCredit }))), copy = nodes(conceptHtml())
  assert('rail: the concept credit reads as ConceptCredit.tsx sets it, text node by text node', copy.join('|') === page.join('|'), `${copy.join('|')} / ${page.join('|')}`)
  const credited = index.map(w => ({ w, p: boardItems(w.board).find(q => q.id === w.slug)! })).filter(x => creditsOf(x.p).length)
  const joined = credited.filter(({ w, p }) => {
    const want = creditsOf(p).map(c => ['by ', c.by.join(', '), ' · ', c.title, ...(c.note ? [' · ', c.note] : [])].join('|'))
    const got = [...railHtml(w, p, boardItems(w.board)).body.matchAll(new RegExp(`<p class="${RAIL}-credit">(.*?)</p>`, 'g'))].map(m => nodes(m[1]).join('|'))
    return got.join('\n') !== want.join('\n')
  }).map(x => x.w.slug)
  assert(`rail: a card's own credits are cut into the page's text nodes (${credited.length} cards)`, credited.length > 0 && !joined.length, joined.slice(0, 5).join(', '))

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
  const page_ = cssSource('src/components/widget/WidgetPage.css'), explore = read('src/site/app/explore.css'), chrome = read('src/site/app/chrome.css'), tag = read('src/components/CardTag.css')
  const pairs: [css: string, src: string, rail: string, skip?: string[]][] = [
    [page_, '.wp-eyebrow', `.${RAIL}-eyebrow`], [page_, '.wp-blurb', `.${RAIL}-blurb`], [page_, '.wp-credit', `.${RAIL}-credit`],
    [page_, '.wp-rail h1', `.${RAIL}-name`], [page_, '.wp-eyebrow .card-tag', `.${RAIL}-eyebrow .${RAIL}-tag`], // .wp's desktop rules (the app frame) are not the phone's
    // the tag's dot and word (#641); the rail's `.eyebrow .tag` margin is the pair above
    [tag, '.card-tag', `.${RAIL}-tag`, ['margin-left:var(--space-2)']], [tag, '.card-tag::before', `.${RAIL}-tag::before`],
    [page_, '.wp', `.${RAIL}-wp`, ['display:grid', 'grid-template-columns:minmax(0,1fr)', 'row-gap:var(--gap-group)', 'display:flex', 'flex:11auto', 'flex-direction:column', 'min-height:0']],
    [page_, '.wp-rail', `.${RAIL}-rail`, [`container:${RAIL}-rail/inline-size`, 'flex:11auto', 'min-height:0', 'overflow-y:auto', 'overscroll-behavior:contain']],
    // the stage's frame hides once the page's own stage is in (#794): a rule of the copy's, not one it mirrors
    [page_, '.wp-stagebox', `.${RAIL}-stage`, ['container-type:size', 'place-items:startcenter', 'min-height:0', 'visibility:hidden']], [page_, '.wp-stage', `.${RAIL}-fig`, ['width:min(100cqw,var(--wp-max),(100cqh-var(--space-7))*var(--wp-ar))']],
    [page_, '.wp-renderer', `.${RAIL}-renderer`], [page_, '.lk-slot', `.${RAIL}-like`],
    // the toolbar (its height is a pill's: --pillbar-h), the chips, and the facts table's first row under the table's top line (#777)
    [page_, '.wp-actions', `.${RAIL}-acts`, ['flex-wrap:wrap', 'height:var(--pillbar-h)']],
    [page_, '.wp-chips', `.${RAIL}-chips`, ['padding:0', 'list-style:none']], [page_, '.wp-chips li', `.${RAIL}-chip`, ['cursor:default', 'margin-left:var(--space-2)']],
    [page_, '.wp-chips li::before', `.${RAIL}-chip::before`], [page_, '.wp-chips li + li', `.${RAIL}-chip + .${RAIL}-chip`],
    [page_, '.wp-facts > div', `.${RAIL}-try`, ['margin:0', 'border-bottom:1pxsolidvar(--line)', 'border-block:1pxsolidvar(--line)']],
    [page_, '.wp-facts dt', `.${RAIL}-try dt`], [page_, '.wp-facts dd', `.${RAIL}-try dd`],
    [read('src/components/widget/TypeField.css'), '.wp-type', `.${RAIL}-type`, ['display:grid', 'grid-template-columns:auto minmax(0,1fr) auto', 'align-items:center', 'gap:var(--space-3)', 'color:var(--mute)', 'font:600var(--fs-label-12)var(--mono)', 'letter-spacing:var(--track-caps)', 'min-height:36px', 'min-height:var(--tap)']],
    [explore, '.concept-credit', `.${RAIL}-concept`, ['margin:var(--space-2)00', 'margin:calc(-1*var(--space-2))0var(--space-4)']],
    [page_, '.wp-rail .concept-credit', `.${RAIL}-concept`, ['max-width:var(--measure)', 'color:var(--mute)', 'font:400var(--fs-label-12)/var(--lh-body)var(--sans)', 'text-wrap:pretty']],
    [chrome, '.dot-card', `.${RAIL}-card`, ['position:relative', 'display:flex', 'flex-direction:column', 'min-width:0', 'overflow:hidden', 'padding:var(--spacing-cardPad)']],
  ]
  const drift = pairs.flatMap(([css, src, rail, skip = []]) => {
    const a = decls(css, src), b = decls(RAIL_CSS.replaceAll('var(--rail-sans)', 'var(--sans)'), rail), ignore = new Set(skip.map(s => s.replace(/\s+/g, '')))
    const extra = [...a].filter(d => !b.has(d) && !ignore.has(d)), lost = [...b].filter(d => !a.has(d) && !ignore.has(d))
    return extra.length || lost.length ? [`${src}: page ${extra.join(' ') || '-'} / rail ${lost.join(' ') || '-'}`] : []
  })
  assert('rail: the overlay mirrors the card page\'s rules (WidgetPage.css, explore.css, chrome.css, CardTag.css)', !drift.length, drift.join('; '))
  // the shell's sides on a short touch screen clear the notch (src/site/mobile/touch.css, CodeRabbit on #635): the same
  // condition and the same padding, or the copy sits wider than the page and wraps its words differently
  const touch = read('src/site/mobile/touch.css'), block = (css: string, cond: string) => css.slice(css.indexOf(cond) + cond.length)
  const shellAt = touch.includes(`${SHORT_TOUCH} {`) ? decls(block(touch, SHORT_TOUCH).split(/\n}\n/)[0], '.shell') : new Set<string>()
  const railAt = RAIL_CSS.includes(`${SHORT_TOUCH}{`) ? decls(`${block(RAIL_CSS, SHORT_TOUCH).split('}}')[0]}}`, `.${RAIL}`) : new Set<string>()
  const same = shellAt.size > 0 && shellAt.size === railAt.size && [...shellAt].every(d => railAt.has(d))
  assert('rail: on a short touch screen the overlay\'s sides follow the shell\'s safe-area padding', same, `shell ${[...shellAt].join(' ')} / rail ${[...railAt].join(' ')}`)

  // the copy's sans words paint in the face or not at all (Lighthouse on #635: a fallback-face paint set a smaller LCP,
  // reflowed, and the page's own blurb then counted as a later, larger one): the page's files and ranges, block display
  const fontsource = readFileSync(new URL('../../node_modules/@fontsource-variable/oxanium/index.css', import.meta.url), 'utf8')
  const ranges = OXANIUM.filter(([k, range]) => !new RegExp(`oxanium-${k}-wght-normal\\.woff2\\) format\\('woff2-variations'\\);\\s*unicode-range: ${range.replace(/[+]/g, '\\+')};`).test(fontsource))
  const face = railFont({ latin: 'l.woff2', 'latin-ext': 'e.woff2' })
  const sans = ['blurb', 'credit', 'concept'].filter(k => !new RegExp(`\\.${RAIL}-${k}\\{[^}]*var\\(--rail-sans\\)`).test(RAIL_CSS))
  assert('rail: the copy\'s sans text uses its own block-display copy of the page\'s Oxanium files and ranges',
    !ranges.length && !sans.length && (face.match(/font-display:block/g) ?? []).length === 2 && face.includes(`--rail-sans:'${RAIL_FONT}',var(--sans)`) && railFont({}) === '' && RAIL_CSS.includes(`.${RAIL}{display:none;--rail-sans:var(--sans)}`),
    [...ranges.map(([k]) => `range ${k}`), ...sans].join(', '))

  // the face's preload goes ahead of the page's module preloads (#641: at the default priority it queued behind them)
  const dist = mkdtempSync(join(tmpdir(), 'rail-')), file = 'oxanium-latin-wght-normal-abc123.woff2'
  mkdirSync(join(dist, 'assets')); writeFileSync(join(dist, 'assets', file), '')
  const preload = railFontHead(dist).find(t => t.startsWith('<link')) ?? ''
  rmSync(dist, { recursive: true, force: true })
  assert('rail: the face\'s preload asks for high priority', preload.includes(`href="/assets/${file}"`) && preload.includes('fetchpriority="high"'), preload)

  // the app removes the class the overlay is built with
  const removes = ['src/App.tsx', 'src/components/widget/WidgetPage.tsx', 'src/components/widget/CardRail.tsx'].filter(f => !read(f).includes(`document.querySelector('.${RAIL}')?.remove()`))
  assert('rail: App, the card page (missing, failed) and its panel remove the overlay by its class', !removes.length, removes.join(', '))

  // inject: after the root, outside it, and once on a rerun
  const html = '<html><head>\n  </head><body><div id="root"></div><script></script></body></html>', tail = `<div class="${RAIL}"></div>`
  const once = inject(html, 'root', '<p>x</p>', [], tail), twice = inject(once, 'root', '<p>x</p>', [], tail)
  assert('rail: inject puts the overlay right after the root, once on a rerun', once.includes(`<!-- /seo --></div><!-- seo-tail -->${tail}<!-- /seo-tail -->`) && once === twice)
  // render-blocking CSS and high-priority font preload sit ahead of `<script type="module">` and module preloads (#617)
  const built = '<html><head>\n    <script type="module" crossorigin src="/assets/main-a.js"></script>\n    <link rel="modulepreload" crossorigin href="/assets/b.js">\n    <link rel="stylesheet" crossorigin href="/assets/main-a.css">\n  </head><body><div id="root"></div></body></html>'
  const earlyOnce = inject(built, 'root', '<p>x</p>', ['<style>.x{}</style>', preload], tail), earlyTwice = inject(earlyOnce, 'root', '<p>x</p>', ['<style>.x{}</style>', preload], tail)
  const iCss = earlyOnce.indexOf('rel="stylesheet"'), iFont = earlyOnce.indexOf(preload), iMod = earlyOnce.indexOf('<script type="module"')
  assert('rail: inject places the stylesheet and high-priority font preload before the module script and preloads, idempotently',
    iCss > 0 && iFont > iCss && iMod > iFont && earlyOnce === earlyTwice, `css ${iCss}, font ${iFont}, mod ${iMod}`)

  await railHoldChecks(assert)
}

/**
 * The card page's hold (#764): live, the face came in while the page's chunks ran, the page drew its rail before a frame
 * painted the copy's words, and its own concept credit (the same box) became LCP at the mount. The hold waits for the
 * copy's face and a painted frame after it, or HOLD_MS, and only while the copy shows.
 */
async function railHoldChecks(assert: Assert) {
  const g = globalThis as Record<string, unknown>, saved = ['document', 'getComputedStyle', 'requestAnimationFrame', 'PerformanceObserver', 'innerHeight'].map(k => [k, g[k]] as const)
  const log: string[] = []
  const fake = (display: string | null, load: () => Promise<unknown>) => {
    g.document = { querySelector: (s: string) => (display !== null && s === `.${RAIL_CLASS}` ? { display } : null), fonts: { load: (f: string) => { log.push(`load ${f}`); return load() } } }
    g.getComputedStyle = (el: { display: string }) => ({ display: el.display })
    g.requestAnimationFrame = (f: () => void) => { log.push('frame'); setTimeout(f, 1) }
  }
  const timed = async (p: Promise<void>) => { const t = performance.now(); await p; return performance.now() - t }
  try {
    const shows = ([null, 'none', 'block'] as const).map(d => { fake(d, async () => []); return railShowing() })
    assert('rail hold: the card page holds only while the copy shows (none, hidden, shown)', shows.join() === 'false,false,true', shows.join())
    fake('block', async () => [])
    log.length = 0
    const quick = await timed(railPainted(1000))
    assert(`rail hold: it waits for the copy's face ('${RAIL_FONT}') and a painted frame after it`, quick < 500 && log.join() === `load 400 12px '${RAIL_FONT}',frame`, `${log.join()} in ${quick.toFixed(0)} ms`)
    // a browser with Element Timing says when the copy's blurb is on screen: a painted frame alone let the page remove the copy
    // before the screen showed it, and Chrome dropped its text (#777: chart-line, dash-gear, lv-warren)
    const shown = async (top: number) => {
      fake('block', async () => [])
      const base = (g.document as { querySelector: (s: string) => unknown }).querySelector
      Object.assign(g.document as object, { querySelector: (q: string) => (q === `.${RAIL_CLASS} [elementtiming]` ? { getBoundingClientRect: () => ({ top }), getAttribute: () => RAIL_CLASS } : base(q)) })
      g.innerHeight = 823
      g.PerformanceObserver = class {
        static supportedEntryTypes = ['element']
        told: (l: { getEntries: () => { identifier: string }[] }) => void
        constructor(told: (l: { getEntries: () => { identifier: string }[] }) => void) { this.told = told }
        observe(o: { type: string; buffered?: boolean }) {
          log.push(`observe ${o.type}${o.buffered ? ' buffered' : ''}`)
          setTimeout(() => this.told({ getEntries: () => [{ identifier: 'other' }] }), 1)
          setTimeout(() => { log.push('shown'); this.told({ getEntries: () => [{ identifier: RAIL_CLASS }] }) }, 30)
        }
        disconnect() { log.push('done') }
      }
      log.length = 0
      await railPainted(1000)
      return log.slice(1).join()
    }
    const onScreen = await shown(576), below = await shown(900)
    assert('rail hold: with Element Timing it waits until the copy\'s blurb is on screen, or for a painted frame when the blurb is below the fold (#777)',
      onScreen === 'observe element buffered,shown,done' && below === 'frame', `${onScreen} | ${below}`)
    delete g.PerformanceObserver
    fake('block', () => new Promise(() => {}))
    const capped = await timed(railPainted(40))
    assert(`rail hold: a face that never comes holds the page for the cap only (${HOLD_MS} ms live)`, capped >= 35 && capped < 500 && HOLD_MS <= 300, `${capped.toFixed(0)} ms`)
  } finally {
    for (const [k, v] of saved) g[k] = v
  }
  const page = read('src/components/widget/WidgetPage.tsx')
  assert('rail hold: the card page starts held while the copy shows, and draws as loading until it lets go',
    page.includes('useState(railShowing)') && page.includes("held ? { status: 'loading' }") && page.includes('railPainted().then'))
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  const { assert, done } = checker()
  void cardRailChecks(assert).then(() => done('card rail checks passed'))
}

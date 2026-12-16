/**
 * The board page's static head (#644, scripts/site/board-head-html.ts) for `pnpm verify`: every board page's overlay
 * carries the board's blurb and subtitle as the page draws them, the dot name's box follows DotName's wrap, the rules
 * it mirrors still match the page's CSS (with the card rail's `decls`, scripts/verify/card-rail.ts), the theme boot
 * marks a closed intro line, the app removes the same class it is built with, `seo.ts` injects it after the root, and the
 * board picker's first strip move is instant (a smooth one ends Chrome's LCP).
 * Where the boxes land in a browser is not checked here: Lighthouse's LCP element on a board page shows it.
 * On its own: `node_modules/.bin/tsx scripts/verify/board-head.ts`.
 */
import { globSync, readFileSync } from 'node:fs'
import { pathToFileURL } from 'node:url'
import { boardIds, boardManifest } from '../../src/widgets/manifest'
import { boardBlurbs } from '../../src/widgets/blurbs'
import { textSize } from '../../src/engine/layout'
import { nameHeight, nameLines } from '../../src/components/dotNameLines'
import { BOOT_SCRIPT } from '../../src/site/theme/boot'
import { BOARD_HEAD_CSS, BOARD_PITCH, HEAD, boardHeadHtml, boardNameRules, splitTitle } from '../site/board-head-html'
import { SHORT_TOUCH } from '../site/rail-html'
import { esc } from '../site/seo-html'
import { decls } from './card-rail'
import { checker, type Assert } from '../lib/check'

const read = (f: string) => readFileSync(new URL(`../../${f}`, import.meta.url), 'utf8')
/** `decls` on CSS with its whitespace collapsed (a selector list spread over lines matches written on one) and a space
 * after every `}` (minified rules back to back each keep the boundary `decls` looks for). */
const rules = (css: string, sel: string) => decls(css.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\s+/g, ' ').replace(/\}/g, '} '), sel)
/** The block after `cond` up to its closing brace at column 0. */
const block = (css: string, cond: string) => { const i = css.indexOf(cond); return i < 0 ? '' : css.slice(i + cond.length).split(/\n}\n/)[0] }

/** The theme boot on a fake page: what it sets on `<html>` for a stored intro value. */
function bootIntro(intro: string | null): string | undefined {
  const dataset: Record<string, string> = {}
  const env = {
    document: { documentElement: { dataset }, querySelector: () => null, createElement: () => ({}), head: { appendChild: (x: unknown) => x } },
    location: { search: '' }, localStorage: { getItem: (k: string) => (k === 'dot480:intro' ? intro : null) }, matchMedia: () => ({ matches: false }),
  }
  new Function(...Object.keys(env), BOOT_SCRIPT)(...Object.values(env))
  return dataset.intro
}

export function boardHeadChecks(assert: Assert) {
  const wrong: string[] = []
  for (const id of boardIds) {
    const h = boardHeadHtml(id), b = boardManifest.find(x => x.id === id)!, [, sub] = splitTitle(b.title)
    if (!h) { wrong.push(`${id}: none`); continue }
    const want = [`<p class="${HEAD}-blurb" elementtiming="${HEAD}">${esc(boardBlurbs[id as keyof typeof boardBlurbs])}</p>`, ...(sub ? [`<span class="${HEAD}-sub">${esc(sub)}</span>`] : [])]
    if (!h.body.startsWith(`<div class="${HEAD}" data-at="EXPLORE|${id}" aria-hidden="true">`) || want.some(s => !h.body.includes(s)) || (!sub && h.body.includes(`${HEAD}-sub`))) wrong.push(id)
    if (/<a\b|href=|tabindex/.test(h.body)) wrong.push(`${id}: holds a link`)
  }
  assert(`board head: every board page's overlay carries its blurb and subtitle, aria-hidden, nothing focusable (${boardIds.length} boards)`, !wrong.length, wrong.slice(0, 5).join(', '))

  // the name's box: DotName's wrap, columns and rows at each width (Lighthouse's phone: a 380 px board; 320 px phone: 288)
  const boxAt = (name: string, width: number) => {
    let box = ''
    for (const r of boardNameRules(name).matchAll(/(?:@container \S+ \(min-width:(\d+)px\)\{)?\.[\w-]+-name\{([^}]+)\}/g)) if (!r[1] || +r[1] <= width) box = r[2]
    return box
  }
  const want = (name: string, width: number) => {
    const lines = nameLines(name.toUpperCase(), width, BOARD_PITCH), cols = Math.max(...lines.map(l => Math.ceil(textSize(l)[0]))) + 1
    return `width:${cols * BOARD_PITCH}px;height:${nameHeight(lines.length, BOARD_PITCH)}px`
  }
  const off = [380, 288, 500, 728].flatMap(px => boardManifest.map(b => splitTitle(b.title)[0]).filter(n => boxAt(n, px) !== want(n, px)).map(n => `${n}@${px}`))
  assert('board head: the dot name\'s box follows DotName\'s wrap at 288, 380, 500 and 728 px', !off.length, off.slice(0, 5).join(', '))

  // the rules the overlay mirrors one to one
  const explore = read('src/site/app/explore.css'), phone = read('src/site/mobile/phone.css'), tokens = read('src/tokens.css')
  // ALL's and the category pages' narrow rules aside (./front-heads.ts checks those pages)
  const css = BOARD_HEAD_CSS.replaceAll('var(--rail-sans)', 'var(--sans)').replace(new RegExp(`\\.${HEAD}--list [^{}]*\\{[^}]*\\}`, 'g'), '')
  const pairs: [css: string, src: string, copy: string][] = [
    [explore, '.board-view .board-blurb', `.${HEAD}-blurb`], [explore, '.board-title', `.${HEAD}-title`],
    [explore, '.dot-name', `.${HEAD}-name`], [explore, '.board-title-sub', `.${HEAD}-sub`],
  ]
  const drift = pairs.flatMap(([src, sel, copy]) => {
    const a = rules(src, sel), b = new Set([...rules(css, copy)].filter(d => !/^(width|height):\d+px$/.test(d)))
    const extra = [...a].filter(d => !b.has(d)), lost = [...b].filter(d => !a.has(d))
    return extra.length || lost.length ? [`${sel}: page ${extra.join(' ') || '-'} / copy ${lost.join(' ') || '-'}`] : []
  })
  assert('board head: the title row and the blurb mirror the board page\'s rules (explore.css)', !drift.length, drift.join('; '))

  // the title's look is one rule with no page in front of it, so a page that shows a title can't miss it: the category
  // pages and ALL were outside its list and drew their title in the body's own type (#788). A page may only place the
  // title or take it out
  const styled = globSync('src/**/*.css', { cwd: new URL('../../', import.meta.url) }).flatMap(f => [...read(f.replaceAll('\\', '/')).replace(/\/\*[\s\S]*?\*\//g, '').matchAll(/([^{}]*\.board-title(?:-sub)?(?![\w-])[^{}]*)\{([^{}]*)\}/g)]
    .map(m => ({ f, sel: m[1].trim().replace(/\s+/g, ' '), body: m[2] })))
  const restyled = styled.filter(r => !['.board-title', '.board-title-sub'].includes(r.sel) && r.body.split(';').some(d => d.trim() && !/^\s*(grid-area|margin-top|display:\s*none)/.test(d))).map(r => `${r.f}: ${r.sel}`)
  const copyOwn = [...BOARD_HEAD_CSS.matchAll(new RegExp(`([^{}]*\\.${HEAD}-title(?![\\w-])[^{}]*)\\{([^}]*)\\}`, 'g'))].filter(m => m[1].trim() !== `.${HEAD}-title` && m[2] !== 'display:none').map(m => `copy: ${m[1].trim()}`)
  assert('board head: every page\'s title takes the one `.board-title` rule (#788)', styled.some(r => r.sel === '.board-title') && !restyled.length && !copyOwn.length, [...restyled, ...copyOwn].join('; '))

  // the boxes above the blurb, as the copy sums them: each rule it leans on, where the page writes it
  const phoneAt = block(phone, '@media (max-width: 760px), (max-height: 500px) and (pointer: coarse) {'), narrow = block(phone, '@media (max-width: 359px) {')
  const has = (src: string, sel: string, ...ds: string[]) => { const got = rules(src, sel); return ds.filter(d => !got.has(d.replace(/\s+/g, ''))).map(d => `${sel} ${d}`) }
  const lean = [
    ...has(phoneAt, '.shell', 'padding-top: 0'), ...has(phoneAt, '.topbar', 'position: sticky', 'min-height: var(--app-top)'),
    ...has(explore, '.boards-view', 'padding-top: var(--gap-action)'),
    ...has(phoneAt, '.intro-line', 'font-size: var(--fs-label-12)'), ...has(phoneAt, '.intro-line .intro-short', 'white-space: nowrap'),
    ...has(explore, '.intro-line', 'font: 400 var(--fs-copy-14)/var(--lh-body) var(--sans)'), ...has(explore, '.intro-line + .board-picker', 'margin-top: var(--gap-group)'),
    ...has(phoneAt, '.board-picker .board-groups, .board-picker .board-tabs', 'margin: 0 calc(-1 * var(--gutter))', 'flex-wrap: nowrap'),
    ...has(phoneAt, '.board-picker .board-group-tabs a', 'min-height: var(--tap)'), ...has(phoneAt, '.board-group-blurb', 'display: none'),
    ...has(phoneAt, '.board-picker .board-groups .board-all, .board-picker .board-tabs a', 'min-height: var(--tap)'),
    ...has(explore, '.board-view', 'margin-top: var(--gap-group)'),
    ...has(narrow, '.intro-line', 'display: none'), ...has(narrow, '.boards-view', 'padding-top: var(--gap-group)'), ...has(narrow, '.intro-line + .board-picker', 'margin-top: 0'),
  ]
  const copy = [
    ...has(css, `.${HEAD}-view`, 'padding-top: calc(var(--app-top) + var(--gap-action))'), ...has(css, `.${HEAD}-intro`, 'height: calc(var(--fs-label-12) * var(--lh-body))'),
    ...has(css, `.${HEAD}-picker`, 'height: calc(2 * var(--tap))'), ...has(css, `.${HEAD}-intro + .${HEAD}-picker`, 'margin-top: var(--gap-group)'),
    ...(css.includes(`@media (max-width:359px){.${HEAD}-intro{display:none}.${HEAD}-view{padding-top:calc(var(--app-top) + var(--gap-group))}.${HEAD}-intro + .${HEAD}-picker{margin-top:0}}`) ? [] : ['the 359 px block']),
    ...(css.includes(`[data-intro=off] .${HEAD}-intro{display:none}[data-intro=off] .${HEAD}-picker{margin-top:0}`) ? [] : ['the closed intro']),
    ...(/--app-top: calc\(52px \+ env\(safe-area-inset-top\)\)/.test(tokens) ? [] : ['tokens --app-top']),
  ]
  assert('board head: the boxes above the blurb (top bar, view step, intro line, picker strips, board step) are the page\'s phone rules', !lean.length && !copy.length, [...lean, ...copy].join('; '))
  const touch = read('src/site/mobile/touch.css'), shellAt = rules(block(touch, `${SHORT_TOUCH} {`), '.shell')
  const headAt = decls(`${BOARD_HEAD_CSS.slice(BOARD_HEAD_CSS.indexOf(`${SHORT_TOUCH}{`) + SHORT_TOUCH.length + 1).split('}}')[0]}}`, `.${HEAD}`)
  assert('board head: on a short touch screen the overlay\'s sides follow the shell\'s safe-area padding', shellAt.size > 0 && shellAt.size === headAt.size && [...shellAt].every(d => headAt.has(d)), `shell ${[...shellAt].join(' ')} / head ${[...headAt].join(' ')}`)

  // the theme boot marks a closed intro, as App's IntroLine reads it
  assert('board head: the theme boot sets data-intro="off" only for a closed intro line', bootIntro('off') === 'off' && bootIntro(null) === undefined && bootIntro('on') === undefined && read('src/App.tsx').includes(`localStorage.getItem('dot480:intro') !== 'off'`))

  // the app removes the class the overlay is built with; seo.ts injects it on board pages
  const removes = ['src/App.tsx', 'src/components/Board.tsx'].filter(f => !/\bdropHead\(/.test(read(f)))
  if (!read('src/site/static-head.ts').includes(`document.querySelector(\`.${HEAD}:not(`)) removes.push('src/site/static-head.ts')
  assert('board head: App and the board remove the overlay by its class', !removes.length, removes.join(', '))
  // the picker's first strip move is instant: a smooth one is a compositor scroll, and Chrome stops looking for the LCP at
  // the first one, so a board page that scrolled before its first paint had no LCP until seconds later
  assert('board head: the picker puts its strips in place without a smooth scroll the first time (#644)', /placed\.current \? scrollBehavior\(\) : 'instant'/.test(read('src/components/BoardPicker.tsx')))
  assert('board head: seo.ts puts the overlay after the root of every board page', /fill\(join\(id, 'index\.html'\), 'root', [^\n]*head\?\.body\)/.test(read('scripts/site/seo.ts')))
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  const { assert, done } = checker()
  boardHeadChecks(assert)
  done('board head checks passed')
}

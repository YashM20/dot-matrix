/**
 * SCROLLBAR (#681): the site's one scrollbar style (src/site/scroll.css) stays readable and stays out of the way of
 * the people who need the system one.
 *   - Contrast: the thumb (`--dim`) and its hover and drag colour (`--mute`) are at least 3:1 against every surface the
 *     clear track can sit on (bg, panel, surface, raised, and the ⌘K glass over the scrim), in all 14 themes and in
 *     their prefers-contrast: more roles.
 *   - Forced colors: every scrollbar rule in scroll.css sits inside `@media not (forced-colors: active)`, so a forced
 *     colours user gets the system scrollbar.
 *   - The bars hidden on purpose stay hidden (the shell log, the phone's board tabs and category chips, the sheet), and
 *     no other stylesheet hides a bar or restyles one without being listed here.
 * On its own: `pnpm exec tsx scripts/verify/scrollbar.ts` (`--table` prints the worst ratio per theme).
 */
import { readdirSync, readFileSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { generate, moreRoles } from '../../src/site/theme/accents'
import { hexToRgb, rgbToHex, wcag } from '../../src/site/theme/color'
import { THEME_TABLE } from '../../src/site/theme/table'
import type { AccentId, Scheme } from '../../src/site/theme/names'
import { checker, type Assert } from '../lib/check'
import { root } from './select'

const SCROLL_CSS = 'src/site/scroll.css'
/** The bars hidden on purpose: the stylesheet and the selector that hides it (`scrollbar-width: none` and the WebKit part). */
export const HIDDEN: { file: string; sel: string; why: string }[] = [
  { file: 'src/components/layer/palette.css', sel: '.pal-shell-log', why: 'the shell log: a screen of dot text that scrolls by line' },
  { file: 'src/site/mobile/phone.css', sel: '.board-picker .board-tabs', why: 'the phone board tabs: a swipe strip' },
  { file: 'src/site/mobile/phone.css', sel: '.board-picker .board-groups', why: 'the phone category chips (#724): a swipe strip' },
  { file: 'src/components/layer/sheet.css', sel: '.sheet', why: 'the sheet: its scroll is the drag between snap stops' },
]
/** The pages that load the style: the app and the essay (the blog, the lab and the legal pages through it). */
const LOADERS = ['src/index.css', 'src/essay/essay.css']
const MIN = 3

const read = (f: string) => readFileSync(join(root, f), 'utf8').replace(/\/\*[\s\S]*?\*\//g, m => m.replace(/[^\n]/g, ' '))
const walk = (d: string): string[] => readdirSync(join(root, d)).flatMap(n => { const p = `${d}/${n}`; return statSync(join(root, p)).isDirectory() ? walk(p) : [p] })

/** `a` at `alpha` over `b`, both hex or rgba(), as hex. */
function over(a: string, b: string, alpha = 1): string {
  const rgba = /rgba?\(([^)]+)\)/.exec(a)
  const [r, g, bl, al] = rgba ? rgba[1].split(',').map(Number) : [...hexToRgb(a).map(x => x * 255), 1]
  const top = [r, g, bl].map(x => x / 255), under = hexToRgb(b), k = alpha * (al ?? 1)
  return rgbToHex(top.map((x, i) => x * k + under[i] * (1 - k)) as unknown as readonly [number, number, number])
}

/** The worst thumb ratio per theme (and its more-contrast roles), with the surface it's worst on. */
export function contrastRows() {
  return Object.entries(THEME_TABLE).flatMap(([name, r]) => {
    const [scheme, accent] = name.split('_') as [Scheme, AccentId]
    // the ⌘K list: the glass (raised at 84%) over the scrim over the page
    const glass = over(r.raised, over(r.scrim, r.bg), .84)
    const surfaces = { bg: r.bg, panel: r.panel, surface: r.surface, raised: r.raised, glass }
    const more = moreRoles(generate(scheme, accent))
    return [['', r.dim, r.mute], [' (more)', more.dim, more.mute]].map(([tag, dim, mute]) => {
      const ratios = Object.entries(surfaces).flatMap(([s, bg]) => [['thumb', dim, s, wcag(dim, bg)], ['hover', mute, s, wcag(mute, bg)]] as const)
      const worst = (role: string) => ratios.filter(x => x[0] === role).reduce((a, b) => (b[3] < a[3] ? b : a))
      return { theme: name + tag, thumb: worst('thumb'), hover: worst('hover') }
    })
  })
}

export function scrollbarChecks(assert: Assert, table = false) {
  const rows = contrastRows()
  if (table) for (const r of rows) console.log(`  ${r.theme.padEnd(24)} thumb ${r.thumb[3].toFixed(2)} on ${r.thumb[2].padEnd(8)} hover ${r.hover[3].toFixed(2)} on ${r.hover[2]}`)
  const low = rows.flatMap(r => [r.thumb, r.hover].filter(x => x[3] < MIN).map(x => `${r.theme} ${x[0]} ${x[3].toFixed(2)} on ${x[2]}`))
  const minOf = (role: 'thumb' | 'hover') => Math.min(...rows.map(r => r[role][3])).toFixed(2)
  assert(`scrollbar: the thumb and its hover colour are ≥ ${MIN}:1 on every surface in every theme`, rows.length === 28 && !low.length,
    low.length ? low.join('; ') : `${rows.length} theme rows, worst thumb ${minOf('thumb')}:1, worst hover ${minOf('hover')}:1`)

  // forced colors: every scrollbar declaration and WebKit part in scroll.css is inside the guard
  const css = read(SCROLL_CSS)
  const open = css.indexOf('@media not (forced-colors: active)')
  let end = -1
  if (open >= 0) for (let i = css.indexOf('{', open), d = 0; i < css.length; i++) { d += css[i] === '{' ? 1 : css[i] === '}' ? -1 : 0; if (!d) { end = i; break } }
  const uses = [...css.matchAll(/scrollbar-(?:width|color)\s*:|::-webkit-scrollbar/g)].map(m => m.index!)
  assert('scrollbar: the style sits inside @media not (forced-colors: active), so forced colours keep the system bar',
    open >= 0 && end > open && uses.length >= 4 && uses.every(i => i > open && i < end), `${uses.length} scrollbar rule(s)`)
  assert('scrollbar: the colour swaps, never transitions (WebKit repaints the bar on each change)', !/transition[^;]*scrollbar/.test(css))
  assert('scrollbar: no arrow buttons in the WebKit fallback', /::-webkit-scrollbar-button[^{]*\{\s*display:\s*none/.test(css))
  const missing = LOADERS.filter(f => !/@import\s+['"][./]*site\/scroll\.css['"]/.test(read(f)))
  assert('scrollbar: the app and the essay (blog, lab, legal) both load the style', !missing.length, missing.join(', '))

  // the bars hidden on purpose stay hidden, and nothing else hides or restyles one
  const lost = HIDDEN.filter(h => {
    const src = read(h.file).replace(/\s+/g, ' ')
    const esc = h.sel.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
    const hides = new RegExp(`${esc}(?:,[^{]*)? ?\\{[^}]*scrollbar-width: none`).test(src)
    const part = new RegExp(`${esc}::-webkit-scrollbar(?:,[^{]*)? ?\\{[^}]*display: none`).test(src)
    return !hides || !part
  })
  assert('scrollbar: the bars hidden on purpose stay hidden (shell log, phone board tabs and category chips, sheet)', !lost.length,
    lost.map(h => `${h.file} ${h.sel}`).join('; '))
  const stray = walk('src').filter(f => f.endsWith('.css') && f !== SCROLL_CSS && !HIDDEN.some(h => h.file === f) && /scrollbar-(?:width|color)\s*:|::-webkit-scrollbar/.test(read(f)))
  assert('scrollbar: no other stylesheet hides or restyles a scrollbar (one style, src/site/scroll.css)', !stray.length, stray.join(', '))
}

if (process.argv[1]?.replace(/\\/g, '/').endsWith('verify/scrollbar.ts')) {
  const { assert, done } = checker('scrollbar')
  scrollbarChecks(assert, process.argv.includes('--table'))
  done('scrollbar: all checks passed')
}

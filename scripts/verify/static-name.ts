/**
 * The page's dot name in its phone static head (#794, scripts/site/static-name.ts). The board head and the card rail
 * held an empty box for the name until React's first commit, so a phone painted the name late. Here, for every board,
 * `/`, category, ABOUT and card page, at every box width a phone gives (a 320 to 760 px window):
 * - the copy's rules, run as a browser cascades them (the shared rule, then each container query in order), show
 *   exactly one SVG in the name's box, and it is the wrap DotName takes at that width (`nameLines`);
 * - that SVG is the pipeline's own frame of the wrap (`drawName`: Field → Grid Sampler → SVG renderer) in the value
 *   tone as `currentColor`, its size the box's, its marker ids its own and unique on the page;
 * - its paint is `--value`, the variable `themeTokens()` reads DotName's paint from, so the swap to React's name is the
 *   same pixels.
 * It fails on a copy with an empty name box, and on one whose rules show no wrap.
 *
 *   pnpm exec tsx scripts/verify/static-name.ts
 */
import { readFileSync } from 'node:fs'
import { pathToFileURL } from 'node:url'
import { checker, type Assert } from '../lib/check'
import { dot480 } from '../../src/engine/theme/tokens'
import { nameLines } from '../../src/components/dotNameLines'
import type { NameBox } from '../../src/components/dotNameBox'
import { widgetTitle } from '../../src/site/widget-meta'
import { widgetPresets } from '../../src/widgets'
import { BOARD_HEAD_CSS, BOARD_PITCH, HEAD, splitTitle, staticHeads } from '../site/board-head-html'
import { NAME_PITCH, RAIL, RAIL_CSS, railName } from '../site/rail-html'
import { drawName, idPrefix } from '../site/dot-name-html'
import { PHONE_MIN, phoneBoxes } from '../site/static-name'
import { boardManifest } from '../../src/widgets/manifest'
import { ALL_TITLE, categoryTitle } from '../../src/components/browse/data'
import { ABOUT_TITLE } from '../../src/components/aboutText'
import { categories } from '../../src/widgets/categories'

const read = (f: string) => readFileSync(new URL(`../../${f}`, import.meta.url), 'utf8')
const CURRENT = { ...dot480, value: 'currentColor' }

/** One rule: the narrowest box it applies at (0: always), its selector and its declarations. */
interface Rule { min: number; sel: string; decls: Record<string, string> }
/** The copy's rules that touch its name: top-level rules and `@container <name> (min-width:Npx){...}` blocks, in order. */
function nameRules(css: string, part: string): Rule[] {
  const out: Rule[] = [], at = /@container \S+ \(min-width:(\d+)px\)\{((?:[^{}]*\{[^{}]*\})*)\}|([^{}@]+)\{([^{}]*)\}/g
  const add = (min: number, sel: string, body: string) => {
    sel = sel.trim()
    if (!sel.startsWith(`.${part}-name`)) return
    out.push({ min, sel, decls: Object.fromEntries(body.split(';').filter(Boolean).map(d => { const i = d.indexOf(':'); return [d.slice(0, i).trim(), d.slice(i + 1).trim()] })) })
  }
  for (const m of css.matchAll(at)) {
    if (m[3] !== undefined) add(0, m[3], m[4])
    else for (const r of m[2].matchAll(/([^{}]+)\{([^{}]*)\}/g)) add(+m[1], r[1], r[2])
  }
  return out
}

/** The selector shapes the copy writes for its SVGs, matched against one SVG's class, with their specificity. */
function matches(sel: string, part: string, cls: string): number | undefined {
  const name = `.${part}-name`
  if (sel === `${name}>svg`) return 11
  if (sel === `${name}>.${cls}`) return 20
  const not = new RegExp(`^${name.replace(/\./g, '\\.')}>:not\\(\\.([\\w-]+)\\)$`).exec(sel)
  if (not) return not[1] === cls ? undefined : 20
  return undefined
}

/** Each SVG's `display` and the box's declarations at a box `w` px wide, cascaded as a browser does. */
function cascade(rules: Rule[], part: string, classes: string[], w: number): { shown: string[]; box: Record<string, string> } {
  const live = rules.filter(r => r.min <= w), box: Record<string, string> = {}
  for (const r of live) if (r.sel === `.${part}-name`) Object.assign(box, r.decls)
  const shown = classes.filter(cls => {
    let best = -1, display = 'inline'
    for (const r of live) {
      const s = matches(r.sel, part, cls)
      if (s !== undefined && r.decls.display && s >= best) { best = s; display = r.decls.display }
    }
    return display !== 'none'
  })
  return { shown, box }
}

/** An SVG as the pipeline wrote it: its class dropped, its namespace back and its marker ids under the renderer's prefix. */
const normal = (svg: string, prefix: string) => svg.replace(/^<svg class="[^"]+" /, '<svg xmlns="http://www.w3.org/2000/svg" ').replaceAll(prefix, '@id@')

/** One copy: what is wrong with its name at the phone's box widths (empty: the name shows right at every one). */
export function nameProblems(head: string, body: string, part: string, upper: string, pitch: number, box: NameBox, shared: string): string[] {
  const css = shared + [...head.matchAll(/<style>([\s\S]*?)<\/style>/g)].map(m => m[1]).join('')
  const inBox = new RegExp(`<(?:span|div) class="${part}-name">((?:<svg[\\s\\S]*?</svg>)*)</(?:span|div)>`).exec(body)?.[1]
  if (!inBox) return ['an empty name box']
  const svgs = new Map([...inBox.matchAll(/<svg class="([\w-]+)"[\s\S]*?<\/svg>/g)].map(m => [m[1], m[0]]))
  const ids = [...body.matchAll(/\bid="([^"]+)"/g)].map(m => m[1])
  const out: string[] = []
  if (new Set(ids).size !== ids.length) out.push('a marker id twice')
  if (ids.some(id => !id.startsWith('sn'))) out.push('a marker id outside the copy\'s prefix')
  const [lo, hi] = phoneBoxes(box), rules = nameRules(css, part), seen = new Map<string, string>()
  // the cascade only changes at a rule's width, and the wrap where `nameLines` says: the widths between reuse the last
  const steps = new Set(rules.map(r => r.min))
  let last = '', state = cascade(rules, part, [...svgs.keys()], lo)
  for (let w = lo; w <= Math.ceil(hi); w++) {
    const lines = nameLines(upper, w, pitch), key = lines.join('\n')
    if (key !== last || steps.has(w)) state = cascade(rules, part, [...svgs.keys()], w)
    last = key
    const { shown, box: size } = state
    if (shown.length !== 1) { out.push(`${shown.length} wraps shown at ${w} px`); break }
    const cls = shown[0], svg = svgs.get(cls)!
    if (seen.has(cls) && seen.get(cls) !== key) { out.push(`${cls} stands for two wraps`); break }
    if (!seen.has(cls)) {
      seen.set(cls, key)
      const frame = drawName(lines, pitch, CURRENT), prefix = idPrefix(frame.svg) ?? '', own = /\bid="(sn\d+-)/.exec(svg)?.[1] ?? '@none@'
      if (normal(svg, own) !== frame.svg.replaceAll(prefix, '@id@')) { out.push(`${cls} at ${w} px is not the pipeline's frame of ${JSON.stringify(lines)}`); break }
    }
    const [, sw, sh] = /width="(\d+)" height="(\d+)"/.exec(svg) ?? []
    if (size.height !== `${sh}px` || (size.width !== undefined && size.width !== `${sw}px`)) { out.push(`at ${w} px the box is ${size.width ?? 'auto'} × ${size.height}, the SVG ${sw} × ${sh}`); break }
  }
  return out
}

export function staticNameChecks(assert: Assert) {
  // the board heads: `/`, every board, category and ABOUT, each with its title's name
  const titles = new Map<string, string>([['/', ALL_TITLE], ['/about/', ABOUT_TITLE], ...boardManifest.map(b => [`/${b.id}/`, b.title] as [string, string]), ...categories.map(c => [`/${c.id}/`, categoryTitle(c)] as [string, string])])
  const heads = staticHeads(), wrongHead: string[] = []
  for (const [path, h] of heads) {
    const title = titles.get(path)
    const p = title ? nameProblems(h.head, h.body, HEAD, splitTitle(title)[0].toUpperCase(), BOARD_PITCH, 'title', BOARD_HEAD_CSS) : ['no title']
    if (p.length) wrongHead.push(`${path}: ${p.join('; ')}`)
  }
  assert(`static name: every board head (${heads.length} pages) shows its name's pipeline frame at every phone box width (${PHONE_MIN} to 760 px windows)`, !wrongHead.length, wrongHead.slice(0, 4).join(' | '))

  // the card rails: every card's name as its rail builds it (`railName`), in its box (scripts/verify/card-rail.ts checks
  // each card page's rail carries it)
  const names = [...new Set(widgetPresets.map(p => p.name))], wrongRail: string[] = []
  for (const name of names) {
    const n = railName(name), p = nameProblems(`<style>${n.css}</style>`, `<div class="${RAIL}-name">${n.svgs}</div>`, RAIL, widgetTitle(name).toUpperCase(), NAME_PITCH, 'rail', RAIL_CSS)
    if (p.length) wrongRail.push(`${name}: ${p.join('; ')}`)
  }
  assert(`static name: every card's rail name (${names.length} names) is its name's pipeline frame at every phone box width`, names.length > 200 && !wrongRail.length, wrongRail.slice(0, 4).join(' | '))

  // the paint: the copy's SVG takes `--value`, the variable DotName's paint is read from
  const svgRule = (css: string, part: string) => new RegExp(`\\.${part}-name>svg\\{[^}]*color:var\\(--value\\)`).test(css)
  assert('static name: the copy paints in `--value`, the variable themeTokens() reads the value tone from, and its markers in currentColor',
    svgRule(BOARD_HEAD_CSS, HEAD) && svgRule(RAIL_CSS, RAIL) && /\['value', '--value'\]/.test(read('src/site/theme/theme.ts'))
    && heads.every(([, h]) => [...h.body.matchAll(/\bfill="([^"]+)"/g)].every(m => m[1] === 'none' || m[1] === 'currentColor')))

  // the check catches the gap it was written for: an empty box, and rules that show no wrap
  const [, audio] = heads.find(([p]) => p === '/audio/') ?? heads[0], upper = splitTitle(titles.get('/audio/') ?? '')[0].toUpperCase()
  const empty = nameProblems(audio.head, audio.body.replace(/(<span class="dot-board-name">)[\s\S]*?(<\/span>)/, '$1$2'), HEAD, upper, BOARD_PITCH, 'title', BOARD_HEAD_CSS)
  const hidden = nameProblems(audio.head.replace(/\{display:block\}/g, '{}'), audio.body, HEAD, upper, BOARD_PITCH, 'title', BOARD_HEAD_CSS)
  const swapped = nameProblems(audio.head, audio.body.replace('class="dot-board-w0"', 'class="x"').replace('class="dot-board-w1"', 'class="dot-board-w0"').replace('class="x"', 'class="dot-board-w1"'), HEAD, upper, BOARD_PITCH, 'title', BOARD_HEAD_CSS)
  assert('static name: the check fails on an empty name box, on rules that show no wrap and on two wraps swapped (/audio/)',
    empty.length > 0 && hidden.length > 0 && swapped.length > 0, `${empty[0]} | ${hidden[0]} | ${swapped[0]}`)
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  const { assert, done } = checker()
  staticNameChecks(assert)
  done('static name checks passed')
}

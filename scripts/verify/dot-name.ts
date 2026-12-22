/**
 * The built dot names (#794): every page's name, drawn at build time (scripts/site/dot-name-html.ts), is what the
 * pipeline draws live, so DotName's first frame from the page's table (src/components/dotNameTable.ts) has the same
 * pixels as a sample.
 * - Every wrap the site can give a name (any box width, `nameLines`) has an entry.
 * - Each entry, filled in for a theme, is the SVG renderer's markup for a live sample of the name's layers, and shows the
 *   same dots: every board, category, ALL and ABOUT title at the board pitch and every card name at the card pitch, in
 *   both schemes; every accent theme and an odd custom paint on a few names.
 * - DotName renders the same DOM from the table as through DotCanvas (server markup, ids aside).
 * - The build puts each page's own name in its head, as the page's components title it.
 *
 *   pnpm exec tsx scripts/verify/dot-name.ts
 */
import React, { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { readFileSync } from 'node:fs'
import { pathToFileURL } from 'node:url'
import { checker, type Assert } from '../lib/check'
import { boardManifest } from '../../src/widgets/manifest'
import { categories } from '../../src/widgets/categories'
import { widgetPresets } from '../../src/widgets'
import { ALL_TITLE, categoryTitle } from '../../src/components/browse/data'
import { ABOUT_TITLE } from '../../src/components/aboutText'
import { widgetTitle } from '../../src/site/widget-meta'
import { ACCENTS, SCHEMES } from '../../src/site/theme/names'
import { tokensOf } from '../../src/site/theme/tokens'
import { nameLines } from '../../src/components/dotNameLines'
import { DotName } from '../../src/components/DotName'
import { textSize } from '../../src/engine/layout'
import { builtName, nameKey, setNameTable } from '../../src/components/dotNameTable'
import { toneColor } from '../../src/engine/sampler/tone'
import type { ThemeTokens } from '../../src/engine/types'
import { BOARD_PITCH, splitTitle } from '../site/board-head-html'
import { NAME_PITCH } from '../site/rail-html'
import { drawName, idPrefix, nameEntries, nameTableHead } from '../site/dot-name-html'

// tsx builds src/*.tsx here with the classic JSX runtime, which calls a global React (as in ./card-rail.ts)
Object.assign(globalThis, { React })
const read = (p: string) => readFileSync(new URL(`../../${p}`, import.meta.url), 'utf8')

/** Every name a built page carries, with its pitch. */
export function builtNames(): [name: string, pitch: number][] {
  const titles = [...boardManifest.map(b => b.title), ...categories.map(categoryTitle), ALL_TITLE, ABOUT_TITLE]
  const cards = [...new Set(widgetPresets.map(p => widgetTitle(p.name)))]
  return [...titles.map(t => [splitTitle(t)[0], BOARD_PITCH] as [string, number]), ...cards.map(c => [c, NAME_PITCH] as [string, number])]
}

/** The page table's entry for `lines` in `theme`, against the renderer's markup for a live sample of them (ids under the same prefix). */
function matches(lines: string[], pitch: number, theme: ThemeTokens): boolean {
  const live = drawName(lines, pitch, theme), prefix = idPrefix(live.svg)!
  const built = builtName(pitch, lines.join('\n'), toneColor('value', 1, theme), prefix)
  return !!built && built.svg === live.svg && built.dots === live.dots
}

export function dotNameChecks(assert: Assert): void {
  const names = builtNames(), dark = tokensOf('dark', 'signal'), light = tokensOf('light', 'signal')
  const missing: string[] = [], off: string[] = []
  let wraps = 0
  try {
    for (const [name, pitch] of names) {
      const table = nameEntries(name, pitch), upper = name.toUpperCase()
      setNameTable(table)
      // every width a box can have: past the one-line width every wider box gives that one line
      const widths = [0, ...Array.from({ length: (Math.ceil(textSize(upper)[0]) + 4) * pitch }, (_, i) => i + 1)]
      for (const w of widths) { const key = nameKey(pitch, nameLines(upper, w, pitch).join('\n')); if (!table[key]) missing.push(`${name}@${w}px`) }
      for (const key of Object.keys(table)) {
        wraps++
        const lines = key.slice(key.indexOf('|') + 1).split('\n')
        for (const theme of [dark, light]) if (!matches(lines, pitch, theme)) off.push(`${name} (${lines.length} lines, ${theme === dark ? 'dark' : 'light'})`)
      }
    }
    assert(`dot names: every wrap a box of any width gives has a built entry (${names.length} names, ${wraps} wraps)`, !missing.length, missing.slice(0, 5).join(', '))
    assert('dot names: every built wrap is the renderer\'s markup for a live sample, with the same dots, in both schemes', !off.length, off.slice(0, 5).join(', '))

    // every accent theme and an odd custom paint (quote and replacement patterns) on a short, a long and a card name
    const themes = [...SCHEMES.flatMap(s => ACCENTS.map(a => tokensOf(s, a))), { ...dark, value: 'rgb(1 2 3 / "$&")' }]
    const few = [names[0], names.find(([n]) => n.includes('AUDIO')) ?? names[1], names[names.length - 1]]
    const offTheme = few.flatMap(([name, pitch]) => {
      const table = nameEntries(name, pitch)
      setNameTable(table)
      return Object.keys(table).flatMap(key => themes.filter(t => !matches(key.slice(key.indexOf('|') + 1).split('\n'), pitch, t)).map(t => `${name}: ${t.value}`))
    })
    // the comparison catches one dot a step off
    const [dn, dp] = names[0], moved = nameEntries(dn, dp), [k0] = Object.keys(moved)
    moved[k0] = [moved[k0][0], moved[k0][1].replace(/ (\d+) 0\b/, (_, n: string) => ` ${n} 1`)]
    setNameTable(moved)
    assert('dot names: the comparison fails for a built name with one dot moved', !matches(k0.slice(k0.indexOf('|') + 1).split('\n'), dp, dark))
    assert(`dot names: the built markup matches the live one in every theme (${themes.length}) and a custom paint`, !offTheme.length, offTheme.slice(0, 5).join(', '))

    // the same DOM from the table as from DotCanvas's SVG frame on OLED (ids aside): board pitch and card pitch
    const ids = (s: string) => s.replace(/\b[dn][0-9a-z]+-/g, '#-')
    const dom = [['World', BOARD_PITCH], ['Pond koi', NAME_PITCH]].filter(([text, pitch]) => {
      setNameTable(null)
      const live = renderToStaticMarkup(createElement(DotName, { text: text as string, pitch: pitch as number }))
      setNameTable(nameEntries(text as string, pitch as number))
      const built = renderToStaticMarkup(createElement(DotName, { text: text as string, pitch: pitch as number }))
      return !/<svg/.test(live) || ids(live) !== ids(built) || /\bd[0-9a-z]+-0/.test(built)
    })
    assert('dot names: DotName draws the same DOM from the built name as through DotCanvas, with its own marker ids', !dom.length, dom.map(d => d[0]).join(', '))
  } finally { setNameTable(undefined) }

  // the head's JSON never closes its <script>
  const head = nameTableHead([['AUDIO / MIDI / INTERPRETER', BOARD_PITCH]])
  assert('dot names: the head\'s table is JSON with no `<` inside its script', head.split('<').length === 3 && JSON.parse(head.slice(head.indexOf('>') + 1, head.lastIndexOf('</'))) !== null)

  // the build puts each page's name in its head, and the pages title themselves the same way
  const seo = read('scripts/site/seo.ts')
  const wired = ['titleName(ALL_TITLE)', 'titleName(categoryTitle(c))', 'titleName(boardMeta(id)!.title)', 'titleName(ABOUT_TITLE)', 'nameTableHead([[widgetTitle(preset.name), NAME_PITCH]])'].filter(s => !seo.includes(s))
  const titled = [
    ['src/components/browse/Browse.tsx', '<BoardTitle title={ALL_TITLE}'], ['src/components/browse/Category.tsx', '<BoardTitle title={categoryTitle(c)}'],
    ['src/components/About.tsx', '<BoardTitle title={ABOUT_TITLE}'], ['src/components/Board.tsx', '<BoardTitle title={board.title}'],
    ['src/components/widget/WidgetPage.tsx', 'const name = widgetTitle(preset.name)'], ['src/components/widget/CardRail.tsx', `<DotName text={name} pitch={${NAME_PITCH}} box="rail" />`],
    ['src/components/DotName.tsx', `pitch = ${BOARD_PITCH},`],
  ].filter(([f, s]) => !read(f).includes(s)).map(([f]) => f)
  assert('dot names: seo.ts puts every page\'s own name in its head, titled as its components title it', !wired.length && !titled.length, [...wired, ...titled].join(', '))
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  const { assert, done } = checker()
  dotNameChecks(assert)
  done('dot name checks passed')
}

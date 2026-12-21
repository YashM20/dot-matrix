/**
 * ALL's off-screen slots (#707, src/components/browse/Browse.css): the browser skips the slots far from the screen
 * (`content-visibility: auto`) and sizes each skipped one from CSS alone, so the size has to be the size it renders at.
 *  - the skip rule is on ALL's own grid from a later row on, and on a category page's grids (one level down, one per
 *    board) past its first board's first rows (#794), with a `contain-intrinsic-size` built from the column count Browse.tsx shares (`--browse-cols`),
 *    the grid's width, the card cap and the row's height;
 *  - that row height is CardRow.css's row: its height and its step under the card, on a mouse and on touch;
 *  - the slot's spill (padding in, margin out) covers what the row reaches past the slot, an icon's 24 px band and a
 *    touch action's 44 px hit area, and stays inside the grid gap;
 *  - an open MORE menu turns the skip off, so its slot paints the menu over the next row.
 * In a browser the ALL probe (scripts/site/browse-browser.ts, ./browse-skip.ts) checks the sizes, the scroll, Tab and Back.
 * On its own: `pnpm exec tsx scripts/verify/all-rows.ts`.
 */
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { checker, type Assert } from '../lib/check'
import { root } from './select'

const TOUCH = '@media (hover: none), (pointer: coarse)'
const read = (f: string) => readFileSync(join(root, f), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '')

/** The top-level text of `css` (`media` empty), or the text inside its `media` block. */
function scope(css: string, media = ''): string {
  if (!media) return css.replace(/@media[^{]*\{(?:[^{}]*\{[^{}]*\})*[^{}]*\}/g, '')
  const at = css.indexOf(`${media} {`)
  if (at < 0) return ''
  let depth = 0, i = css.indexOf('{', at)
  const from = i + 1
  for (; i < css.length; i++) { if (css[i] === '{') depth++; else if (css[i] === '}' && --depth === 0) break }
  return css.slice(from, i)
}
/** The declarations of the rule whose selector is exactly `sel` in `text`, as a map. */
function rule(text: string, sel: string): Map<string, string> {
  const out = new Map<string, string>()
  for (const m of text.matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
    if (!m[1].split(',').map(s => s.trim().replace(/\s+/g, ' ')).includes(sel)) continue
    for (const d of m[2].split(';')) { const k = d.indexOf(':'); if (k > 0) out.set(d.slice(0, k).trim(), d.slice(k + 1).trim()) }
  }
  return out
}

export function allRowsChecks(assert: Assert) {
  const browse = read('src/components/browse/Browse.css'), row = read('src/components/CardRow.css'), tokens = read('src/tokens.css')
  const tsx = readFileSync(join(root, 'src/components/browse/Browse.tsx'), 'utf8'), cat = readFileSync(join(root, 'src/components/browse/Category.tsx'), 'utf8')
  const token = (name: string): number => {
    const v = new RegExp(`${name}:\\s*([^;]+);`).exec(tokens)?.[1].trim() ?? ''
    const ref = /^var\((--[\w-]+)\)$/.exec(v)
    return ref ? token(ref[1]) : Number.parseFloat(v)
  }
  /** A length in px: `16px`, `0`, `var(--x)` or `calc(a + b)` of those. */
  const px = (v: string | undefined): number => {
    if (v === undefined) return Number.NaN
    const s = v.trim(), sum = /^calc\((.+)\)$/.exec(s)
    if (sum) return sum[1].split('+').reduce((n, t) => n + px(t), 0)
    const ref = /^var\((--[\w-]+)\)$/.exec(s)
    return ref ? token(ref[1]) : Number.parseFloat(s)
  }

  const grid = '.browse > .browse-grid', item = `${grid} > .browse-item`
  const skip = [...browse.matchAll(/\.browse > \.browse-grid > \.browse-item:nth-child\(n \+ (\d+)\)\s*\{([^}]*)\}/g)]
  const decl = skip[0]?.[2] ?? '', from = Number(skip[0]?.[1])
  assert('all-rows: one skip rule, on ALL\'s own grid, from a later row on', skip.length === 1 && from > 1 && /content-visibility:\s*auto/.test(decl), `${skip.length} rules, from slot ${from}`)
  const size = /contain-intrinsic-size:\s*([^;]+)/.exec(decl)?.[1].trim() ?? ''
  assert('all-rows: a skipped slot is sized from the columns, the grid\'s width, the card cap and the row',
    /^none calc\(/.test(size) && ['--browse-cols', '100cqi', '--card-max', '--spacing-cardGap', '--slot-row'].every(k => size.includes(k)), size)
  assert('all-rows: ALL shares its column count with the CSS', /style=\{\{ '--browse-cols': cols \}/.test(tsx))

  // a category page (#794): its grids sit one level down, one per board, and skip the same way past the first board's
  // first two rows, sized by the same rule from the column count `categoryCols` shares
  const cols = readFileSync(join(root, 'src/components/browse/categoryCols.ts'), 'utf8')
  const catGrid = '.category-sub > .browse-grid', catItem = `${catGrid} > .browse-item`
  const catSkip = rule(scope(browse), catItem)
  assert('all-rows: a category page\'s grids sit inside a section per board', /<section[^>]*className="category-sub"[\s\S]*?<ul className="browse-grid"/.test(cat))
  assert('all-rows: a category page skips its slots, sized as ALL\'s are', catSkip.get('content-visibility') === 'auto' && catSkip.get('contain-intrinsic-size') === size,
    `${catSkip.get('content-visibility')}; ${catSkip.get('contain-intrinsic-size')}`)
  const lead = [...browse.matchAll(/\.category-sub:first-of-type > \.browse-grid > \.browse-item:nth-child\(-n \+ (\d+)\)\s*\{([^}]*)\}/g)]
  assert('all-rows: a category page renders its first board\'s first rows as ALL does', lead.length === 1 && Number(lead[0][1]) === from - 1 && /content-visibility:\s*visible/.test(lead[0][2]),
    `${lead.length} rules, up to slot ${lead[0]?.[1]} (ALL skips from ${from})`)
  assert('all-rows: a category page shares its column count with the CSS, without a render or a layout read of its own',
    /<section ref=\{categoryCols\} className="browse category"/.test(cat) && /setProperty\('--browse-cols'/.test(cols) && /new ResizeObserver\(\(\) => set\(colsOf\(grid\)\)\)/.test(cols),
    'Category.tsx\'s section takes categoryCols, which sets --browse-cols from a ResizeObserver')

  // the cards of a grid take turns as a board's do (#794): each slot passes its place to its card as `boardOrder`, so cards
  // entering together redraw on alternate frames (src/engine/clock.ts) instead of all in one
  const slotTsx = readFileSync(join(root, 'src/components/browse/Slot.tsx'), 'utf8')
  assert('all-rows: ALL\'s and a category page\'s cards take turns by their place in the grid',
    /<DotWidget [^>]*boardOrder=\{order\}/.test(slotTsx) && /<Card row=\{r\} tick=\{tick\} order=\{order\} \/>/.test(slotTsx)
    && [tsx, cat].every(f => /<Slot key=\{r\.slug\} row=\{r\} order=\{i\}/.test(f)), 'Slot passes order to DotWidget; Browse and Category pass each slot\'s index')

  // the row: CardRow.css's height and its step under the card, on a mouse and on touch
  const mouseRow = rule(scope(row), '.dot-card-row'), touchRow = rule(scope(row, TOUCH), '.dot-card-row')
  const rowMouse = px(mouseRow.get('height')) + px(mouseRow.get('margin-top'))
  const rowTouch = px(touchRow.get('height') ?? mouseRow.get('height')) + px(touchRow.get('margin-top') ?? mouseRow.get('margin-top'))
  const mouse = rule(scope(browse), grid), touch = rule(scope(browse, TOUCH), grid)
  const slotMouse = px(mouse.get('--slot-row')), slotTouch = px(touch.get('--slot-row'))
  assert('all-rows: the slot\'s row height is CardRow\'s row on a mouse', slotMouse === rowMouse && rowMouse > 0, `${slotMouse} px, the row is ${rowMouse} px`)
  assert('all-rows: the slot\'s row height is CardRow\'s row on touch', slotTouch === rowTouch && rowTouch > 0, `${slotTouch} px, the row is ${rowTouch} px`)

  // the spill: what the row reaches past the slot, inside the gap
  const gap = token('--spacing-cardGap'), spillMouse = px(mouse.get('--slot-spill')), spillTouch = px(touch.get('--slot-spill'))
  const bandMouse = (token('--tap-min') - px(mouseRow.get('height'))) / 2, hitTouch = token('--tap') - px(touchRow.get('height'))
  assert('all-rows: the spill covers an icon\'s band on a mouse and a touch hit area, inside the gap',
    spillMouse >= bandMouse && spillTouch >= hitTouch && spillMouse <= gap && spillTouch <= gap, `mouse ${spillMouse} (band ${bandMouse}), touch ${spillTouch} (hit ${hitTouch}), gap ${gap}`)
  const it = rule(scope(browse), item)
  assert('all-rows: the slot takes the spill in as padding and gives it back as margin',
    it.get('padding-bottom') === 'var(--slot-spill)' && it.get('margin-bottom') === 'calc(-1 * var(--slot-spill))', JSON.stringify([...it]))
  assert('all-rows: an open MORE menu turns the skip off', rule(scope(browse), `${item}:has(> .dot-card-row.open)`).get('content-visibility') === 'visible')
  // a category page's grids take the same row, spill and open menu (one rule each with ALL's, so they can't drift apart)
  const same = (a: Map<string, string>, b: Map<string, string>) => a.size > 0 && JSON.stringify([...a]) === JSON.stringify([...b])
  const spillOf = (sel: string) => new Map([...rule(scope(browse), sel)].filter(([k]) => /^(padding|margin)-bottom$/.test(k)))
  assert('all-rows: a category page\'s slots take ALL\'s row height, spill and open menu',
    same(rule(scope(browse), grid), rule(scope(browse), catGrid)) && same(rule(scope(browse, TOUCH), grid), rule(scope(browse, TOUCH), catGrid))
    && same(spillOf(item), spillOf(catItem)) && rule(scope(browse), `${catItem}:has(> .dot-card-row.open)`).get('content-visibility') === 'visible')
}

if (process.argv[1]?.replace(/\\/g, '/').endsWith('verify/all-rows.ts')) {
  const { assert, done } = checker('all-rows')
  allRowsChecks(assert)
  done('all-rows: all checks passed')
}

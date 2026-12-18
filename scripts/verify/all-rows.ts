/**
 * ALL's off-screen slots (#707, src/components/browse/Browse.css): the browser skips the slots far from the screen
 * (`content-visibility: auto`) and sizes each skipped one from CSS alone, so the size has to be the size it renders at.
 *  - the skip rule is on ALL's own grid only (a category page's grids sit one level down and keep every slot rendered),
 *    from a later row on, with a `contain-intrinsic-size` built from the column count Browse.tsx shares (`--browse-cols`),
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
  assert('all-rows: a category page\'s grids sit inside a section, not under .browse itself (no skip there)',
    /<section[^>]*className="category-sub"[\s\S]*?<ul className="browse-grid"/.test(cat) && !/--browse-cols/.test(cat))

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
}

if (process.argv[1]?.replace(/\\/g, '/').endsWith('verify/all-rows.ts')) {
  const { assert, done } = checker('all-rows')
  allRowsChecks(assert)
  done('all-rows: all checks passed')
}

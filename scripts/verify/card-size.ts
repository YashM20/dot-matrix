/**
 * Every board shows its cards at one size, and only the visitor's CARD SIZE changes it (the owner's rule, DESIGN.md ›
 * Board grid). So no board but a board of wide cards may set a layout of its own, and no stylesheet may size the board
 * grid by what a board is. DASHBOARD and AUDIO once showed 4 smaller cards a row between boards of 3.
 * The columns themselves are read in a browser by scripts/site/layout.ts (`cols`, `size-*`).
 *
 *   tsx scripts/verify/card-size.ts
 */
import { readFileSync } from 'node:fs'
import { boardManifest, type BoardMeta } from '../../src/widgets/manifest'
import { VIEWPORTS, boardGrid } from '../lib/viewport'
import { checker, type Assert } from '../lib/check'
import { CARD_GAP, CARD_MIN } from '../site/board-head-html'

const css = (f: string) => readFileSync(new URL(`../../${f}`, import.meta.url), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '')

export function cardSizeChecks(assert: Assert) {
  const own = (boardManifest as readonly BoardMeta[]).filter(b => b.density && b.density !== 'standard').map(b => `${b.id} ${b.density}`)
  assert('card size: only the board of wide cards (FRAMES) has a layout of its own', own.join() === 'frames wide', own.join(', '))

  const grid = ['src/components/Board.css', 'src/site/app/grid.css', 'src/components/browse/Browse.css'].map(css).join('\n')
  const kinds = [...new Set([...grid.matchAll(/data-density="(\w+)"/g)].map(m => m[1]))].sort()
  assert('card size: the grid styles know standard and wide boards only', kinds.join() === 'standard,wide', kinds.join(', '))
  const sets = [...grid.matchAll(/--card-min\s*:/g)].length, tokens = [...css('src/tokens.css').matchAll(/--card-min(?:-\w+)?\s*:/g)].length
  assert('card size: --card-min is set once, in tokens.css, and no grid overrides it', sets === 0 && tokens === 1, `${sets} in the grids, ${tokens} in tokens.css`)

  // the card page: a wide card keeps its own shape there too (its square ran the caption on behind the footer)
  const frame = css('src/components/widget/WidgetPage-frame.css'), pageTsx = readFileSync(new URL('../../src/components/widget/WidgetPage.tsx', import.meta.url), 'utf8')
  assert("card size: a wide card keeps its grid's shape on its own page",
    /\.wp-stage\[data-wide\] > \.dot-card\s*\{\s*aspect-ratio:\s*auto/.test(frame) && /data-wide=\{preset\.grid\.cols > preset\.grid\.rows \|\| undefined\}/.test(pageTsx))

  // no rule picks a board (its id, a card of its own) to give it other columns: every track list and column cap is one of the known ones
  const rules = [...grid.matchAll(/([^{}]+)\{([^{}]*)\}/g)].filter(([, , body]) => /(?:^|[;\s])(?:--cols|--board-cols-\w+|grid-template-columns)\s*:/.test(body)).map(([, sel]) => sel.trim().replace(/\s+/g, ' ')).filter(sel => sel.includes('board-grid'))
  const known = ['.board-grid', '.board-grid[data-density="wide"]', ':root[data-grid="ruled"] .board-grid', ':root[data-grid="ruled"] .board-grid[data-density="wide"]'], odd = rules.filter(r => !known.includes(r))
  assert('card size: no style rule gives one board other columns', rules.length > 0 && !odd.length, odd.join('; ') || `${rules.length} rules`)

  const min = Number(/--card-min:\s*(\d+)px/.exec(css('src/tokens.css'))?.[1]), cols = VIEWPORTS.map(v => `${v.id}: ${boardGrid('standard', v).cols}`)
  assert("card size: the bench's model of the grid has the site's 3 columns on a laptop and 1 on a phone", min === 240 && cols.join() === '1280: 3,390: 1', `--card-min ${min}, ${cols.join(', ')}`)
  const tokensCss = css('src/tokens.css'), step = /--spacing-cardGap:\s*var\((--[\w-]+)\)/.exec(tokensCss)?.[1], gap = Number(new RegExp(`${step}:\\s*(\\d+)px`).exec(tokensCss)?.[1])
  assert("card size: a one-card board's static head takes its second column where the grid does", CARD_MIN === min && CARD_GAP === gap, `${CARD_MIN} + ${CARD_GAP}, tokens ${min} + ${gap}`)
}

if (process.argv[1]?.replace(/\\/g, '/').endsWith('verify/card-size.ts')) {
  const { assert, done } = checker('card-size')
  cardSizeChecks(assert)
  done('card size checks pass')
}

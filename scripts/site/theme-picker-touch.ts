/** The theme picker probe's CARD SIZE group and the phone's TOOLS › THEME sheet (scripts/site/theme-picker.ts). */
import { centreOf, check, click, firstRow, js, key, open, palette, shot, sleep, solid, tap, vts, waitFor, type Box } from './theme-picker-kit'

export async function cardSizeChecks(btn: Box): Promise<void> {
  // ── CARD SIZE (src/site/cards.ts): a radio group under the theme; a pick reflows the grid, persists, survives a reload ──
  const cardsSel = '.theme-pop .theme-cards [role=radiogroup]'
  await open('/components/')
  await waitFor('!!document.querySelector(".board-grid canvas, .board-grid svg")', 10000)
  check('card size: LARGE by default (data-cards="l", 3 cards in the first row at 1280)', await js(`document.documentElement.dataset.cards`) === 'l' && await js(firstRow) === 3, String(await js(firstRow)))
  await click(btn.x, btn.y)
  await waitFor(`!!document.querySelector(${JSON.stringify(cardsSel)})`, 3000)
  const group = await js(`(() => { const g = document.querySelector(${JSON.stringify(cardsSel)}); const r = [...g.querySelectorAll('[role=radio]')]; return { label: g.getAttribute('aria-label'), names: r.map(b => b.getAttribute('aria-label')), checked: r.map(b => b.getAttribute('aria-checked')), tab: r.map(b => b.tabIndex) } })()`) as { label: string; names: string[]; checked: string[]; tab: number[] }
  check('card size: a labelled radio group of three named radios, LARGE checked and the only tab stop', group.label === 'Card size' && group.names.length === 3 && group.names.every(n => /^(large|medium|compact): /.test(n)) && group.checked.join() === 'true,false,false' && group.tab.join() === '0,-1,-1', JSON.stringify(group))
  const compact = (await centreOf(`${cardsSel} [role=radio]:nth-child(3)`))!
  // the card and its DotCanvas root: an SVG card swaps its <svg> for each new dot list, and the enter transient draws on a
  // canvas before handing back to SVG, so the drawing element itself changes without any re-mount
  const card0 = `(c => [c, c?.querySelector('.dot-a11y-root')])(document.querySelector('.board-grid > .dot-slot > .dot-card:has(.dot-a11y-root)'))`
  await js(`window.__card0 = ${card0}`)
  await click(compact.x, compact.y)
  check('card size: a click on COMPACT sets data-cards="s", stores it and reflows to 4 a row at 1280', await waitFor(`document.documentElement.dataset.cards === 's' && localStorage.getItem('dot480:cards') === 's' && ${firstRow} === 4`, 3000), String(await js(firstRow)))
  check('card size: nothing re-mounts (the first interactive card keeps its element and its DotCanvas root)', await js(`(() => { const [c, r] = window.__card0, [c1, r1] = ${card0}; return !!c && !!r && c.isConnected && r.isConnected && c1 === c && r1 === r })()`) === true)
  check('card size: the popover stays open', await js('!!document.querySelector(".theme-pop")') === true)
  await js(`document.querySelector('${cardsSel} [aria-checked=true]').focus()`)
  await key('ArrowLeft', 'ArrowLeft', 37)
  check('card size: ArrowLeft picks MEDIUM and moves focus with it', await waitFor(`document.documentElement.dataset.cards === 'm' && document.activeElement?.getAttribute('aria-checked') === 'true' && /^medium/.test(document.activeElement.getAttribute('aria-label'))`, 2000))
  await key('Escape', 'Escape', 27)
  await open('/components/', { keep: true })
  await waitFor('!!document.querySelector(".board-grid canvas, .board-grid svg")', 10000)
  check('card size: a reload keeps MEDIUM (4 a row at 1280)', await js(`document.documentElement.dataset.cards`) === 'm' && await js(firstRow) === 4, String(await js(firstRow)))
  await palette('card size large', /Card size: large/)
  check('⌘K "card size large" ranks "Card size: large" first', (await js(`document.querySelector('.pal-item')?.textContent`) as string)?.includes('Card size: large'))
  await key('Enter', 'Enter', 13)
  check('…and runs it (3 a row, stored)', await waitFor(`document.documentElement.dataset.cards === 'l' && localStorage.getItem('dot480:cards') === 'l' && ${firstRow} === 3`, 3000))
}

export async function touchChecks(): Promise<void> {
  // ── touch: TOOLS › THEME ── (on a board: `/` is ALL, #315, and the card-size checks count a board's grid)
  await open('/henry/', { phone: true })
  check('phone: the header THEME button is hidden', await js(`getComputedStyle(document.querySelector('.theme-switch')).display === 'none'`) === true)
  const tools = (await centreOf('.tabbar button[aria-haspopup]'))!
  await tap(tools.x, tools.y)
  check('TOOLS opens a sheet with a THEME section', await waitFor('!!document.querySelector(".tools-sheet[open] .theme-ctl")', 6000))
  await sleep(700) // the sheet scrolls to its open stop
  await shot('sheet')
  const sizes = await js(`[...document.querySelectorAll('.tools-sheet .theme-ctl :is([role=radio], [role=option], .theme-share)')].map(e => { const r = e.getBoundingClientRect(); return [e.getAttribute('aria-label') || e.textContent, Math.round(r.width), Math.round(r.height)] })`) as [string, number, number][]
  const small = sizes.filter(([, w, h]) => w < 44 || h < 44)
  // 3 schemes, 8 swatches, the share switch, and DISPLAY's 3 card sizes
  check(`touch targets ≥ 44 px (${sizes.length} controls)`, sizes.length === 15 && !small.length, JSON.stringify(small))
  check('the sheet has no horizontal overflow', await js(`(() => { const p = document.querySelector('.tools-sheet .sheet-body'); return p.scrollWidth <= p.clientWidth + 1 })()`) === true)
  check('phone: one card a row at LARGE', await js(firstRow) === 1, String(await js(firstRow)))
  const pc = (await centreOf('.tools-sheet .theme-cards [role=radio]:nth-child(3)'))!
  await tap(pc.x, pc.y)
  check('phone: TOOLS › DISPLAY › COMPACT puts 2 cards a row, stored, the sheet still open', await waitFor(`document.documentElement.dataset.cards === 's' && localStorage.getItem('dot480:cards') === 's' && ${firstRow} === 2 && !!document.querySelector('.tools-sheet[open]')`, 3000), String(await js(firstRow)))
  const pl = (await centreOf('.tools-sheet .theme-cards [role=radio]:nth-child(1)'))!
  await tap(pl.x, pl.y)
  check('phone: LARGE goes back to one a row', await waitFor(`document.documentElement.dataset.cards === 'l' && ${firstRow} === 1`, 3000))
  const n0 = await vts()
  const ph = (await centreOf('.tools-sheet [data-accent="phosphor"][role=option]'))!
  await tap(ph.x, ph.y)
  check('a tap on a swatch switches the accent', await waitFor(`document.documentElement.dataset.accent === 'phosphor'`, 3000))
  const tvt = await js('window.__vt.at(-1)') as { x: number; y: number } | undefined
  check('…with the wipe from the tapped swatch', (await vts()) === n0 + 1 && !!tvt && Math.abs(tvt.x - ph.x) <= 2 && Math.abs(tvt.y - ph.y) <= 2, JSON.stringify({ tvt, ph }))
  check('…and the sheet stays open', await js('!!document.querySelector(".tools-sheet[open]")') === true)
  await sleep(900)
  const lt = (await centreOf('.tools-sheet .theme-seg [role=radio]:nth-child(2)'))!
  await tap(lt.x, lt.y)
  check('a tap on LIGHT switches the scheme', await waitFor(`document.documentElement.dataset.scheme === 'light'`, 3000))
  const sheet = await solid('.tools-sheet .sheet-panel', '.theme-seg button')
  check('phone: the TOOLS sheet is solid (no blur, opaque) with 44 px rows', typeof sheet === 'number' && sheet >= 44, JSON.stringify(sheet))
  await sleep(900)
  const tc = (await centreOf('.tools-sheet .theme-custom'))!
  await tap(tc.x, tc.y)
  check('phone: a tap on custom opens the hue slider in the sheet (44 px tall)', await waitFor(`document.documentElement.dataset.accent === 'custom' && !!document.querySelector('.tools-sheet .theme-hue input')`, 6000) && await js(`document.querySelector('.tools-sheet .theme-hue').getBoundingClientRect().height >= 44`) === true)
  await shot('sheet-custom')
}
